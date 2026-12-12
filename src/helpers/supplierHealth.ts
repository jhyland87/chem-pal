/**
 * Switches a supplier off automatically when its searches keep failing, and back on once
 * it works again. Each search that made requests either adds to a supplier's run of
 * failures or clears it; a run that reaches the threshold switches the supplier off until
 * a cool-down passes, after which the next search tries it again. The records live apart
 * from the user's own deny-list (`userSettings.suppliers.disabled`).
 *
 * @module
 * @category Helpers
 * @group Supplier Health
 */
import { supplierHealth as healthConfig } from '@/../config.json';
import {
  CACHE,
  SUPPLIER_FAILURE_REASON,
  SUPPLIER_OUTCOME,
  type SupplierFailureReason,
  type SupplierOutcome,
} from '@/constants/common';
import { supplierClassNameFor } from '@/constants/supplierMeta';
import { trackEvent } from '@/helpers/analytics';
import { getErrorMessage } from '@/helpers/exceptions';
import { Logger } from '@/utils/Logger';
import { cstorage } from '@/utils/storage';

const logger = new Logger('supplierHealth');

const MS_PER_MINUTE = 60_000;

/** Verdict for a search that shows the supplier is working. */
const HEALTHY = 'healthy';

/**
 * One supplier's run of failed searches.
 * @category Helpers
 * @group Supplier Health
 * @source
 */
export interface SupplierHealthRecord {
  /** Failed searches in a row. */
  failures: number;
  /** Why the most recent one failed. */
  reason: SupplierFailureReason;
  /** When the most recent one failed, in epoch milliseconds. */
  lastFailureAt: number;
  /** When the supplier was switched off; absent while it is still being searched. */
  disabledAt?: number;
  /** When the next search may try the supplier again. */
  retryAt?: number;
  /** Retries that failed since it was switched off; each doubles the cool-down. */
  retries?: number;
}

/**
 * Every supplier's failure record, as stored under `CACHE.SUPPLIER_HEALTH`.
 * @category Helpers
 * @group Supplier Health
 * @source
 */
export interface SupplierHealthState {
  /** The extension version that wrote the records; an update discards them. */
  version: string;
  /** Failure records keyed by supplier class name. Healthy suppliers have none. */
  suppliers: Record<string, SupplierHealthRecord>;
}

/**
 * A supplier that a search just switched off.
 * @category Helpers
 * @group Supplier Health
 * @source
 */
export interface SupplierDisabledChange {
  /** The supplier's class name. */
  supplier: string;
  /** Why its searches failed. */
  reason: SupplierFailureReason;
  /** How many searches in a row failed. */
  failures: number;
}

/**
 * What recording one search changed.
 * @category Helpers
 * @group Supplier Health
 * @source
 */
export interface SupplierHealthUpdate {
  /** The records after the search. */
  state: SupplierHealthState;
  /** Suppliers the search switched off. */
  disabled: SupplierDisabledChange[];
  /** Class names of switched-off suppliers that worked again and are back on. */
  recovered: string[];
}

/**
 * When and where a search ran, for {@link applySearchOutcomes}.
 * @category Helpers
 * @group Supplier Health
 * @source
 */
export interface SearchHealthContext {
  /** The time the search ended, in epoch milliseconds. */
  now: number;
  /** The running extension version. */
  version: string;
  /** Whether the browser reported being offline, in which case nothing is recorded. */
  offline?: boolean;
}

/**
 * Builds an empty set of records for a version.
 * @param version - The running extension version.
 * @returns A state with no failure records.
 * @example
 * ```ts
 * emptySupplierHealth('1.9.0'); // => { version: '1.9.0', suppliers: {} }
 * ```
 * @category Helpers
 * @group Supplier Health
 * @source
 */
export function emptySupplierHealth(version: string): SupplierHealthState {
  return { version, suppliers: {} };
}

/**
 * Narrows a failure reason read back from storage.
 * @param value - The stored value.
 * @returns `true` for one of the `SUPPLIER_FAILURE_REASON` values.
 * @example
 * ```ts
 * isFailureReason('throttled'); // true
 * isFailureReason('nope');      // false
 * ```
 * @source
 */
function isFailureReason(value: unknown): value is SupplierFailureReason {
  return Object.values<unknown>(SUPPLIER_FAILURE_REASON).includes(value);
}

/**
 * Narrows one stored failure record.
 * @param value - The stored value.
 * @returns `true` when it has a failure count, a known reason and a failure time.
 * @example
 * ```ts
 * isSupplierHealthRecord({ failures: 2, reason: 'throttled', lastFailureAt: 1 }); // true
 * isSupplierHealthRecord({ failures: '2' });                                      // false
 * ```
 * @source
 */
