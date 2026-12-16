// ProductBuilder must be imported before SupplierBase (module-init cycle).
import { HttpError } from '@/helpers/exceptions';
import { Logger } from '@/utils/Logger';
import { ProductBuilder } from '@/utils/ProductBuilder';
import {
  SupplierChallengeError,
  SupplierHttpError,
  SupplierNetworkError,
  SupplierRateLimitError,
  SupplierUnavailableError,
  type SupplierError,
} from '@/helpers/supplierErrors';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onSupplierEvent, SUPPLIER_EVENT } from '@/events/supplierEvents';
import { SupplierBase } from '../SupplierBase';

const net = vi.hoisted(() => ({ fetchDecorator: vi.fn(), backgroundFetch: vi.fn() }));

vi.mock('@/helpers/fetch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/helpers/fetch')>()),
  fetchDecorator: (...args: unknown[]) => net.fetchDecorator(...args),
}));

vi.mock('@/helpers/backgroundFetch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/helpers/backgroundFetch')>()),
  backgroundFetch: (...args: unknown[]) => net.backgroundFetch(...args),
}));

class TestSupplier extends SupplierBase<unknown, Product> {
  public static readonly supplierName = 'HaltTestSupplier';
  public static readonly baseURL = 'https://example.invalid';
  public static readonly shipping = 'worldwide' as ShippingRange;
  public static readonly country = 'US' as CountryCode;
  public static readonly paymentMethods = [] as PaymentMethod[];

  protected titleSelector(): Maybe<string> {
    return '';
  }
  protected getUniqueProductKey(): string {
    return '';
  }
  protected async queryProducts(): Promise<ProductBuilder<Product>[] | void> {
    return [];
  }
}

/** The members these tests drive. */
type Internals = {
  fetch: (url: string) => Promise<unknown>;
  backgroundFetch: (url: string) => Promise<Response>;
  backgroundFetchOk: (url: string) => Promise<Response>;
  handleProductError: (error: unknown, message: string) => void;
  searchTally: { requestsFailed: number; parseErrors: number; exceptions?: object };
  requestCount: number;
};

const makeSupplier = () =>
  new TestSupplier('acetone', 5, new AbortController()) as unknown as Internals;

const OK = { status: 200, data: '{}', requestHash: 'h' };

/** Makes one request and returns what it rejected with (or `undefined` if it succeeded). */
async function request(supplier: Internals): Promise<unknown> {
  try {
    await supplier.fetch('https://example.invalid/p');
  } catch (error) {
    return error;
  }
  return undefined;
}

