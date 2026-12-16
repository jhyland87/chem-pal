/**
 * Connects the supplier events ({@link "../events/supplierEvents"}) to the stats store's
 * counters. This file is the only link between the two: suppliers emit without knowing about
 * stats, and the store counts without knowing about events.
 *
 * @category Utils
 * @source
 */
import { onSupplierEvent, SUPPLIER_EVENT, type SupplierEventType } from '@/events/supplierEvents';
import {
  incrementCounter,
  incrementException,
  type SupplierCounter,
} from '@/utils/SupplierStatsStore';

/** Which counter goes up for each event. Errors are counted by type instead, see below. */
const COUNTED_EVENTS: ReadonlyArray<{
  readonly event: Exclude<SupplierEventType, typeof SUPPLIER_EVENT.ERROR>;
  readonly counter: SupplierCounter;
}> = [
  { event: SUPPLIER_EVENT.SEARCH_STARTED, counter: 'searchQueryCount' },
  { event: SUPPLIER_EVENT.REQUEST_SUCCEEDED, counter: 'successCount' },
  { event: SUPPLIER_EVENT.REQUEST_FAILED, counter: 'failureCount' },
  { event: SUPPLIER_EVENT.PRODUCT_FETCHED, counter: 'uniqueProductCount' },
  { event: SUPPLIER_EVENT.PARSE_FAILED, counter: 'parseErrorCount' },
];

/** Removes the listeners, while recording is on. */
let stopRecording: (() => void) | undefined;

/**
 * Starts recording supplier stats in this context. Call it once at startup, before the first
 * search; calling it again changes nothing. A context that never calls it records nothing: the
 * service worker doesn't, so scheduled price checks stay out of stats that describe the user's
 * own searches.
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
    ...COUNTED_EVENTS.map(({ event, counter }) =>
      onSupplierEvent(event, ({ supplier }) => incrementCounter(supplier, counter)),
    ),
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
