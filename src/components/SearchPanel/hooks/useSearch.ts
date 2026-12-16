import { getColumnFilterConfig } from '@/components/SearchPanel/TableColumns';
import {
  AVAILABILITY_LABEL_MAP,
  CACHE,
  SEARCH_ABORT_REASON,
  isShippingRange,
  type SupplierOutcome,
} from '@/constants/common';
import { supplierDisplayNames, supplierShippingMeta } from '@/constants/supplierMeta';
import { SUPPLIER_CLASS_NAMES, isSupplierClassName } from '@/constants/suppliers';
import {
  analytics as analyticsConfig,
  search as searchConfig,
  supplierHealth as healthConfig,
} from '@/../config.json';
import { useStatusBar } from '@/components/StatusBar';
import { loadSupplierHealth, recordSearchHealth, suppliersToSkip } from '@/helpers/supplierHealth';
import { summarizeSearchExceptions } from '@/helpers/supplierStats';
import { useAppContext } from '@/context';
import { SearchEvent, emitSearchEvent, type SearchOutcomeDetail } from '@/events/searchEvents';
import { getErrorMessage } from '@/helpers/exceptions';
import { addExcludedProduct } from '@/helpers/excludedProducts';
import { i18n } from '@/helpers/i18n';
import { flushPendingPriceHistory, recordProductPrices } from '@/helpers/priceHistory';
import { dedupeProducts, getProductDedupeKey } from '@/helpers/productIdentity';
import { suggestAdvancedQuery, suggestAlternativeSearch } from '@/helpers/pubchem';
import {
  resolveSupplierSelection,
  shippingCovers,
  suppliersExcludedBySearchFilters,
} from '@/helpers/supplierFilters';
import { HotkeyEvent } from '@/hotkeys';
import type { SupplierFactory } from '@/suppliers/SupplierFactory';
import {
  IDB_SEARCH_RESULTS_CLEARED,
  addSearchHistoryEntry,
  clearSearchResults,
  getSearchHistory,
  getSearchResultsRecord,
  setSearchResults as idbSetSearchResults,
  updateSearchHistoryResultCount as idbUpdateHistoryResultCount,
} from '@/utils/idbCache';
import { Logger } from '@/utils/Logger';
import { generateTraceId } from '@/utils/traceId';
import { recordSearch } from '@/utils/reviewStats';
import { extractAllPositiveTerms } from '@/utils/search-query/extractPositiveTerms';
import { hasAdvancedSyntax, parseSearchQuery } from '@/utils/search-query/parseSearchQuery';
import { cstorage } from '@/utils/storage';
import { beginStatsRun, flushPendingStats } from '@/utils/SupplierStatsStore';
import { startTransition, useCallback, useEffect, useRef, useState } from 'react';

const logger = new Logger('useSearch');

interface SearchState {
  isLoading: boolean;
  // True between the user requesting an abort and the in-flight requests
  // finishing draining. The overlay stays up (showing "Aborting...") until
  // the search settles and isLoading flips to false.
  isAborting: boolean;
  status: string | boolean;
  error?: string;
  resultCount: number;
}

type ColumnFilterConfig = Record<string, { filterVariant: string; filterData: unknown[] }>;

/**
 * Mutates the column filter config based on a single product result.
 * For "range" variants, tracks min/max; for "select"/"text" variants, tracks
 * unique values seen. Intentionally mutates the config in-place so callers can
 * build it up incrementally as results stream in.
 *
 * NOTE: preserves existing (possibly buggy) range logic — see original code.
 */
export function updateColumnFilterFromResult(config: ColumnFilterConfig, result: Product): void {
  for (const [columnName, columnValue] of Object.entries(result)) {
    if (columnName in config === false) continue;
    const column = config[columnName];

    if (column.filterVariant === 'range') {
      if (typeof columnValue !== 'number') continue;
      if (typeof column.filterData[0] !== 'number' || columnValue < column.filterData[0]) {
        column.filterData[0] = columnValue;
      } else if (typeof column.filterData[1] !== 'number' || columnValue < column.filterData[1]) {
        column.filterData[1] = columnValue;
      }
    } else if (column.filterVariant === 'select' || column.filterVariant === 'text') {
      if (!column.filterData.includes(columnValue)) {
        column.filterData.push(columnValue);
      }
    }
  }
}

/**
 * Persists search results (and the query that produced them) to IndexedDB,
 * logging (but not throwing on) errors.
 * @param results - The products to persist.
 * @param query - The originating search query, stored alongside the results so the
 * header label survives a session-storage loss. Omit when re-persisting without a
 * query context.
 * @returns A promise that resolves once the write settles (or is swallowed on error).
 * @example
 * ```ts
 * await saveResultsToSession(finalResults, "acetone");
 * ```
 * @source
 */
/**
 * Narrows a value read back from session storage to a list of supplier outcomes.
 * @param value - The stored value, of unknown shape.
 * @returns `true` when every item has a supplier name, a status and a result count.
 * @example
 * ```ts
 * isSupplierOutcomeList([{ supplier: "Ambeed", status: "ok", resultCount: 3 }]); // true
 * isSupplierOutcomeList("nope"); // false
 * ```
 * @source
 */
export function isSupplierOutcomeList(value: unknown): value is SupplierOutcome[] {
  if (!Array.isArray(value)) return false;
  return value.every(
    (item: unknown) =>
      typeof item === 'object' &&
      item !== null &&
      'supplier' in item &&
      typeof item.supplier === 'string' &&
      'status' in item &&
      typeof item.status === 'string' &&
      'resultCount' in item &&
      typeof item.resultCount === 'number',
  );
}

/**
 * Records the search against each supplier's run of failures, and tells the user in the
 * status bar when that switched a supplier off.
 * @param outcomes - How each supplier's part of the search ended.
 * @param flash - Shows a temporary status bar message.
 * @returns A promise that resolves once the search is recorded.
 * @example
 * ```ts
 * await noteSupplierHealth(factory.supplierOutcomes, flashStatusText);
 * // status bar: "Turned off after repeated errors: Ambeed. Re-enable in Settings."
 * ```
 * @source
 */