describe('SupplierBase halting a supplier for the rest of a search', () => {
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    net.fetchDecorator.mockReset();
    net.backgroundFetch.mockReset();
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    [
      'a bot check',
      new HttpError(403, '', '', { headers: { 'cf-mitigated': 'challenge' } }),
      SupplierChallengeError,
    ],
    ['a site that is down', new HttpError(522, ''), SupplierUnavailableError],
  ])('stops after the first request that hits %s', async (_name, failure, expected) => {
    const supplier = makeSupplier();
    net.fetchDecorator.mockRejectedValue(failure);

    const first = await request(supplier);
    const second = await request(supplier);
    const third = await request(supplier);

    expect(first).toBeInstanceOf(expected);
    expect(second).toBe(first);
    expect(third).toBe(first);
    expect(net.fetchDecorator).toHaveBeenCalledTimes(1);
  });

  it('counts the error once, not once per request that was not sent', async () => {
    const supplier = makeSupplier();
    net.fetchDecorator.mockRejectedValue(new HttpError(522, ''));

    await request(supplier);
    await request(supplier);
    await request(supplier);

    expect(supplier.searchTally).toMatchObject({
      requestsFailed: 1,
      exceptions: { unavailable: 1 },
    });
    expect(supplier.requestCount).toBe(1);
  });

  it('announces the error and the failed request once, not once per request that was not sent', async () => {
    const supplier = makeSupplier();
    const errors = vi.fn();
    const failures = vi.fn();
    const stopErrors = onSupplierEvent(SUPPLIER_EVENT.ERROR, errors);
    const stopFailures = onSupplierEvent(SUPPLIER_EVENT.REQUEST_FAILED, failures);
    net.fetchDecorator.mockRejectedValue(new HttpError(522, ''));

    const halt = await request(supplier);
    await request(supplier);
    await request(supplier);
    stopErrors();
    stopFailures();

    expect(errors).toHaveBeenCalledTimes(1);
    expect(errors).toHaveBeenCalledWith({ supplier: 'HaltTestSupplier', error: halt });
    expect(failures).toHaveBeenCalledTimes(1);
  });

  it('says once that it is stopping', async () => {
    const supplier = makeSupplier();
    net.fetchDecorator.mockRejectedValue(new HttpError(522, ''));

    await request(supplier);
    await request(supplier);

    const stops = warn.mock.calls.filter(([message]: unknown[]) =>
      String(message).startsWith('Stopping further requests'),
    );
    expect(stops).toHaveLength(1);
  });

  it('stops on the third rate-limited request, not before', async () => {
    const supplier = makeSupplier();
    net.fetchDecorator
      .mockRejectedValueOnce(new HttpError(429, ''))
      .mockResolvedValueOnce(OK)
      .mockRejectedValueOnce(new HttpError(429, ''))
      .mockRejectedValueOnce(new HttpError(429, ''))
      .mockResolvedValue(OK);

    expect(await request(supplier)).toBeInstanceOf(SupplierRateLimitError);
    expect(await request(supplier)).toBeUndefined();
    expect(await request(supplier)).toBeInstanceOf(SupplierRateLimitError);
    const third = await request(supplier);
    expect(third).toBeInstanceOf(SupplierRateLimitError);

    expect(await request(supplier)).toBe(third);
    expect(net.fetchDecorator).toHaveBeenCalledTimes(4);
  });

  it('stops on three network failures in a row, and a success in between clears the run', async () => {
    const supplier = makeSupplier();
    const offline = () => new TypeError('Failed to fetch');
    net.fetchDecorator
      .mockRejectedValueOnce(offline())
      .mockRejectedValueOnce(offline())
      .mockResolvedValueOnce(OK)
      .mockRejectedValueOnce(offline())
      .mockRejectedValueOnce(offline())
      .mockResolvedValueOnce(OK)
      .mockRejectedValue(offline());

    for (let i = 0; i < 6; i += 1) {
      await request(supplier);
    }
    expect(net.fetchDecorator).toHaveBeenCalledTimes(6);

    await request(supplier);
    await request(supplier);
    const last = await request(supplier);
    expect(last).toBeInstanceOf(SupplierNetworkError);
    expect(net.fetchDecorator).toHaveBeenCalledTimes(9);

    expect(await request(supplier)).toBe(last);
    expect(net.fetchDecorator).toHaveBeenCalledTimes(9);
  });

  it('never stops for errors that are about one product', async () => {
    const supplier = makeSupplier();
    net.fetchDecorator.mockRejectedValue(new HttpError(404, 'Not Found'));

    for (let i = 0; i < 5; i += 1) {
      expect(await request(supplier)).toBeInstanceOf(SupplierHttpError);
    }
    expect(net.fetchDecorator).toHaveBeenCalledTimes(5);
  });

  it('does not stop other suppliers, or the same supplier in the next search', async () => {
    const blocked = makeSupplier();
    net.fetchDecorator.mockRejectedValueOnce(new HttpError(522, '')).mockResolvedValue(OK);
    await request(blocked);

    const otherSupplier = makeSupplier();
    expect(await request(otherSupplier)).toBeUndefined();
    expect(await request(blocked)).toBeInstanceOf(SupplierUnavailableError);
    expect(net.fetchDecorator).toHaveBeenCalledTimes(2);
  });

  it("halts on a platform's own status code, counting it once under its refined type", async () => {
    class PlatformSupplier extends TestSupplier {
      protected override refineError(error: SupplierError): SupplierError {
        return error.status === 430
          ? new SupplierChallengeError('Platform 430: rejected', { status: 430 })
          : error;
      }
    }
    const supplier = new PlatformSupplier(
      'acetone',
      5,
      new AbortController(),
    ) as unknown as Internals;
    net.fetchDecorator.mockRejectedValue(new HttpError(430, ''));

    const first = await request(supplier);
    expect(first).toBeInstanceOf(SupplierChallengeError);
    expect(await request(supplier)).toBe(first);
    expect(net.fetchDecorator).toHaveBeenCalledTimes(1);
    expect(supplier.searchTally.exceptions).toEqual({ challenge: 1 });
  });

  it('reports the halt once for products, then skips the rest quietly', async () => {
    const supplier = makeSupplier();
    net.fetchDecorator.mockRejectedValue(new HttpError(522, ''));
    const halt = await request(supplier);
    warn.mockClear();

    supplier.handleProductError(halt, 'Error fetching product data');
    supplier.handleProductError(await request(supplier), 'Error fetching product data');
    supplier.handleProductError(await request(supplier), 'Error fetching product data');

    expect(warn).toHaveBeenCalledTimes(1);
    expect(supplier.searchTally.parseErrors).toBe(1);
  });

  describe('background requests', () => {
    const URL = 'https://example.invalid/p';

    it.each([
      ['a bot check', 403, { 'cf-mitigated': 'challenge' }, SupplierChallengeError, 'challenge'],
      ['a site that is down', 522, {}, SupplierUnavailableError, 'unavailable'],
    ])('stops after a background request hits %s', async (_name, status, headers, type, code) => {
      const supplier = makeSupplier();
      net.backgroundFetch.mockImplementation(async () => new Response('', { status, headers }));

      await expect(supplier.backgroundFetchOk(URL)).rejects.toThrow(type);
      await expect(supplier.backgroundFetchOk(URL)).rejects.toThrow(type);

      expect(net.backgroundFetch).toHaveBeenCalledTimes(1);
      expect(supplier.searchTally.exceptions).toEqual({ [code]: 1 });
    });

    it('classifies a 429 and stops on the third', async () => {
      const supplier = makeSupplier();
      net.backgroundFetch.mockImplementation(async () => new Response('', { status: 429 }));

      for (let i = 0; i < 5; i += 1) {
        await expect(supplier.backgroundFetchOk(URL)).rejects.toThrow(SupplierRateLimitError);
      }
      expect(net.backgroundFetch).toHaveBeenCalledTimes(3);
    });

    it('hands back an error status from a plain backgroundFetch without counting it', async () => {
      const supplier = makeSupplier();
      net.backgroundFetch.mockImplementation(async () => new Response('', { status: 404 }));

      expect((await supplier.backgroundFetch(URL)).status).toBe(404);
      expect(supplier.searchTally.exceptions).toBeUndefined();
    });

    it('clears the run of network failures when the supplier answers', async () => {
      const supplier = makeSupplier();
      const offline = () => new TypeError('Failed to fetch');
      net.backgroundFetch
        .mockRejectedValueOnce(offline())
        .mockRejectedValueOnce(offline())
        .mockResolvedValueOnce(new Response('ok'))
        .mockRejectedValueOnce(offline())
        .mockResolvedValueOnce(new Response('ok'));

      for (let i = 0; i < 5; i += 1) {
        await supplier.backgroundFetch(URL).catch(() => undefined);
      }
      expect(net.backgroundFetch).toHaveBeenCalledTimes(5);
    });
  });
});
