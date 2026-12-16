// ProductBuilder must be imported before SupplierBase (module-init cycle).
import { ProductBuilder } from '@/utils/ProductBuilder';
import {
  SearchAbortedError,
  SupplierHttpError,
  SupplierParseError,
  SupplierUnavailableError,
} from '@/helpers/supplierErrors';
import { HttpError } from '@/helpers/exceptions';
import { Logger } from '@/utils/Logger';
import { parseSearchQuery } from '@/utils/search-query/parseSearchQuery';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SupplierBase } from '../SupplierBase';

const mocks = vi.hoisted(() => ({ fetchDecorator: vi.fn(), cacheQueryResults: vi.fn() }));

vi.mock('@/helpers/fetch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/helpers/fetch')>()),
  fetchDecorator: (...args: unknown[]) => mocks.fetchDecorator(...args),
}));

vi.mock('@/utils/SupplierCache', () => ({
  SupplierCache: class {
    generateCacheKey(query: string) {
      return query;
    }
    async getCachedQueryEntry() {
      return null;
    }
    cacheQueryResults = mocks.cacheQueryResults;
  },
}));

/** What each term's search does: the product titles it finds, or an error it throws. */
type Outcomes = Record<string, () => Promise<string[]>>;

class TestSupplier extends SupplierBase<unknown, Product> {
  public static readonly supplierName = 'FallbackTestSupplier';
  public static readonly baseURL = 'https://example.invalid';
  public static readonly shipping = 'worldwide' as ShippingRange;
  public static readonly country = 'US' as CountryCode;
  public static readonly paymentMethods = [] as PaymentMethod[];

  public outcomes: Outcomes = {};
  public readonly searched: string[] = [];

  protected titleSelector(): Maybe<string> {
    return '';
  }
  protected getUniqueProductKey(): string {
    return '';
  }
  /** A fixed order, so each test controls which term fails first. */
  protected override deriveFallbackTerms(): string[] {
    return ['acetone', 'ethanol', 'toluene'];
  }
  protected async queryProducts(term: string): Promise<ProductBuilder<Product>[] | void> {
    this.searched.push(term);
    const titles = await this.outcomes[term]();
    return titles.map((title) =>
      new ProductBuilder<Product>(this.baseURL).setBasicInfo(title, `/${title}`, 'Test'),
    );
  }

  /** Runs the query phase and returns the titles it found. */
  public async search(): Promise<unknown[] | undefined> {
    const builders = await this.queryProductsWithCache(this.query);
    return builders?.map((builder) => builder.get('title'));
  }

  /** Sends one request through the real `fetch`, so its failures can halt the supplier. */
  public request(): Promise<unknown> {
    return this.fetch('https://example.invalid/search');
  }
}

const QUERY = 'acetone OR ethanol OR toluene';

const makeSupplier = (outcomes: Outcomes) => {
  const supplier = new TestSupplier(QUERY, 10, new AbortController());
  supplier.setParsedQuery(parseSearchQuery(QUERY));
  supplier.initCache();
  supplier.outcomes = outcomes;
  return supplier;
};

const finds = (title: string) => async () => [title];
const fails = (error: Error) => async () => {
  throw error;
};

describe('SupplierBase advanced-search fallback when a term fails', () => {
  beforeEach(() => {
    mocks.fetchDecorator.mockReset();
    mocks.cacheQueryResults.mockReset();
    for (const level of ['debug', 'warn', 'error'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
    }
  });

  afterEach(() => vi.restoreAllMocks());

  it('caches the products of every term when none fails', async () => {
    const supplier = makeSupplier({
      acetone: finds('A'),
      ethanol: finds('E'),
      toluene: finds('T'),
    });
    expect(await supplier.search()).toEqual(['A', 'E', 'T']);
    expect(mocks.cacheQueryResults).toHaveBeenCalledTimes(1);
  });

  it("keeps the other terms' products, counts the error and skips the cache", async () => {
    const supplier = makeSupplier({
      acetone: finds('A'),
      ethanol: fails(new SupplierParseError('Bad JSON')),
      toluene: finds('T'),
    });
    expect(await supplier.search()).toEqual(['A', 'T']);
    expect(supplier.searchTally.exceptions).toEqual({ parse: 1 });
    expect(mocks.cacheQueryResults).not.toHaveBeenCalled();
  });

  it('fails with the first error when no term found anything', async () => {
    const first = new SupplierHttpError('HTTP Error: 500', { status: 500 });
    const supplier = makeSupplier({
      acetone: fails(first),
      ethanol: async () => [],
      toluene: fails(new SupplierParseError('Bad JSON')),
    });
    await expect(supplier.search()).rejects.toBe(first);
    expect(supplier.searched).toEqual(['acetone', 'ethanol', 'toluene']);
  });

  it('stops at an aborted search but keeps what was found', async () => {
    const supplier = makeSupplier({
      acetone: finds('A'),
      ethanol: fails(new SearchAbortedError('Search aborted')),
      toluene: finds('T'),
    });
    expect(await supplier.search()).toEqual(['A']);
    expect(supplier.searched).toEqual(['acetone', 'ethanol']);
    expect(mocks.cacheQueryResults).not.toHaveBeenCalled();
  });

  it('stops once the supplier is halted but keeps what was found', async () => {
    mocks.fetchDecorator.mockRejectedValue(new HttpError(522, ''));
    const supplier = makeSupplier({ acetone: finds('A'), toluene: finds('T') });
    supplier.outcomes.ethanol = async () => {
      await supplier.request();
      return [];
    };
    expect(await supplier.search()).toEqual(['A']);
    expect(supplier.searched).toEqual(['acetone', 'ethanol']);
    await expect(supplier.request()).rejects.toThrow(SupplierUnavailableError);
    expect(mocks.fetchDecorator).toHaveBeenCalledTimes(1);
  });
});