export async function noteSupplierHealth(
  outcomes: readonly SupplierOutcome[],
  flash: (text: string, durationMs?: number) => void,
): Promise<void> {
  const { disabled } = await recordSearchHealth(outcomes);
  if (disabled.length === 0) return;
  const displayNames = supplierDisplayNames();
  const names = disabled.map(({ supplier }) => displayNames[supplier] ?? supplier).join(', ');
  flash(i18n('search_supplier_auto_disabled', [names]), healthConfig.noticeMs);
}

/**
 * Keeps the per-supplier outcomes in session storage so the results header can show
 * them again after the popup is reopened. Logs (but does not throw on) errors.
 * @param outcomes - How each supplier's part of the search ended.
 * @returns A promise that resolves once the write settles.
 * @example
 * ```ts
 * await saveSupplierOutcomes([{ supplier: "Ambeed", status: "ok", resultCount: 3 }]);
 * ```
 * @source
 */
export async function saveSupplierOutcomes(outcomes: SupplierOutcome[]): Promise<void> {
  try {
    await cstorage.session.set({ [CACHE.SUPPLIER_OUTCOMES]: outcomes });
  } catch (error) {
    logger.warn(`Failed to save supplier outcomes: ${getErrorMessage(error)}`, { error });
  }
}

// Room left for supplier names in one remote log line, after the other fields.
const OUTCOME_LOG_NAME_CHARS = analyticsConfig.logs.maxArgChars - 80;

/**
 * Logs how each supplier's search ended, one line per status, so the remote logs show
 * which suppliers failed, were throttled, were stopped, found nothing or returned results.
 * Long supplier lists are split across lines to stay under the remote log size cap.
 * @param outcomes - How each supplier's part of the search ended.
 * @example
 * ```ts
 * logSupplierOutcomes([
 *   { supplier: "Ambeed", status: "ok", resultCount: 3 },
 *   { supplier: "Carolina", status: "failed", resultCount: 0 },
 * ]);
 * // log: "Supplier outcomes" { status: "ok", count: 1, suppliers: "Ambeed (3)" }
 * // log: "Supplier outcomes" { status: "failed", count: 1, suppliers: "Carolina" }
 * ```
 * @source
 */
export function logSupplierOutcomes(outcomes: readonly SupplierOutcome[]): void {
  const byStatus = new Map<string, string[]>();
  for (const { supplier, status, resultCount } of outcomes) {
    const label = resultCount > 0 ? `${supplier} (${resultCount})` : supplier;
    byStatus.set(status, [...(byStatus.get(status) ?? []), label]);
  }

  for (const [status, labels] of byStatus) {
    let chunk: string[] = [];
    for (const label of labels) {
      if (chunk.length > 0 && [...chunk, label].join(', ').length > OUTCOME_LOG_NAME_CHARS) {
        logger.log('Supplier outcomes', {
          status,
          count: labels.length,
          suppliers: chunk.join(', '),
        });
        chunk = [];
      }
      chunk.push(label);
    }
    logger.log('Supplier outcomes', { status, count: labels.length, suppliers: chunk.join(', ') });
  }
}

export async function saveResultsToSession(results: Product[], query?: string): Promise<void> {
  try {
    await idbSetSearchResults(results, query);
  } catch (error) {
    logger.warn(`Failed to save search results to IndexedDB: ${getErrorMessage(error)}`, { error });
  }
}

/**
 * Creates an initial search history entry in cstorage.local with a placeholder
 * result count of 0. The count will be updated later via `updateHistoryResultCount`
 * as results stream in. Keeps the most recent 100 entries.
 */
export async function createInitialHistoryEntry(
  query: string,
  timestamp: number,
  filters: SearchFilters,
  selectedSuppliers: SupplierClassName[],
  excludeSelectedSuppliers = false,
): Promise<void> {
  try {
    await addSearchHistoryEntry({
      query,
      timestamp,
      resultCount: 0,
      type: 'search',
      filters: { ...filters },
      selectedSuppliers: [...selectedSuppliers],
      excludeSelectedSuppliers,
    });
  } catch (error) {
    logger.warn(`Failed to save search history: ${getErrorMessage(error)}`, { error });
  }
}

/**
 * Updates the result count on an existing history entry identified by its timestamp.
 * Called as results stream in (live count) and again when the search completes (final count).
 */
export async function updateHistoryResultCount(timestamp: number, count: number): Promise<void> {
  try {
    await idbUpdateHistoryResultCount(timestamp, count);
  } catch (error) {
    logger.warn(`Failed to update search history result count: ${getErrorMessage(error)}`, {
      error,
    });
  }
}

/**
 * Collects the set of past queries that returned zero results, lowercased. Used to avoid
 * suggesting an alternative name the user has already tried unsuccessfully (which would
 * otherwise create A→B→A suggestion loops between synonyms of the same compound).
 */
async function getZeroResultQueries(): Promise<Set<string>> {
  const failed = new Set<string>();
  try {
    const history = await getSearchHistory();
    for (const entry of history) {
      if (entry.type === 'search' && entry.resultCount === 0 && entry.query) {
        failed.add(entry.query.toLowerCase());
      }
    }
  } catch (error) {
    logger.warn(`Failed to load search history for suggestions: ${getErrorMessage(error)}`, {
      error,
    });
  }
  return failed;
}

/**
 * Advanced queries this session recommended after a basic search found nothing (lowercased).
 * A recommended query that also finds nothing gets no further suggestion, which prevents a
 * basic → advanced → basic suggestion loop.
 */
const suggestedAdvancedQueries = new Set<string>();