function isSupplierHealthRecord(value: unknown): value is SupplierHealthRecord {
  if (typeof value !== 'object' || value === null) return false;
  if (!('failures' in value) || typeof value.failures !== 'number') return false;
  if (!('lastFailureAt' in value) || typeof value.lastFailureAt !== 'number') return false;
  return 'reason' in value && isFailureReason(value.reason);
}

/**
 * Narrows a value read back from storage to the supplier failure records.
 * @param value - The stored value, of unknown shape.
 * @returns `true` when it has a version and only well-formed records.
 * @example
 * ```ts
 * isSupplierHealthState({ version: '1.9.0', suppliers: {} }); // true
 * isSupplierHealthState(undefined);                           // false
 * ```
 * @category Helpers
 * @group Supplier Health
 * @source
 */
export function isSupplierHealthState(value: unknown): value is SupplierHealthState {
  if (typeof value !== 'object' || value === null) return false;
  if (!('version' in value) || typeof value.version !== 'string') return false;
  if (!('suppliers' in value) || typeof value.suppliers !== 'object') return false;
  if (value.suppliers === null) return false;
  return Object.values(value.suppliers).every(isSupplierHealthRecord);
}

/**
 * Judges one supplier's part of a search. Only a search that made requests says anything:
 * a stopped search, or one served entirely from the cache, is left out. Finding nothing is
 * a failure only when the requests or the parsing failed too.
 * @param outcome - How the supplier's search ended, with its request and parse counts.
 * @returns A failure reason, `"healthy"`, or `undefined` when the search proves nothing.
 * @example
 * ```ts
 * const tally = { requestsSucceeded: 2, requestsFailed: 0, parseErrors: 0, rateLimitedRequests: 0 };
 * classifySupplierRun({ supplier: 'Ambeed', status: 'empty', resultCount: 0, tally });
 * // => "healthy" (no matches, but nothing went wrong)
 * classifySupplierRun({
 *   supplier: 'Ambeed',
 *   status: 'empty',
 *   resultCount: 0,
 *   tally: { ...tally, parseErrors: 2 },
 * });
 * // => "parse_failed"
 * ```
 * @category Helpers
 * @group Supplier Health
 * @source
 */
export function classifySupplierRun(
  outcome: SupplierOutcome,
): SupplierFailureReason | typeof HEALTHY | undefined {
  const { status, resultCount, tally } = outcome;
  if (tally === undefined || status === SUPPLIER_OUTCOME.STOPPED) return undefined;
  if (status === SUPPLIER_OUTCOME.RATE_LIMITED) return SUPPLIER_FAILURE_REASON.THROTTLED;

  const madeRequests = tally.requestsSucceeded + tally.requestsFailed > 0;
  if (resultCount > 0) return madeRequests ? HEALTHY : undefined;

  const threw = status === SUPPLIER_OUTCOME.FAILED;
  if (!madeRequests) return threw ? SUPPLIER_FAILURE_REASON.PARSE_FAILED : undefined;

  const throttled = tally.rateLimitedRequests > 0;
  if (tally.requestsSucceeded === 0) {
    return throttled ? SUPPLIER_FAILURE_REASON.THROTTLED : SUPPLIER_FAILURE_REASON.REQUESTS_FAILED;
  }
  if (!threw && tally.parseErrors === 0) return HEALTHY;
  return throttled ? SUPPLIER_FAILURE_REASON.THROTTLED : SUPPLIER_FAILURE_REASON.PARSE_FAILED;
}

/**
 * How long a switched-off supplier waits before a search tries it again. Each failed
 * retry doubles the wait, up to `supplierHealth.maxRetryAfterMinutes`.
 * @param reason - Why the supplier is failing.
 * @param retries - Retries that have already failed.
 * @returns The wait in milliseconds.
 * @example
 * ```ts
 * retryDelayMs('throttled', 0); // 30 minutes
 * retryDelayMs('throttled', 2); // 2 hours
 * ```
 * @category Helpers
 * @group Supplier Health
 * @source
 */
export function retryDelayMs(reason: SupplierFailureReason, retries: number): number {
  const minutes = healthConfig.retryAfterMinutes[reason] * 2 ** retries;
  return Math.min(minutes, healthConfig.maxRetryAfterMinutes) * MS_PER_MINUTE;
}

/**
 * Whether a search's failures look like the user's own connection rather than the
 * suppliers: most of the suppliers that were judged had every request fail.
 * @param verdicts - The verdict for each supplier that was judged.
 * @returns `true` when request failures should not be held against any supplier.
 * @example
 * ```ts
 * looksLikeOutage(['requests_failed', 'requests_failed', 'requests_failed']); // true
 * looksLikeOutage(['requests_failed', 'healthy', 'healthy']);                 // false
 * ```
 * @source
 */
