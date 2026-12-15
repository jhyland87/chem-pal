/**
 * Utility for persisting per-supplier, per-day search statistics
 * in IndexedDB via the `supplierStats` object store.
 *
 * Each day gets its own record keyed by `YYYY-MM-DD`.
 *
 * Uses an in-memory buffer to avoid race conditions from concurrent
 * fire-and-forget writes. Flushes to IndexedDB on a debounced timer.
 *
 * Suppliers don't call this module. They emit supplier events, and {@link startStatsRecording}
 * subscribes the counters below to them.
 *
 * All stat calls use `supplierName` from SupplierBase (e.g. "Carolina"),
 * NOT the class name (e.g. "SupplierCarolina"), to keep keys consistent.
 *
 * Cached responses do NOT increment HTTP or product counts.
 * Auto-prunes entries older than 30 days on each flush.
 *
 * Every increment is also recorded against the search run it belongs to, kept for
 * `stats.recentWindowMinutes`, so the panel can show the last search and the last hour.
 *
 * @category Utils
 * @source
 */

import type { SupplierErrorCode } from '@/constants/common';
import { SearchAbortedError, type SupplierError } from '@/helpers/supplierErrors';
import { onSupplierEvent, SUPPLIER_EVENT } from '@/events/supplierEvents';
import { RECENT_WINDOW_MS, toDateKey } from '@/helpers/supplierStats';
import {
  getSupplierStatsEntry,
  putSupplierStatsEntry,
  getAllSupplierStats,
  getRecentSupplierStatsRuns,
  putRecentSupplierStatsRuns,
  deleteSupplierStatsEntries,
  clearSupplierStats as idbClearSupplierStats,
} from '@/utils/idbCache';
import { Logger } from '@/utils/Logger';
import { getErrorMessage } from '@/helpers/exceptions';

const logger = new Logger('SupplierStatsStore');

const RETENTION_DAYS = 30;
const FLUSH_DELAY_MS = 500;

/** The plain counters of a supplier's day, i.e. everything but the per-exception breakdown. */
type CounterField = Exclude<keyof SupplierDayStats, 'exceptionCounts'>;

/** One buffered increment: either to a counter (`field`) or to an exception's count (`code`). */
interface PendingIncrement {
  readonly date: string;
  /** Start time of the search run the increment belongs to. */
  readonly run: number;
  readonly supplier: string;
  readonly field?: CounterField;
  readonly code?: SupplierErrorCode;
  delta: number;
}

/** In-memory pending increments, keyed by date, run, supplier and counter. */
const pendingIncrements: Map<string, PendingIncrement> = new Map();

/** Errors already counted, so one that is caught and rethrown at several levels counts once. */
const countedErrors = new WeakSet<SupplierError>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

/** Start time of the search run increments are currently recorded against. */
let currentRunStartedAt: number | undefined;

/**
 * Returns today's date as YYYY-MM-DD for data grouping, in local time. These
 * buckets are user-facing (the panel's "Today" filter and daily chart), so they
 * follow the user's calendar rather than UTC.
 */
function todayDateKey(): string {
  return toDateKey(new Date());
}

/** Get the cutoff date key for pruning */
function getCutoffDateKey(): string {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - RETENTION_DAYS);
  return toDateKey(cutoff);
}

const EMPTY_STATS: SupplierDayStats = {
  searchQueryCount: 0,
  successCount: 0,
  failureCount: 0,
  uniqueProductCount: 0,
  parseErrorCount: 0,
};

/** Removes the stats listeners, while recording is on; see {@link startStatsRecording}. */
let stopRecording: (() => void) | undefined;

/**
 * Starts recording supplier stats in this context, by listening for the supplier events
 * ({@link "../events/supplierEvents"}). Call it once at startup, before the first search. A
 * context that never calls it records nothing: the service worker doesn't, so scheduled price
 * checks stay out of stats that describe the user's own searches.
 * @category Utils
 * @returns A function that stops recording again
 * @example
 * ```ts
 * const stop = startStatsRecording(); // in the app's entry point
 * stop(); // supplier events are no longer counted
 * ```
 * @source
 */
