import { emitSupplierEvent, onSupplierEvent, SUPPLIER_EVENT } from '@/events/supplierEvents';
import { SupplierParseError } from '@/helpers/supplierErrors';
import { Logger } from '@/utils/Logger';
import { afterEach, describe, expect, it, vi } from 'vitest';

describe('supplierEvents', () => {
  afterEach(() => vi.restoreAllMocks());

  it('delivers an event to its listeners with its payload', () => {
    const first = vi.fn();
    const second = vi.fn();
    const stops = [
      onSupplierEvent(SUPPLIER_EVENT.REQUEST_FAILED, first),
      onSupplierEvent(SUPPLIER_EVENT.REQUEST_FAILED, second),
    ];

    emitSupplierEvent(SUPPLIER_EVENT.REQUEST_FAILED, { supplier: 'Ambeed' });
    stops.forEach((stop) => stop());

    expect(first).toHaveBeenCalledWith({ supplier: 'Ambeed' });
    expect(second).toHaveBeenCalledWith({ supplier: 'Ambeed' });
  });

  it('carries the error on an error event', () => {
    const listener = vi.fn();
    const stop = onSupplierEvent(SUPPLIER_EVENT.ERROR, listener);
    const error = new SupplierParseError('Bad JSON');

    emitSupplierEvent(SUPPLIER_EVENT.ERROR, { supplier: 'Ambeed', error });
    stop();

    expect(listener).toHaveBeenCalledWith({ supplier: 'Ambeed', error });
  });

  it('only calls listeners of the emitted type', () => {
    const listener = vi.fn();
    const stop = onSupplierEvent(SUPPLIER_EVENT.REQUEST_SUCCEEDED, listener);

    emitSupplierEvent(SUPPLIER_EVENT.REQUEST_FAILED, { supplier: 'Ambeed' });
    stop();

    expect(listener).not.toHaveBeenCalled();
  });

  it('stops delivering after unsubscribing', () => {
    const listener = vi.fn();
    onSupplierEvent(SUPPLIER_EVENT.PRODUCT_FETCHED, listener)();

    emitSupplierEvent(SUPPLIER_EVENT.PRODUCT_FETCHED, { supplier: 'Ambeed' });

    expect(listener).not.toHaveBeenCalled();
  });

  it('does nothing when nobody is listening', () => {
    expect(() =>
      emitSupplierEvent(SUPPLIER_EVENT.SEARCH_STARTED, { supplier: 'Ambeed' }),
    ).not.toThrow();
  });

  it('logs a listener that throws and still calls the others', () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const after = vi.fn();
    const stops = [
      onSupplierEvent(SUPPLIER_EVENT.PARSE_FAILED, () => {
        throw new Error('listener broke');
      }),
      onSupplierEvent(SUPPLIER_EVENT.PARSE_FAILED, after),
    ];

    expect(() =>
      emitSupplierEvent(SUPPLIER_EVENT.PARSE_FAILED, { supplier: 'Ambeed' }),
    ).not.toThrow();
    stops.forEach((stop) => stop());

    expect(after).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