function looksLikeOutage(verdicts: readonly string[]): boolean {
  if (verdicts.length < healthConfig.outageMinSuppliers) return false;
  const failed = verdicts.filter(
    (verdict) => verdict === SUPPLIER_FAILURE_REASON.REQUESTS_FAILED,
  ).length;
  return failed / verdicts.length >= healthConfig.outageShare;
}

/**
 * Updates a supplier's record after a failed search: extends its run of failures, switches
 * it off when the run reaches the threshold, and pushes the next retry back when it was
 * already off.
 * @param previous - The supplier's record before the search, if any.
 * @param reason - Why this search failed.
 * @param now - The time the search ended, in epoch milliseconds.
 * @returns The record after the search.
 * @example
 * ```ts
 * failedRecord({ failures: 2, reason: 'throttled', lastFailureAt: 1 }, 'throttled', 5);
 * // => { failures: 3, reason: 'throttled', lastFailureAt: 5, disabledAt: 5, retryAt: 1800005 }
 * ```
 * @source
 */
function failedRecord(
  previous: SupplierHealthRecord | undefined,
  reason: SupplierFailureReason,
  now: number,
): SupplierHealthRecord {
  const record: SupplierHealthRecord = {
    ...previous,
    failures: (previous?.failures ?? 0) + 1,
    reason,
    lastFailureAt: now,
  };
  if (previous?.disabledAt !== undefined) {
    // A retry of a switched-off supplier failed: wait longer before the next one.
    const retries = (previous.retries ?? 0) + 1;
    return { ...record, retries, retryAt: now + retryDelayMs(reason, retries) };
  }
  if (record.failures < healthConfig.failureThreshold) return record;
  return { ...record, disabledAt: now, retryAt: now + retryDelayMs(reason, 0) };
}

/**
 * Applies one finished search to the failure records. A failed search extends a supplier's
 * run and may switch it off; a working one clears its record; a search that proves nothing
 * leaves it alone. Records written by another extension version are discarded first.
 * @param state - The records before the search.
 * @param outcomes - How each supplier's part of the search ended.
 * @param context - When the search ended, the running version, and whether the browser is offline.
 * @returns The new records, plus which suppliers were switched off or came back.
 * @example
 * ```ts
 * const { disabled } = applySearchOutcomes(state, outcomes, { now: Date.now(), version: '1.9.0' });
 * // disabled => [{ supplier: 'SupplierAmbeed', reason: 'requests_failed', failures: 3 }]
 * ```
 * @category Helpers
 * @group Supplier Health
 * @source
 */
export function applySearchOutcomes(
  state: SupplierHealthState,
  outcomes: readonly SupplierOutcome[],
  context: SearchHealthContext,
): SupplierHealthUpdate {
  const { now, version, offline = false } = context;
  const suppliers = state.version === version ? { ...state.suppliers } : {};
  const update: SupplierHealthUpdate = {
    state: { version, suppliers },
    disabled: [],
    recovered: [],
  };
  if (offline) return update;

  const judged: Array<{ className: string; verdict: SupplierFailureReason | typeof HEALTHY }> = [];
  for (const outcome of outcomes) {
    const className = supplierClassNameFor(outcome.supplier);
    const verdict = classifySupplierRun(outcome);
    if (className !== undefined && verdict !== undefined) judged.push({ className, verdict });
  }
  const outage = looksLikeOutage(judged.map(({ verdict }) => verdict));

  for (const { className, verdict } of judged) {
    const previous = suppliers[className];
    if (verdict === HEALTHY) {
      if (previous?.disabledAt !== undefined) update.recovered.push(className);
      delete suppliers[className];
      continue;
    }
    if (outage && verdict === SUPPLIER_FAILURE_REASON.REQUESTS_FAILED) continue;

    const record = failedRecord(previous, verdict, now);
    suppliers[className] = record;
    if (previous?.disabledAt === undefined && record.disabledAt !== undefined) {
      update.disabled.push({ supplier: className, reason: verdict, failures: record.failures });
    }
  }
  return update;
}

/**
 * Lists the suppliers a search should skip: those switched off whose retry time has not
 * come yet. Once it has, the supplier is searched again as a trial.
 * @param state - The failure records.
 * @param now - The current time, in epoch milliseconds.
 * @param version - The running extension version; records from another version are ignored.
 * @returns Class names of the suppliers to leave out.
 * @example
 * ```ts
 * suppliersToSkip(state, Date.now(), '1.9.0'); // => ['SupplierAmbeed']
 * ```
 * @category Helpers
 * @group Supplier Health
 * @source
 */
