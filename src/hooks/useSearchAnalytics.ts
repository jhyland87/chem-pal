import { onSearchEvent, SearchEvent, type SearchOutcomeDetail } from '@/events/searchEvents';
import { trackEvent, type AnalyticsValue } from '@/helpers/analytics';
import { useEffect } from 'react';

/**
 * PostHog properties describing how a search run turned out, derived from a
 * terminal search event's {@link SearchOutcomeDetail}: the term, the result count, and how many
 * supplier errors were thrown in total, by type and by supplier.
 * @param outcome - The terminal event's outcome detail.
 * @param searchTerm - The term the search was started with.
 * @returns Non-PII event properties, ready for {@link trackEvent}.
 * @example
 * ```ts
 * outcomeParams(
 *   {
 *     count: 3,
 *     durationMs: 1240,
 *     suppliersQueried: 8,
 *     suppliersCompleted: 2,
 *     exceptions: {
 *       total: 3,
 *       byType: { rate_limited: 2, parse: 1 },
 *       bySupplier: { Ambeed: { rate_limited: 2 }, VWR: { parse: 1 } },
 *     },
 *   },
 *   'acetone',
 * );
 * // => { search_term: 'acetone', result_count: 3, duration_ms: 1240,
 * //      suppliers_queried: 8, suppliers_completed: 2, exception_count: 3,
 * //      exceptions_by_type: { rate_limited: 2, parse: 1 },
 * //      exceptions_by_supplier: { Ambeed: { rate_limited: 2 }, VWR: { parse: 1 } } }
 * ```
 * @source
 */
function outcomeParams(
  outcome: SearchOutcomeDetail,
  searchTerm: string,
): Record<string, AnalyticsValue> {
  const exceptions = outcome.exceptions;
  return {
    search_term: searchTerm,
    result_count: outcome.count,
    duration_ms: outcome.durationMs,
    suppliers_queried: outcome.suppliersQueried,
    suppliers_completed: outcome.suppliersCompleted,
    exception_count: exceptions?.total ?? 0,
    exceptions_by_type: { ...exceptions?.byType },
    exceptions_by_supplier: Object.fromEntries(
      Object.entries(exceptions?.bySupplier ?? {}).map(([supplier, counts]) => [
        supplier,
        { ...counts },
      ]),
    ),
  };
}

/**
 * Subscribes to the search-lifecycle event bus and forwards it to PostHog, keeping
 * analytics out of the search hook itself (the producers stay decoupled from
 * consumers). Mirrors the `useBadgeController` hook.
 *
 * - `SearchEvent.STARTED` → `search_query` (with the search term)
 * - `SearchEvent.COMPLETED` → `search_results`, or `search_terminated` when the
 *   stream only drained because the search was aborted
 * - `SearchEvent.ABORTED` / `SearchEvent.FAILED` → `search_terminated`
 *
 * Every terminal event also carries the supplier errors thrown during the search
 * (`exception_count`, `exceptions_by_type`, `exceptions_by_supplier`), whether it finished,
 * was stopped or failed.
 *
 * A search that ended early reports `search_terminated` *instead of*
 * `search_results`, so the duration and result-count distributions on
 * `search_results` describe complete runs only. Mount once, near the app root.
 * @returns Nothing.
 * @example
 * ```tsx
 * function App() {
 *   useSearchAnalytics();
 *   // ...
 * }
 * ```
 * @source
 */
export function useSearchAnalytics(): void {
  useEffect(() => {
    // Remember the most recent started query so the terminal events (which carry
    // only the outcome) can attach the term to their event.
    let lastQuery = '';
    const unsubscribers = [
      onSearchEvent(SearchEvent.STARTED, ({ query }) => {
        lastQuery = query.trim();
        void trackEvent('search_query', { search_term: lastQuery });
      }),
      onSearchEvent(SearchEvent.COMPLETED, ({ abortReason, ...outcome }) => {
        const params = outcomeParams(outcome, lastQuery);
        if (abortReason === undefined) {
          void trackEvent('search_results', params);
          return;
        }
        void trackEvent('search_terminated', { ...params, reason: abortReason });
      }),
      onSearchEvent(SearchEvent.ABORTED, ({ reason, ...outcome }) => {
        void trackEvent('search_terminated', {
          ...outcomeParams(outcome, lastQuery),
          reason: reason ?? 'unknown',
        });
      }),
      onSearchEvent(SearchEvent.FAILED, ({ error, ...outcome }) => {
        void trackEvent('search_terminated', {
          ...outcomeParams(outcome, lastQuery),
          reason: 'error',
          ...(error ? { error_message: error } : {}),
        });
      }),
    ];
    return () => {
      for (const unsubscribe of unsubscribers) unsubscribe();
    };
  }, []);
}