export function startStatsRecording(): () => void {
  if (stopRecording !== undefined) {
    return stopRecording;
  }
  const unsubscribers = [
    onSupplierEvent(SUPPLIER_EVENT.SEARCH_STARTED, ({ supplier }) =>
      incrementSearchQueryCount(supplier),
    ),
    onSupplierEvent(SUPPLIER_EVENT.REQUEST_SUCCEEDED, ({ supplier }) => incrementSuccess(supplier)),
    onSupplierEvent(SUPPLIER_EVENT.REQUEST_FAILED, ({ supplier }) => incrementFailure(supplier)),
    onSupplierEvent(SUPPLIER_EVENT.PRODUCT_FETCHED, ({ supplier }) =>
      incrementProductCount(supplier),
    ),
    onSupplierEvent(SUPPLIER_EVENT.PARSE_FAILED, ({ supplier }) => incrementParseError(supplier)),
    onSupplierEvent(SUPPLIER_EVENT.ERROR, ({ supplier, error }) =>
      incrementException(supplier, error),
    ),
  ];
  stopRecording = () => {
    for (const unsubscribe of unsubscribers) {
      unsubscribe();
    }
    stopRecording = undefined;
  };
  return stopRecording;
}

/**
 * Starts a new search run: increments made from now on are recorded against it. Call it when a
 * search starts, so the stats panel's "last search" range covers exactly that search.
 * @category Utils
 * @example
 * ```ts
 * beginStatsRun();
 * incrementSuccess('Ambeed'); // counted in today's stats and in the new run
 * ```
 * @source
 */
export function beginStatsRun(): void {
  currentRunStartedAt = Date.now();
}

/**
 * The run increments belong to right now, starting one if no search has begun in this context.
 * @returns The run's start time in epoch ms.
 * @source
 */
function currentRun(): number {
  currentRunStartedAt ??= Date.now();
  return currentRunStartedAt;
}

/**
 * Buffer an increment in memory and schedule a debounced flush to storage.
 * @source
 */
function bufferIncrement(supplier: string, field: CounterField): void {
  addPending({ date: todayDateKey(), run: currentRun(), supplier, field, delta: 1 });
  scheduleFlush();
}

/**
 * Adds an increment to the buffer, merging it into a pending one for the same counter.
 * @param increment - The increment to buffer
 * @example
 * ```ts
 * addPending({ date: '2026-07-18', run, supplier: 'Ambeed', field: 'successCount', delta: 1 });
 * addPending({ date: '2026-07-18', run, supplier: 'Ambeed', code: 'rate_limited', delta: 1 });
 * ```
 * @source
 */
function addPending(increment: PendingIncrement): void {
  const counter = increment.field ?? `exception:${increment.code}`;
  const key = [increment.date, increment.run, increment.supplier, counter].join('\u0000');
  const existing = pendingIncrements.get(key);
  if (existing) {
    existing.delta += increment.delta;
    return;
  }
  pendingIncrements.set(key, { ...increment });
}

/**
 * Applies one buffered increment to a supplier's stats for the day.
 * @param stats - The supplier's stats, changed in place
 * @param increment - The increment to apply
 * @example
 * ```ts
 * applyIncrement(stats, { date, run, supplier, code: 'parse', delta: 2 });
 * // stats.exceptionCounts.parse goes up by 2
 * ```
 * @source
 */
function applyIncrement(stats: SupplierDayStats, increment: PendingIncrement): void {
  if (increment.field !== undefined) {
    stats[increment.field] += increment.delta;
    return;
  }
  if (increment.code === undefined) {
    return;
  }
  stats.exceptionCounts ??= {};
  stats.exceptionCounts[increment.code] =
    (stats.exceptionCounts[increment.code] ?? 0) + increment.delta;
}