/**
 * Builds the "no results found" message for the results table, optionally suggesting
 * broader filters or a simpler PubChem alternative name (falling back to a CAS number).
 * Only simple common names are suggested, and never one that previously returned no results.
 *
 * With `suggestAdvanced` on, a failed basic search instead gets an advanced (OR) query of the
 * compound's most common names and CAS. A failed advanced search gets a simpler-phrase hint,
 * unless that advanced query was itself our recommendation, in which case nothing is suggested.
 * @param query - The search query that returned no results
 * @param filtersActive - Whether pre-search filters are active
 * @param suggestAdvanced - Whether the "suggest advanced search" setting is enabled
 * @returns The newline-joined message to show in the results table
 * @example
 * ```typescript
 * await buildNoResultsMessage('acetone', false, true);
 * // 'No results found for "acetone"\nTry this advanced search: 2-propanone OR propanone OR 67-64-1'
 * ```
 * @source
 */
export async function buildNoResultsMessage(
  query: string,
  filtersActive: boolean,
  suggestAdvanced = false,
): Promise<string> {
  const lines = [i18n('search_no_results_for', [query])];

  if (filtersActive) {
    lines.push(i18n('search_try_broaden'));
  }

  const isAdvancedQuery = hasAdvancedSyntax(query);

  try {
    if (isAdvancedQuery) {
      // PubChem can't resolve an AST query, so only a simpler phrase can be offered.
      if (suggestAdvanced && !suggestedAdvancedQueries.has(query.trim().toLowerCase())) {
        const [simpler] = extractAllPositiveTerms(parseSearchQuery(query).ast);
        if (simpler) {
          lines.push(i18n('search_suggest_simpler', [simpler]));
        }
      }
      return lines.join('\n');
    }

    const excluded = await getZeroResultQueries();

    if (suggestAdvanced) {
      const advanced = await suggestAdvancedQuery(query, excluded);
      if (advanced) {
        suggestedAdvancedQueries.add(advanced.toLowerCase());
        lines.push(i18n('search_suggest_advanced', [advanced]));
        return lines.join('\n');
      }
    }

    const { name, cas } = await suggestAlternativeSearch(query, excluded);
    if (name) {
      lines.push(i18n('search_suggest_name', [name]));
    } else if (cas) {
      lines.push(i18n('search_suggest_cas', [cas]));
    }
  } catch (error) {
    logger.warn(`Failed to build alternative search suggestion: ${getErrorMessage(error)}`, {
      error,
    });
  }

  return lines.join('\n');
}

/**
 * Checks whether a product passes the pre-search filters set via the drawer.
 * Returns true if the product should be included in the results.
 */
function passesSearchFilters(
  product: Product,
  filters: SearchFilters,
  userSettings: UserSettings,
): boolean {
  // Availability filter
  if (filters.availability.length > 0) {
    const allowedStatuses = filters.availability.flatMap(
      (label) => AVAILABILITY_LABEL_MAP[label] ?? [],
    );
    // Read the product's own availability (normalized to the canonical enum by
    // ProductBuilder.setAvailability), not a nested variant's — variants never
    // carry availability, so the old `variants[0]` read was always empty/raw and
    // dropped every product. Mirrors the availability column's `row.original`.
    const productAvailability = (
      product.availability ??
      product.status ??
      product.statusTxt ??
      ''
    ).toLowerCase();

    if (productAvailability && !allowedStatuses.includes(productAvailability)) {
      return false;
    }
  }

  // Country filter
  if (filters.country.length > 0 && product.supplierCountry) {
    if (!filters.country.includes(product.supplierCountry)) {
      return false;
    }
  }

  // Shipping type filter — hierarchical: a broader supplier scope fulfills a
  // narrower requested one (a worldwide supplier satisfies a "domestic" filter).
  if (
    filters.shippingType.length > 0 &&
    product.supplierShipping !== undefined &&
    isShippingRange(product.supplierShipping)
  ) {
    const scope = product.supplierShipping;
    const covered = filters.shippingType.some(
      (requested) => isShippingRange(requested) && shippingCovers(scope, requested),
    );
    if (!covered) {
      return false;
    }
  }

  // Price range filter
  if (userSettings.priceMin != null && product.price < userSettings.priceMin) {
    return false;
  }
  if (userSettings.priceMax != null && product.price > userSettings.priceMax) {
    return false;
  }

  return true;
}

/**
 * Applies the per-supplier result limit after filtering.
 * Groups products by supplier and takes the first N from each.
 */
function applyPerSupplierLimit(products: Product[], limit: number): Product[] {
  const supplierCounts: Partial<Record<SupplierClassName, number>> = {};
  return products.filter((product) => {
    if (!isSupplierClassName(product.supplier)) return false;
    const supplier = product.supplier as SupplierClassName;
    supplierCounts[supplier] = (supplierCounts[supplier] ?? 0) + 1;
    return supplierCounts[supplier] <= limit;
  });
}

/**
 * Names why a search's `AbortController` was aborted, from its `signal.reason`.
 * Both deliberate abort sites pass a {@link SEARCH_ABORT_REASON} value, so
 * anything else (a stray abort, a browser-supplied `DOMException`) reports as
 * `"unknown"` rather than leaking a free-form message into analytics.
 * @param reason - The aborted signal's `reason`.
 * @returns One of the {@link SEARCH_ABORT_REASON} values, or `"unknown"`.
 * @example
 * ```ts
 * classifyAbortReason("user_aborted"); // => "user_aborted"
 * classifyAbortReason(new DOMException("stop", "AbortError")); // => "unknown"
 * ```
 * @source
 */
export function classifyAbortReason(reason: unknown): string {
  const known: readonly string[] = Object.values(SEARCH_ABORT_REASON);
  return typeof reason === 'string' && known.includes(reason) ? reason : 'unknown';
}

/**
 * Determines whether any pre-search filters are active.
 */
function hasActiveFilters(filters: SearchFilters, userSettings: UserSettings): boolean {
  return (
    filters.availability.length > 0 ||
    filters.country.length > 0 ||
    filters.shippingType.length > 0 ||
    userSettings.priceMin != null ||
    userSettings.priceMax != null
  );
}