export function suppliersToSkip(
  state: SupplierHealthState,
  now: number,
  version: string,
): string[] {
  if (state.version !== version) return [];
  return Object.entries(state.suppliers)
    .filter(([, record]) => record.disabledAt !== undefined && (record.retryAt ?? Infinity) > now)
    .map(([className]) => className);
}

/**
 * Lists the suppliers that are switched off, whether or not a retry is due.
 * @param state - The failure records.
 * @returns The switched-off suppliers' records, keyed by class name.
 * @example
 * ```ts
 * autoDisabledSuppliers(state);
 * // => { SupplierAmbeed: { failures: 3, reason: 'throttled', disabledAt: 1, ... } }
 * ```
 * @category Helpers
 * @group Supplier Health
 * @source
 */
export function autoDisabledSuppliers(
  state: SupplierHealthState,
): Record<string, SupplierHealthRecord> {
  return Object.fromEntries(
    Object.entries(state.suppliers).filter(([, record]) => record.disabledAt !== undefined),
  );
}

/**
 * Reads the failure records. Records from another extension version are dropped, since
 * an update may carry the fix for a broken supplier.
 * @param version - The running extension version.
 * @returns The stored records, or an empty set when none are usable.
 * @example
 * ```ts
 * const state = await loadSupplierHealth();
 * suppliersToSkip(state, Date.now(), state.version);
 * ```
 * @category Helpers
 * @group Supplier Health
 * @source
 */
export async function loadSupplierHealth(
  version: string = __APP_VERSION__,
): Promise<SupplierHealthState> {
  try {
    const stored = await cstorage.local.get([CACHE.SUPPLIER_HEALTH]);
    const state: unknown = stored[CACHE.SUPPLIER_HEALTH];
    if (isSupplierHealthState(state) && state.version === version) return state;
  } catch (error) {
    logger.warn(`Failed to read supplier health: ${getErrorMessage(error)}`, { error });
  }
  return emptySupplierHealth(version);
}

/**
 * Stores the failure records.
 * @param state - The records to store.
 * @returns A promise that resolves once the write settles.
 * @example
 * ```ts
 * await saveSupplierHealth(emptySupplierHealth('1.9.0'));
 * ```
 * @source
 */
async function saveSupplierHealth(state: SupplierHealthState): Promise<void> {
  try {
    await cstorage.local.set({ [CACHE.SUPPLIER_HEALTH]: state });
  } catch (error) {
    logger.warn(`Failed to save supplier health: ${getErrorMessage(error)}`, { error });
  }
}

/**
 * Records a finished search against the stored failure records, and reports each supplier
 * it switched off or brought back to PostHog and the log.
 * @param outcomes - How each supplier's part of the search ended.
 * @param now - The time the search ended, in epoch milliseconds.
 * @returns What the search changed.
 * @example
 * ```ts
 * const { disabled } = await recordSearchHealth(factory.supplierOutcomes);
 * // disabled => [{ supplier: 'SupplierAmbeed', reason: 'throttled', failures: 3 }]
 * ```
 * @category Helpers
 * @group Supplier Health
 * @source
 */
export async function recordSearchHealth(
  outcomes: readonly SupplierOutcome[],
  now: number = Date.now(),
): Promise<SupplierHealthUpdate> {
  const version = __APP_VERSION__;
  const before = await loadSupplierHealth(version);
  const update = applySearchOutcomes(before, outcomes, {
    now,
    version,
    offline: typeof navigator !== 'undefined' && navigator.onLine === false,
  });
  await saveSupplierHealth(update.state);

  for (const { supplier, reason, failures } of update.disabled) {
    logger.warn('Supplier switched off automatically', { supplier, reason, failures });
    void trackEvent('supplier_auto_disabled', { supplier, reason, failures });
  }
  for (const supplier of update.recovered) {
    logger.log('Supplier switched back on automatically', { supplier });
    void trackEvent('supplier_auto_reenabled', { supplier, trigger: 'recovered' });
  }
  return update;
}

/**
 * Clears a supplier's failure record, switching it back on. Used when the user turns an
 * automatically switched-off supplier back on in Settings.
 * @param className - The supplier's class name.
 * @returns A promise that resolves once the record is gone.
 * @example
 * ```ts
 * await reenableSupplier('SupplierAmbeed');
 * ```
 * @category Helpers
 * @group Supplier Health
 * @source
 */
export async function reenableSupplier(className: string): Promise<void> {
  const state = await loadSupplierHealth();
  const record = state.suppliers[className];
  if (record === undefined) return;
  const { [className]: _removed, ...suppliers } = state.suppliers;
  await saveSupplierHealth({ ...state, suppliers });
  if (record.disabledAt === undefined) return;
  logger.log('Supplier switched back on by the user', { supplier: className });
  void trackEvent('supplier_auto_reenabled', { supplier: className, trigger: 'manual' });
}
