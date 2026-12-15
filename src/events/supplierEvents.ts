/**
 * Typed events for what a supplier does while it is being searched: a request that worked, a
 * request that failed, a product fetched, an error thrown.
 *
 * Supplier classes only announce these; they don't know who is listening. The stats store
 * ({@link "../utils/SupplierStatsStore"}) is the listener today, and it only listens once
 * `startStatsRecording()` has been called, so a context that never calls it (the service
 * worker) records nothing, and removing stats means removing that one call.
 *
 * Unlike {@link "./searchEvents"} these are not dispatched on `window`: suppliers also run in
 * the service worker, which has none. Listeners are called synchronously, in the order they
 * subscribed.
 *
 * @category Events
 * @source
 */
import { getErrorMessage } from '@/helpers/exceptions';
import type { SupplierError } from '@/helpers/supplierErrors';
import { Logger } from '@/utils/Logger';

const logger = new Logger('supplierEvents');

/**
 * Supplier event names. Use the member everywhere, never the raw string.
 * @category Events
 * @example
 * ```ts
 * emitSupplierEvent(SUPPLIER_EVENT.REQUEST_FAILED, { supplier: 'Ambeed' });
 * ```
 * @source
 */
export const SUPPLIER_EVENT = {
  /** A supplier started its part of a search. */
  SEARCH_STARTED: 'search_started',
  /** A request to the supplier got a usable answer (not served from cache). */
  REQUEST_SUCCEEDED: 'request_succeeded',
  /** A request to the supplier failed: no answer, an error status, or an empty body. */
  REQUEST_FAILED: 'request_failed',
  /** A product's details were fetched from the supplier (not served from cache). */
  PRODUCT_FETCHED: 'product_fetched',
  /** A product, or the supplier's whole search, could not be processed. */
  PARSE_FAILED: 'parse_failed',
  /** A `SupplierError` was thrown; emitted once per error, never for a stopped search. */
  ERROR: 'error',
} as const;

/**
 * Any one of the {@link SUPPLIER_EVENT} names.
 * @category Events
 * @source
 */
export type SupplierEventType = (typeof SUPPLIER_EVENT)[keyof typeof SUPPLIER_EVENT];

/**
 * What every supplier event carries.
 * @category Events
 * @source
 */
export interface SupplierEventDetail {
  /** The supplier's display name (`supplierName`, not the class name). */
  readonly supplier: string;
}

/**
 * What a {@link SUPPLIER_EVENT.ERROR} event carries.
 * @category Events
 * @source
 */
export interface SupplierErrorEventDetail extends SupplierEventDetail {
  /** The error that was thrown. */
  readonly error: SupplierError;
}

/**
 * The payload of each supplier event, by event name.
 * @category Events
 * @source
 */
export interface SupplierEventDetailMap {
  [SUPPLIER_EVENT.SEARCH_STARTED]: SupplierEventDetail;
  [SUPPLIER_EVENT.REQUEST_SUCCEEDED]: SupplierEventDetail;
  [SUPPLIER_EVENT.REQUEST_FAILED]: SupplierEventDetail;
  [SUPPLIER_EVENT.PRODUCT_FETCHED]: SupplierEventDetail;
  [SUPPLIER_EVENT.PARSE_FAILED]: SupplierEventDetail;
  [SUPPLIER_EVENT.ERROR]: SupplierErrorEventDetail;
}

/** A listener for one event type. */
type Listener<K extends SupplierEventType> = (detail: SupplierEventDetailMap[K]) => void;

/** The listeners of each event type. */
type ListenerSets = { [K in SupplierEventType]?: Set<Listener<K>> };

const listeners: ListenerSets = {};

/**
 * The listeners subscribed to an event type, creating the set on first use.
 * @param type - The event type
 * @returns The mutable set of that type's listeners
 * @source
 */
function listenersFor<K extends SupplierEventType>(type: K): Set<Listener<K>> {
  const existing: Set<Listener<K>> | undefined = listeners[type];
  if (existing) {
    return existing;
  }
  const created = new Set<Listener<K>>();
  // Assigned through a narrowed view: indexing by the generic key widens the slot's type.
  const slots: { [P in K]?: Set<Listener<P>> } = listeners;
  slots[type] = created;
  return created;
}

/**
 * Announces something a supplier did. A no-op when nobody is listening, and a listener that
 * throws is logged and skipped, so a broken listener can never fail a search.
 * @category Events
 * @param type - The event ({@link SUPPLIER_EVENT} member)
 * @param detail - The typed payload for `type`
 * @example
 * ```ts
 * emitSupplierEvent(SUPPLIER_EVENT.REQUEST_SUCCEEDED, { supplier: 'Ambeed' });
 * emitSupplierEvent(SUPPLIER_EVENT.ERROR, { supplier: 'Ambeed', error });
 * ```
 * @source
 */
export function emitSupplierEvent<K extends SupplierEventType>(
  type: K,
  detail: SupplierEventDetailMap[K],
): void {
  for (const listener of listenersFor(type)) {
    try {
      listener(detail);
    } catch (error) {
      logger.warn(`Supplier event listener failed: ${getErrorMessage(error)}`, { error, type });
    }
  }
}

/**
 * Subscribes to a supplier event.
 * @category Events
 * @param type - The event ({@link SUPPLIER_EVENT} member)
 * @param listener - Receives the typed payload for `type`
 * @returns A function that removes the listener
 * @example
 * ```ts
 * const stop = onSupplierEvent(SUPPLIER_EVENT.ERROR, ({ supplier, error }) => {
 *   console.log(supplier, error.code);
 * });
 * stop(); // unsubscribe
 * ```
 * @source
 */
export function onSupplierEvent<K extends SupplierEventType>(
  type: K,
  listener: Listener<K>,
): () => void {
  const set = listenersFor(type);
  set.add(listener);
  return () => {
    set.delete(listener);
  };
}