/** Schedule a flush if one isn't already pending */
function scheduleFlush(): void {
  if (flushTimer !== null) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushToStorage();
  }, FLUSH_DELAY_MS);
}

/**
 * Apply all pending increments to IndexedDB. Groups by date so each day's
 * data goes to its own record in the `supplierStats` object store.
 * @source
 */
async function flushToStorage(): Promise<void> {
  if (pendingIncrements.size === 0) return;

  const batch = new Map(pendingIncrements);
  pendingIncrements.clear();

  // Group increments by date
  const byDate = new Map<string, PendingIncrement[]>();
  for (const increment of batch.values()) {
    const group = byDate.get(increment.date) ?? [];
    group.push(increment);
    byDate.set(increment.date, group);
  }

  try {
    for (const [dateKey, increments] of byDate) {
      const existing = (await getSupplierStatsEntry(dateKey)) ?? {};

      for (const increment of increments) {
        existing[increment.supplier] ??= { ...EMPTY_STATS };
        applyIncrement(existing[increment.supplier], increment);
      }

      await putSupplierStatsEntry(dateKey, existing);
    }

    await putRecentSupplierStatsRuns(
      applyToRecentRuns(await getRecentSupplierStatsRuns(), batch.values(), Date.now()),
    );

    // Prune old entries
    await pruneOldEntries();
  } catch (error) {
    logger.warn(`Failed to flush supplier stats: ${getErrorMessage(error)}`, { error });
    for (const increment of batch.values()) {
      addPending(increment);
    }
    scheduleFlush();
  }
}

/**
 * Applies increments to the recent runs they belong to and drops runs that have aged out. The
 * newest run is always kept, however old, so "last search" has something to show.
 * @param runs - The runs currently stored
 * @param increments - The increments to apply
 * @param now - The current time in epoch ms
 * @returns The runs to store, oldest first
 * @example
 * ```ts
 * applyToRecentRuns([], [{ date, run: 1000, supplier: 'Ambeed', field: 'successCount', delta: 2 }], 2000);
 * // => [{ startedAt: 1000, suppliers: { Ambeed: { …, successCount: 2 } } }]
 * ```
 * @source
 */
function applyToRecentRuns(
  runs: SupplierStatsRun[],
  increments: Iterable<PendingIncrement>,
  now: number,
): SupplierStatsRun[] {
  const byStart = new Map(runs.map((run) => [run.startedAt, run]));
  for (const increment of increments) {
    const run = byStart.get(increment.run) ?? { startedAt: increment.run, suppliers: {} };
    byStart.set(increment.run, run);
    run.suppliers[increment.supplier] ??= { ...EMPTY_STATS };
    applyIncrement(run.suppliers[increment.supplier], increment);
  }
  const sorted = [...byStart.values()].sort((a, b) => a.startedAt - b.startedAt);
  const newest = sorted.at(-1);
  return sorted.filter((run) => run === newest || run.startedAt >= now - RECENT_WINDOW_MS);
}

/** Remove records older than RETENTION_DAYS */
async function pruneOldEntries(): Promise<void> {
  const cutoff = getCutoffDateKey();
  try {
    const allStats = await getAllSupplierStats();
    const keysToRemove = Object.keys(allStats).filter((dateKey) => dateKey < cutoff);
    if (keysToRemove.length > 0) {
      await deleteSupplierStatsEntries(keysToRemove);
    }
  } catch (error) {
    logger.warn(`Failed to prune old supplier stats: ${getErrorMessage(error)}`, { error });
  }
}

/**
 * Increment search query count (called once per supplier at start of execute())
 * @category Utils
 */
export function incrementSearchQueryCount(supplier: string): void {
  bufferIncrement(supplier, 'searchQueryCount');
}

/**
 * Increment successful HTTP connection count (HTTP 2xx, non-cached)
 * @category Utils
 */
export function incrementSuccess(supplier: string): void {
  bufferIncrement(supplier, 'successCount');
}