/**
 * React v19 enhanced search hook that maintains streaming behavior.
 *
 * This version preserves the original streaming approach where results appear
 * in the table as they're found, with live counter updates, AND restores
 * session persistence so results are maintained across page reloads.
 *
 * When pre-search filters are active (set via the drawer), the hook:
 * 1. Fetches results with a higher limit to account for filtering
 * 2. Applies drawer filters (availability, country, shipping, price)
 * 3. Applies the per-supplier limit on the filtered set
 * @source
 */
export function useSearch() {
  const appContext = useAppContext();
  const { flashStatusText } = useStatusBar();
  const fetchControllerRef = useRef<AbortController>(new AbortController());
  // Guard to prevent the mount useEffect from triggering duplicate searches
  // when dependencies change (e.g. suppliers array getting a new reference
  // after LOAD_FROM_STORAGE dispatches in App.tsx).
  const isSearchInitiatedRef = useRef<boolean>(false);
  // Normalized query currently executing. Prevents a single submission from
  // running twice when both trigger paths fire (the useSearch mount effect and
  // App.tsx's session-storage listener → executeSearch) — and StrictMode double
  // invokes. Cleared when the search settles so a later re-search of the same
  // term still runs.
  const inFlightQueryRef = useRef<string | null>(null);

  const initialState: SearchState = {
    isLoading: false,
    isAborting: false,
    status: false,
    error: undefined,
    resultCount: 0,
  };

  const [state, setState] = useState<SearchState>(initialState);
  const [tableText, setTableText] = useState<string>('');
  const [searchResults, setSearchResults] = useState<Product[]>([]);
  // The query string of the most recently executed search. Displayed in the
  // results panel header so the user can see what they searched for.
  const [executedQuery, setExecutedQuery] = useState<string>('');
  // How each supplier's part of the most recent search ended, for the results header.
  const [supplierOutcomes, setSupplierOutcomes] = useState<SupplierOutcome[]>([]);

  // Guard to ensure session storage is only loaded once, even under StrictMode's
  // double-invoke of effects in development.
  const hasLoadedFromStorageRef = useRef<boolean>(false);

  // Load search results from Chrome storage on mount - this restores session persistence!
  useEffect(() => {
    if (hasLoadedFromStorageRef.current) return;
    hasLoadedFromStorageRef.current = true;

    const loadSearchData = async () => {
      try {
        // Check for a pending new-search submission *before* rehydrating from
        // IndexedDB. If one is queued, loading stale results first would flash
        // the previous search's rows into the table for a frame before the new
        // search's setSearchResults([]) clears them. Read both in parallel so
        // we don't add a serial round-trip to the hot path.
        const [cachedRecord, sessionData] = await Promise.all([
          getSearchResultsRecord(),
          cstorage.session.get([CACHE.QUERY, CACHE.SEARCH_IS_NEW_SEARCH, CACHE.SUPPLIER_OUTCOMES]),
        ]);
        const cachedResults = cachedRecord.data;

        const hasPendingSearch = Boolean(
          sessionData[CACHE.SEARCH_IS_NEW_SEARCH] &&
            sessionData[CACHE.QUERY] &&
            sessionData[CACHE.QUERY].trim(),
        );

        // In the full-tab view, App.tsx's storage.onChanged bridge consumes (and
        // removes) the SEARCH_IS_NEW_SEARCH flag and sets pendingSearchQuery *before*
        // this freshly-mounted effect runs. So the inbox flag alone can already be gone
        // while a search is still imminent — a live pendingSearchQuery also means "search
        // pending". Gate the cached-results rehydrate on both, otherwise a home-box search
        // that remounts this panel repaints the previous search's rows over the new one.
        const searchPending = hasPendingSearch || Boolean(appContext.pendingSearchQuery?.trim());

        if (!searchPending && cachedResults.length > 0) {
          logger.debug('Loading previous search results from IndexedDB', {
            length: cachedResults.length,
            results: cachedResults,
          });
          setSearchResults(cachedResults);
          setState((prev) => ({
            ...prev,
            resultCount: cachedResults.length,
            status: false, // Don't show status when loading from storage
          }));
          // Restore the query label shown in the results header so it survives a
          // popup reopen. Prefer the query persisted alongside the results (always
          // in sync with them); fall back to the session copy for legacy rows
          // written before the query was stored in IndexedDB.
          const restoredQuery =
            cachedRecord.query ??
            (typeof sessionData[CACHE.QUERY] === 'string' ? sessionData[CACHE.QUERY] : '');
          if (restoredQuery) {
            setExecutedQuery(restoredQuery);
          }
          const restoredOutcomes: unknown = sessionData[CACHE.SUPPLIER_OUTCOMES];
          if (isSupplierOutcomeList(restoredOutcomes)) {
            setSupplierOutcomes(restoredOutcomes);
          }
        }

        // Only execute search if this is a new search submission
        if (hasPendingSearch) {
          isSearchInitiatedRef.current = true;

          logger.debug('Found new search submission, executing search', {
            query: sessionData[CACHE.QUERY],
          });
          // Await the flag removal to prevent race conditions with re-runs
          try {
            await cstorage.session.remove([String(CACHE.SEARCH_IS_NEW_SEARCH)]);
          } catch (error) {
            logger.warn(
              `Failed to clear ${CACHE.SEARCH_IS_NEW_SEARCH} flag: ${getErrorMessage(error)}`,
              { error },
            );
          }

          logger.debug('executing search FROM USEFFECT', {
            query: sessionData[CACHE.QUERY],
          });
          // Execute the search - performSearch reads supplierResultLimit/suppliers
          // from appContext via its default parameters, so we don't need to pass them.
          performSearch({ query: sessionData[CACHE.QUERY] });
        }
      } catch (error) {
        logger.warn(`Failed to load search data from session storage: ${getErrorMessage(error)}`, {
          error,
        });
      }
    };
    loadSearchData();
  }, []);

  // Listen for external clears of search results (e.g. SpeedDial "Clear Results")
  useEffect(() => {
    const handler = () => {
      setSearchResults([]);
      setState((prev) => ({ ...prev, resultCount: 0, status: false }));
    };
    window.addEventListener(IDB_SEARCH_RESULTS_CLEARED, handler);
    return () => window.removeEventListener(IDB_SEARCH_RESULTS_CLEARED, handler);
  }, []);

  const performSearch = useCallback(
    async ({
      query,
      supplierResultLimit = appContext.userSettings.suppliers?.resultLimit ?? 15,
      suppliers = appContext.selectedSuppliers ?? [],
    }: {
      query: string;
      supplierResultLimit?: number;
      suppliers?: string[];
    }) => {
      // Drop a duplicate trigger for the same query already in flight. Set
      // synchronously (before any await) so two near-simultaneous callers can't
      // both pass the check. Cleared in the finally below once the search settles.
      const normalizedQuery = query.trim();
      if (inFlightQueryRef.current === normalizedQuery) {
        logger.debug('performSearch: duplicate in-flight query ignored', { query });
        return;
      }
      inFlightQueryRef.current = normalizedQuery;
      // Tag every remote log made while this search runs with its query, and with a trace id unique to
      // this run, so logs can be grouped by query and told apart between repeated runs of it.
      const traceId = generateTraceId();
      Logger.setContext({ search_query: normalizedQuery, trace_id: traceId });
      beginStatsRun();

      const { searchFilters } = appContext;
      const filtersActive = hasActiveFilters(searchFilters, appContext.userSettings);

      logger.debug('Starting search', {
        query,
        supplierResultLimit,
        suppliers,
        userSettings: appContext.userSettings,
        filtersActive,
        searchFilters,
      });
      // Reset state for new search. Clearing `tableText` here prevents a stale
      // empty-state message (e.g. "No results found for X" from the previous
      // search, or "Search aborted") from bleeding into the new search's
      // empty-state cell. While `isLoading === true` the cell renders
      // "Searching..." regardless, so clearing now doesn't cause a flash.
      setState({
        isLoading: true,
        isAborting: false,
        status: i18n('results_status_searching'),
        error: undefined,
        resultCount: 0,
      });
      setSearchResults([]);
      setSupplierOutcomes([]);
      setTableText('');
      setExecutedQuery(query);

      // Drop stale persisted results so a 0-result/aborted search doesn't
      // rehydrate them on next open. Silent so it doesn't bounce off the panel.
      await clearSearchResults({ notify: false });

      // Create a history entry immediately so it's recorded even if the search is cancelled or hangs.
      // The resultCount will be updated live as results stream in.
      const historyTimestamp = Date.now();
      // `suppliers` is the user's selection, which is empty for "no filter" (every supplier) and an
      // exclusion list when inverted, so resolve it to the number actually being searched.
      const invertSelection = appContext.userSettings.search?.invertSuppliersSelection ?? false;
      const selection = resolveSupplierSelection(suppliers, invertSelection, SUPPLIER_CLASS_NAMES);
      const supplierCount = selection.none
        ? 0
        : selection.suppliers.length || SUPPLIER_CLASS_NAMES.length;
      logger.log(`Searching ${supplierCount} suppliers`, {
        query,
        selectedSuppliers: suppliers,
        invertSelection,
      });
      void createInitialHistoryEntry(
        query,
        historyTimestamp,
        searchFilters,
        appContext.selectedSuppliers ?? [],
        appContext.userSettings.search?.invertSuppliersSelection ?? false,
      );

      // Signal search start — the badge controller owns the loading animation.
      emitSearchEvent(SearchEvent.STARTED, { query });

      // Taken alongside STARTED (rather than at the stream), so the reported
      // duration matches the window the loading overlay is actually up. Declared
      // out here so the catch branches below can report it too.
      const startSearchTime = performance.now();

      const columnFilterConfig = getColumnFilterConfig();
      const userLimit = appContext.userSettings.suppliers?.resultLimit ?? 15;

      // When filters are active, fetch more results so there's enough after filtering.
      // The per-supplier limit is applied post-filter, so we ask each supplier for more.
      const fetchLimit = filtersActive ? userLimit * 5 : userLimit;
      logger.debug('Calculated per-supplier fetch limit', {
        fetchLimit,
        userLimit,
        filtersActive,
        supplierResultLimit: appContext.userSettings.suppliers?.resultLimit,
      });

      // Create new abort controller for this search. Held in a local as well, so
      // the terminal branches below read this search's signal rather than
      // whatever the ref points at by the time they run.
      fetchControllerRef.current = new AbortController();
      const controller = fetchControllerRef.current;

      // Don't even query suppliers the active shipping/country filters rule out —
      // the post-filter would drop all their products anyway. Fall back to the
      // full selection if the filters would exclude every candidate (the
      // post-filter then yields zero results rather than querying everyone).
      // The drawer selection may be an exclusion list ("everything but these"); resolve it
      // to the suppliers to search first. `noSuppliersLeft` is an inverted selection that
      // covers every supplier, which must search nothing rather than fall back to "all".
      const { suppliers: selectedToQuery, none: noSuppliersLeft } = resolveSupplierSelection(
        appContext.selectedSuppliers ?? [],
        appContext.userSettings.search?.invertSuppliersSelection ?? false,
        SUPPLIER_CLASS_NAMES,
      );
      let suppliersToQuery = selectedToQuery;
      if (searchFilters.shippingType.length > 0 || searchFilters.country.length > 0) {
        const excluded = suppliersExcludedBySearchFilters(supplierShippingMeta(), searchFilters);
        if (excluded.size > 0) {
          const base = selectedToQuery.length > 0 ? selectedToQuery : SUPPLIER_CLASS_NAMES;
          const compatible = base.filter((name) => !excluded.has(name));
          if (compatible.length > 0) suppliersToQuery = compatible;
        }
      }

      // Authoritative result count, tracked from the data we actually produce.
      // `resultsTable.getRowCount()` only reflects the last committed render,
      // which lags the `setSearchResults` calls below (the streaming branch
      // defers them with startTransition), so reading it right after the
      // stream drains can spuriously report 0 — see the no-results check below.
      // Hoisted out of the try so the catch branches can report a partial count.
      let totalResults = 0;

      // Hoisted for the same reason — the catch branches read its supplier counters.
      let productQueryFactory: SupplierFactory<Product> | undefined;

      // Suppliers that contributed at least one product, for the end-of-search summary log.
      const suppliersWithResults = new Set<string>();

      /**
       * Snapshots what this search produced, for whichever terminal event fires.
       * @returns The outcome detail shared by COMPLETED, ABORTED, and FAILED.
       */
      const searchOutcome = (): SearchOutcomeDetail => ({
        count: totalResults,
        durationMs: Math.round(performance.now() - startSearchTime),
        suppliersQueried: productQueryFactory?.suppliersQueried ?? 0,
        suppliersCompleted: productQueryFactory?.suppliersCompleted ?? 0,
        exceptions: summarizeSearchExceptions(productQueryFactory?.supplierOutcomes ?? []),
      });

      /**
       * Per-supplier tally for the end-of-search log: how many suppliers had results, none, or
       * failed (and which failed). `suppliersNoResults` is derived, so it can be off by a supplier
       * whose products were all removed by filters or de-duplication.
       * @returns The search outcome plus the supplier breakdown.
       */
      const searchSummary = () => {
        const outcome = searchOutcome();
        const failedSuppliers = (productQueryFactory?.executionErrors ?? []).map(
          ({ supplier }) => supplier.supplierName,
        );
        return {
          resultCount: outcome.count,
          durationMs: outcome.durationMs,
          suppliersQueried: outcome.suppliersQueried,
          suppliersCompleted: outcome.suppliersCompleted,
          suppliersWithResults: suppliersWithResults.size,
          suppliersNoResults: Math.max(
            0,
            outcome.suppliersCompleted - suppliersWithResults.size - failedSuppliers.length,
          ),
          suppliersFailed: failedSuppliers.length,
          failedSuppliers,
        };
      };

      try {
        // Create the search factory object, which sets the query, supplier search limits,
        // and the abort controller for the search.
        // Loaded here rather than imported at the top: this is the only place the
        // popup needs a supplier *implementation*, and a static import would put all
        // ~36 supplier classes (plus SupplierBase and its graphql/zod/fuzzball deps)
        // in the startup bundle for a hook that mostly renders cached results.
        // Leave out suppliers switched off for failing repeatedly, until their retry is due.
        const health = await loadSupplierHealth();
        const autoDisabled = suppliersToSkip(health, Date.now(), health.version).filter(
          isSupplierClassName,
        );
        const { SupplierFactory: SupplierFactoryClass } = await import(
          '@/suppliers/SupplierFactory'
        );
        productQueryFactory = new SupplierFactoryClass(query, {
          limit: fetchLimit,
          controller,
          suppliers: suppliersToQuery,
          caching: appContext.userSettings.caching?.enabled,
          // The scorer selector lives behind advanced mode, so only honor the
          // override there; otherwise a stale value can't strand a normal user
          // on a non-default scorer — they fall through to the WRatio default.
          fuzzScorerOverride: appContext.advancedMode
            ? appContext.userSettings.fuzzScorerOverride
            : undefined,
          doNotCacheEmptyResults: appContext.userSettings.caching?.doNotCacheEmptyResults,
          cacheTtlMinutes: appContext.userSettings.caching?.ttlMinutes,
          noCacheStatusCodes: appContext.userSettings.noCacheStatusCodes,
          supplierSearchTimeBudgetSec: appContext.userSettings.supplierSearchTimeBudgetSec,
          fuzzyFilteringDisabled: appContext.userSettings.fuzzyFilteringDisabled,
          location: appContext.userSettings.location,
          excludeNonShippingSuppliers:
            appContext.userSettings.suppliers?.excludeNonShipping ?? true,
          hideRestrictedProducts: appContext.userSettings.search?.hideRestrictedProducts ?? true,
          disabledSuppliers: noSuppliersLeft
            ? [...SUPPLIER_CLASS_NAMES]
            : [...(appContext.userSettings.suppliers?.disabled ?? []), ...autoDisabled],
        });

        // Execute the search for all suppliers.
        const productQueryResults = await productQueryFactory.executeAllStream(
          searchConfig.supplierConcurrency,
        );

        // Tracks supplier-scoped identities already emitted this search so the
        // streaming branch can skip a product that arrives more than once,
        // keeping duplicates out of both the live table and storage.
        const seenKeys = new Set<string>();

        // When filters are active, collect all results first, then filter and limit.
        // When no filters are active, stream results directly for immediate UI feedback.
        if (filtersActive) {
          const allResults: Product[] = [];

          // Collect all streamed results
          for await (const result of productQueryResults) {
            allResults.push(result);

            // Show progress while collecting
            startTransition(() => {
              setState((prev) => ({
                ...prev,
                status: i18n('search_status_fetching', [String(allResults.length)]),
              }));
            });
          }

          // Drop products that streamed in more than once (same supplier-scoped
          // identity) before filtering, so duplicates never reach state/storage
          // and the per-supplier limit counts unique products.
          const uniqueResults = dedupeProducts(allResults);

          // Apply pre-search filters
          const filtered = uniqueResults.filter((product) =>
            passesSearchFilters(product, searchFilters, appContext.userSettings),
          );

          // Apply per-supplier limit on the filtered set
          const limited = applyPerSupplierLimit(filtered, userLimit);

          // Build column filter config for final results
          for (const result of limited) {
            updateColumnFilterFromResult(columnFilterConfig, result);
          }

          // Set all filtered+limited results at once. The badge count is driven
          // by ResultsTable emitting SearchEvent.RESULTS_COUNT off its filtered row count
          // count — committing this state update re-renders the table, which
          // re-emits the count, so no direct badge update is needed here.
          // Stamp the positional row index onto `_id`, leaving the real product
          // `id` intact so persisted results keep their true identity.
          const finalResults = limited.map((r, idx) => ({ ...r, _id: idx }));
          setSearchResults(finalResults);
          totalResults = finalResults.length;
          for (const result of finalResults) suppliersWithResults.add(result.supplier);

          // Record USD price history for the final result set (fire-and-forget;
          // dedup means unchanged prices add nothing).
          void recordProductPrices(finalResults, appContext.userSettings);

          // Save to Chrome storage and update history with final count
          await saveResultsToSession(finalResults, query);
          await updateHistoryResultCount(historyTimestamp, finalResults.length);

          logger.debug('Fetched and filtered search results', {
            allResults,
            filtered,
            finalResults,
          });
        } else {
          // No filters active — stream results into the table as they arrive.
          // Rows are appended in short batches and persisted on a throttle, so a
          // large search doesn't re-render and rewrite the whole set once per row.
          const streamed: Product[] = [];
          let pendingBatch: Product[] = [];
          let flushTimer: ReturnType<typeof setTimeout> | undefined;
          let lastPersistAt = performance.now();

          /**
           * Persists everything streamed so far and updates the live history count.
           * @returns A promise that settles once both writes do.
           */
          const persistStreamed = async (): Promise<void> => {
            const snapshot = [...streamed];
            await saveResultsToSession(snapshot, query);
            await updateHistoryResultCount(historyTimestamp, snapshot.length);
          };

          /** Appends the pending batch to the table and refreshes the status line. */
          const flushBatch = (): void => {
            flushTimer = undefined;
            if (pendingBatch.length === 0) return;
            const batch = pendingBatch;
            pendingBatch = [];
            const count = streamed.length;
            startTransition(() => {
              setState((prev) => ({
                ...prev,
                resultCount: count,
                status: i18n(
                  count === 1 ? 'search_status_found_one' : 'search_status_found_other',
                  [String(count)],
                ),
              }));
              setSearchResults((prevSearchResults) => [...prevSearchResults, ...batch]);
            });

            if (performance.now() - lastPersistAt < searchConfig.streamPersistIntervalMs) return;
            lastPersistAt = performance.now();
            void persistStreamed();
          };

          try {
            for await (const result of productQueryResults) {
              // Skip a product whose identity already streamed in this search, so
              // the same product is never appended (and persisted) twice.
              const dedupeKey = getProductDedupeKey(result);
              if (dedupeKey !== undefined) {
                if (seenKeys.has(dedupeKey)) continue;
                seenKeys.add(dedupeKey);
              }

              totalResults += 1;

              // Build column filter config for this result
              updateColumnFilterFromResult(columnFilterConfig, result);

              // `_id` carries the positional index; the real product `id` is left untouched.
              const productWithId = {
                ...result,
                _id: totalResults - 1,
              };
              suppliersWithResults.add(result.supplier);
              logger.trace('Received product from stream', {
                supplier: result.supplier,
                title: result.title,
              });

              // Record USD price history for this streamed product (fire-and-forget).
              void recordProductPrices([productWithId], appContext.userSettings);

              streamed.push(productWithId);
              pendingBatch.push(productWithId);
              flushTimer ??= setTimeout(flushBatch, searchConfig.streamFlushIntervalMs);
            }
          } finally {
            // Show and persist whatever arrived, even when the stream threw.
            clearTimeout(flushTimer);
            lastPersistAt = performance.now();
            flushBatch();
            await persistStreamed();
          }
        }

        const outcome = searchOutcome();

        logger.debug(`Found ${totalResults} products in ${outcome.durationMs} milliseconds`, {
          query,
          fetchLimit,
          productQueryResults,
          startSearchTime,
          outcome,
        });

        // If no results were found, then try to suggest alternative search terms using cactus.nci.nih.gov API.
        if (totalResults === 0) {
          // When the shipping filter alone emptied the supplier set, explain that
          // directly instead of the generic "no products" suggestion flow.
          const message = productQueryFactory.shippingExcludedAll
            ? i18n('search_no_shipping_suppliers')
            : await buildNoResultsMessage(
                query,
                filtersActive,
                appContext.userSettings.search?.suggestAdvancedQuery ?? false,
              );
          setTableText(message);
          logger.debug('Setting results table message', { tableText: message });
        } else {
          // Clear any status text from a previous search.
          setTableText('');
        }

        // Signal completion; the badge controller reconciles the final count.
        // A stopped search still lands here — SupplierFactory swallows each
        // supplier's AbortError, so the stream drains rather than throwing — so
        // tag the reason when the signal fired, letting consumers tell a full
        // search from one that was cut short.
        emitSearchEvent(SearchEvent.COMPLETED, {
          ...outcome,
          ...(controller.signal.aborted
            ? { abortReason: classifyAbortReason(controller.signal.reason) }
            : {}),
        });
        if (controller.signal.aborted) {
          logger.log('Search cut short', {
            ...searchSummary(),
            abortReason: classifyAbortReason(controller.signal.reason),
          });
        } else {
          logger.log('Search completed', { ...searchSummary() });
        }

        // Tally this search toward the review prompt. Past the in-flight guard, so
        // retriggers of the same query don't double-count. Fire-and-forget.
        void recordSearch(totalResults);

        // Final state - search complete
        // NOTE: Do NOT wrap in startTransition — the isLoading:false update must be
        // high priority so the LoadingBackdrop closes immediately. startTransition
        // would let React defer it behind the queued streaming updates indefinitely.
        setState({
          isLoading: false,
          isAborting: false,
          status: false, // Hide status when complete
          error: undefined,
          resultCount: totalResults,
        });
      } catch (error) {
        // Signal the terminal outcome; the badge controller clears the badge.
        // Either branch lands here once the stream has fully drained — including
        // after an abort, when in-flight requests have finished settling — so
        // this is where isLoading/isAborting reset and the overlay closes.
        if (error instanceof Error && error.name === 'AbortError') {
          emitSearchEvent(SearchEvent.ABORTED, {
            ...searchOutcome(),
            reason: classifyAbortReason(controller.signal.reason),
          });
          logger.log('Search aborted', {
            ...searchSummary(),
            reason: classifyAbortReason(controller.signal.reason),
          });
          setState((prev) => ({
            ...prev,
            isLoading: false,
            isAborting: false,
            status: i18n('search_status_aborted'),
            error: undefined,
          }));
          setTableText(i18n('search_status_aborted'));
        } else {
          emitSearchEvent(SearchEvent.FAILED, {
            ...searchOutcome(),
            error: error instanceof Error ? error.message : i18n('search_error_failed'),
          });
          logger.error(`Search failed: ${getErrorMessage(error)}`, { error, ...searchSummary() });
          setState((prev) => ({
            ...prev,
            isLoading: false,
            isAborting: false,
            status: false,
            error: error instanceof Error ? error.message : i18n('search_error_failed'),
          }));
        }
      } finally {
        // Release the guard so a later deliberate re-search of the same term runs.
        inFlightQueryRef.current = null;
        // Publish how each supplier fared, and keep it for a popup reopen.
        const outcomes = [...(productQueryFactory?.supplierOutcomes ?? [])];
        setSupplierOutcomes(outcomes);
        void saveSupplierOutcomes(outcomes);
        logSupplierOutcomes(outcomes);
        void noteSupplierHealth(outcomes, flashStatusText);
        // Stop tagging logs with this search, unless a newer search has already replaced it.
        if (Logger.getContext()?.trace_id === traceId) {
          Logger.setContext(undefined);
        }
        // Recording runs in every mode, but the popup can be closed the instant
        // results are shown — flush now instead of waiting on the debounce timer.
        void flushPendingStats();
        // Same exposure for price history: recordProductPrices calls above are
        // fire-and-forget and may still be mid-write when the popup closes.
        void flushPendingPriceHistory();
      }
    },
    [
      appContext.userSettings,
      appContext.selectedSuppliers,
      appContext.searchFilters,
      flashStatusText,
    ],
  );

  const executeSearch = useCallback(
    (query: string) => {
      if (!query.trim()) {
        return;
      }

      // Keep the drawer's search term in sync with whatever query is being executed
      if (appContext.searchFilters.titleQuery !== query.trim()) {
        appContext.setSearchFilters({ ...appContext.searchFilters, titleQuery: query.trim() });
      }

      logger.debug(`executing search FROM EXECUTESEARCH`, { query });
      // Use startTransition for better performance during search
      startTransition(() => {
        performSearch({ query });
      });
    },
    [appContext, performSearch],
  );

  /**
   * Remove a product from the current results and persist it to the
   * excluded-products list so future searches skip it as well. Drives the
   * "Ignore Product" context-menu action: it immediately drops the row from
   * the visible table, updates the session-storage snapshot so a reload
   * doesn't resurrect it, and writes the exclusion entry to local storage.
   *
   * Matching is done by `(url, supplier)` pair — identical to the shape of
   * the exclusion key used in `SupplierBase.getProductData`.
   *
   * @param product - The product to exclude and drop from results.
   * @example
   * ```ts
   * const { excludeProduct } = useSearch();
   * await excludeProduct(row.original);
   * ```
   * @source
   */
  const excludeProduct = useCallback(
    async (product: Product) => {
      if (!product?.url || !product?.supplier) return;
      let nextResults: Product[] = [];
      setSearchResults((prev) => {
        nextResults = prev.filter(
          (p) => !(p.url === product.url && p.supplier === product.supplier),
        );
        return nextResults;
      });
      // setSearchResults re-renders the table, which re-emits the count; no
      // direct badge update needed here.
      try {
        // Key the exclusion by the product's stable identity (same key the
        // product-detail cache uses); fall back to the URL when unstamped.
        await addExcludedProduct(product.cacheKey ?? product.url, product.supplier, {
          title: product.title,
          url: product.url,
        });
      } catch (error) {
        logger.warn(`Failed to persist excluded product: ${getErrorMessage(error)}`, { error });
      }
      // Persist the updated results so a reload doesn't resurrect the row. Keep the
      // current query so removing a row doesn't drop the header label.
      await saveResultsToSession(nextResults, executedQuery);
    },
    [executedQuery],
  );

  const handleStopSearch = useCallback(() => {
    logger.debug('Aborting the current search');
    // Signal the abort but keep the overlay up: requests already in flight will
    // keep streaming back until the supplier streams settle. Flip into the
    // "Aborting..." state now; performSearch resets isLoading/isAborting once the
    // stream finishes draining, which is what actually closes the overlay.
    fetchControllerRef.current.abort(SEARCH_ABORT_REASON.USER);
    startTransition(() => {
      setState((prev) => ({
        ...prev,
        isAborting: true,
        status: i18n('loading_aborting'),
      }));
    });
  }, []);

  // Listen for the global abort-search hotkey (mod+.) dispatched from App.tsx.
  // Kept here rather than in App.tsx so we have direct access to the local
  // AbortController ref without threading it through context.
  useEffect(() => {
    const handler = () => handleStopSearch();
    window.addEventListener(HotkeyEvent.ABORT_SEARCH, handler);
    return () => window.removeEventListener(HotkeyEvent.ABORT_SEARCH, handler);
  }, [handleStopSearch]);

  return {
    searchResults,
    isLoading: state.isLoading,
    isAborting: state.isAborting,
    statusLabel: state.status,
    error: state.error,
    resultCount: state.resultCount,
    executeSearch,
    handleStopSearch,
    excludeProduct,
    tableText,
    executedQuery,
    supplierOutcomes,
  };
}