/**
 * Increment failed HTTP connection count (HTTP 4xx/5xx, network errors, non-cached)
 * @category Utils
 */
export function incrementFailure(supplier: string): void {
  bufferIncrement(supplier, 'failureCount');
}

/**
 * Increment unique product count (called when a non-cached product detail is fetched)
 * @category Utils
 */
export function incrementProductCount(supplier: string): void {
  bufferIncrement(supplier, 'uniqueProductCount');
}

/**
 * Increment parse/processing error count (called when product processing throws)
 * @category Utils
 */
export function incrementParseError(supplier: string): void {
  bufferIncrement(supplier, 'parseErrorCount');
}

/**
 * Counts a supplier error under its code, for the per-exception breakdown in the stats panel.
 * An error is counted once however many times it is passed in, and a deliberately stopped
 * search is not counted at all, since that says nothing about the supplier.
 * @category Utils
 * @param supplier - The supplier's name (`supplierName`, not the class name)
 * @param error - The error the supplier threw
 * @example
 * ```ts
 * const error = new SupplierRateLimitError('HTTP Error: 429');
 * incrementException('Ambeed', error); // Ambeed's `rate_limited` count goes up by one
 * incrementException('Ambeed', error); // same error again: ignored
 * incrementException('Ambeed', new SearchAbortedError('Stopped')); // ignored
 * ```
 * @source
 */
export function incrementException(supplier: string, error: SupplierError): void {
  if (error instanceof SearchAbortedError || countedErrors.has(error)) {
    return;
  }
  countedErrors.add(error);
  addPending({ date: todayDateKey(), run: currentRun(), supplier, code: error.code, delta: 1 });
  scheduleFlush();
}

/**
 * Read all stats from IndexedDB, returning the SupplierStatsData shape:
 * `{ [dateKey]: { [supplier]: SupplierDayStats } }`. Recording runs in every
 * build; only the stats *UI* is gated (dev builds, or advanced mode).
 * @category Utils
 * @source
 */
export async function getStats(): Promise<SupplierStatsData> {
  // Flush any pending increments first
  await flushToStorage();
  try {
    return await getAllSupplierStats();
  } catch (error) {
    logger.warn(`Failed to read supplier stats: ${getErrorMessage(error)}`, { error });
    return {};
  }
}

/**
 * Reads the recent search runs, oldest first, for the panel's "last search" and "last hour"
 * ranges.
 * @category Utils
 * @returns The recent runs, or `[]` when there are none.
 * @example
 * ```ts
 * const runs = await getRecentRuns();
 * runs.at(-1)?.suppliers.Ambeed.successCount; // => 4, from the latest search
 * ```
 * @source
 */
export async function getRecentRuns(): Promise<SupplierStatsRun[]> {
  await flushToStorage();
  return getRecentSupplierStatsRuns();
}

/**
 * Force any buffered increments to IndexedDB immediately, bypassing the debounce
 * timer. Call this at points where the buffer would otherwise be at risk of never
 * flushing — e.g. once a search finishes, since the popup can be closed (and its
 * JS context destroyed) at any moment afterward.
 * @category Utils
 * @source
 */
export async function flushPendingStats(): Promise<void> {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  await flushToStorage();
}

// The popup's JS context is destroyed the instant it loses focus/closes, taking any
// pending debounce timer and unflushed increments with it. Flushing on `hidden` is a
// best-effort backstop for increments made mid-search, before performSearch's own
// flush (see useSearch.ts) gets a chance to run.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      void flushPendingStats();
    }
  });
}

/**
 * Clear all stats — removes all records from the supplierStats store.
 * @category Utils
 */
export async function clearStats(): Promise<void> {
  pendingIncrements.clear();
  try {
    await idbClearSupplierStats();
  } catch (error) {
    logger.warn(`Failed to clear supplier stats: ${getErrorMessage(error)}`, { error });
  }
}
