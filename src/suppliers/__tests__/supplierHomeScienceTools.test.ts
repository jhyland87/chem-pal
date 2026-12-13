// ProductBuilder must be imported before SupplierBase (module-init cycle).
import { ProductBuilder } from '@/utils/ProductBuilder';
import {
  resetChromeStorageMock,
  setupChromeStorageMock,
} from '@/__fixtures__/helpers/chrome/storageMock';
import { PRODUCT_REFRESH_STATUS } from '@/constants/common';
import { HttpError } from '@/helpers/exceptions';
import type { ProductRef } from '@/helpers/productRef';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import bySku from '../__fixtures__/homesciencetools/by-sku.json';
import bySkuNone from '../__fixtures__/homesciencetools/by-sku-none.json';
import searchResponse from '../__fixtures__/homesciencetools/search.json';
import { SupplierHomeScienceTools } from '../SupplierHomeScienceTools';

/** A request to the stubbed search service. */
type Call = {
  path: string;
  host?: string;
  params?: Record<string, unknown>;
  rethrowErrors?: boolean;
};

/** The supplier's protected surface, exposed for the tests. */
type Internals = {
  queryProducts: (query: string, limit?: number) => Promise<ProductBuilder<Product>[] | void>;
  refreshProducts: SupplierHomeScienceTools['refreshProducts'];
};

beforeAll(() => {
  setupChromeStorageMock();
});

beforeEach(() => {
  resetChromeStorageMock();
});

afterEach(() => vi.restoreAllMocks());

/** A supplier whose search returns `response`, with the fuzzy filter bypassed. */
const makeSupplier = (response: unknown = searchResponse) => {
  const supplier = new SupplierHomeScienceTools('sodium', 10, new AbortController());
  vi.spyOn(supplier as never, 'fuzzyFilterAst').mockImplementation((items: unknown) => items);
  const httpGetJson = vi
    .spyOn(supplier as never, 'httpGetJson')
    .mockResolvedValue(response as never) as unknown as { mock: { calls: [Call][] } };
  return { supplier: supplier as unknown as Internals, httpGetJson };
};

/** Searches `response` and returns the products as plain objects. */
const search = async (response: unknown = searchResponse) => {
  const builders = (await makeSupplier(response).supplier.queryProducts('sodium', 10)) ?? [];
  return builders.map((builder) => builder.dump());
};

describe('SupplierHomeScienceTools search', () => {
  it('queries the search service for one page of results', async () => {
    const { supplier, httpGetJson } = makeSupplier();
    await supplier.queryProducts('sodium', 10);
    expect(httpGetJson.mock.calls).toHaveLength(1);
    expect(httpGetJson.mock.calls[0][0]).toEqual({
      path: '/api/search/search.json',
      host: 'atjhlx.a.athoscommerce.net',
      params: { siteId: 'atjhlx', q: 'sodium', resultsPerPage: 100 },
    });
  });

  it('reads title, price, pack size and link from each result', async () => {
    expect(await search()).toMatchObject([
      {
        title: 'Sodium Chloride, 30 g',
        supplier: 'Home Science Tools',
        url: 'https://www.homesciencetools.com/product/sodium-chloride/',
        price: 4.5,
        currencyCode: 'USD',
        quantity: 30,
        uom: 'g',
        sku: 'CH-NACL',
        cacheKey: 'CH-NACL',
      },
      { title: 'Sodium Hydroxide, 0.1 M, 1 L', price: 18.95, quantity: 1, uom: 'l' },
      { title: 'Spherification Kit', price: 35.95, quantity: 1, uom: 'ea' },
      { title: 'Water Gel Powder, 4 oz.', price: 6.95, quantity: 113.4, uom: 'g' },
    ]);
  });

  it.each([
    ['products outside the Chemistry category', { category: 'Gifts' }],
    ['out-of-stock products', { ss_in_stock: '0' }],
    ['products with no price', { price: '0' }],
  ])('leaves out %s', async (_case, change) => {
    const [first, ...rest] = searchResponse.results;
    const products = await search({ results: [{ ...first, ...change }, ...rest] });
    expect(products.map((product) => product.sku)).not.toContain(first.sku);
    expect(products).toHaveLength(rest.length);
  });

  it('returns nothing for a response that is not a product list', async () => {
    expect(await search({ error: 'nope' })).toEqual([]);
  });
});

describe('SupplierHomeScienceTools refreshProducts', () => {
  /** The search-service answer for each SKU; a missing one fails the request. */
  const ANSWERS: Record<string, unknown> = {
    'CH-NACL': bySku,
    'CH-GONE': bySkuNone,
    'CH-SOLD': { results: [{ ...bySku.results[0], sku: 'CH-SOLD', ss_in_stock: '0' }] },
    'CH-BLANK': { error: 'nope' },
  };

  const ref = (cacheKey: string): ProductRef => ({
    cacheKey,
    id: '14843',
    title: 'Sodium Chloride, 30 g',
    url: 'https://www.homesciencetools.com/product/sodium-chloride/',
    variants: [],
  });

  /** Refreshes the given SKUs against {@link ANSWERS}. */
  const refresh = async (skus: string[]) => {
    const { supplier } = makeSupplier();
    const httpGet = vi.spyOn(supplier as never, 'httpGet').mockImplementation((async (
      request: Call,
    ) => {
      const answer = ANSWERS[String(request.params?.['bgfilter.sku'])];
      if (!answer) throw new HttpError(500, 'Server Error');
      return Response.json(answer);
    }) as never) as unknown as { mock: { calls: [Call][] } };
    return { results: await supplier.refreshProducts(skus.map(ref)), calls: httpGet.mock.calls };
  };

  it('refetches a product by its SKU', async () => {
    const { results, calls } = await refresh(['CH-NACL']);
    expect(calls[0][0]).toEqual({
      path: '/api/search/search.json',
      host: 'atjhlx.a.athoscommerce.net',
      params: { siteId: 'atjhlx', 'bgfilter.sku': 'CH-NACL' },
      rethrowErrors: true,
    });
    expect(results).toMatchObject([
      {
        status: PRODUCT_REFRESH_STATUS.OK,
        product: { title: 'Sodium Chloride, 30 g', price: 4.5, quantity: 30, uom: 'g' },
      },
    ]);
  });

  it.each([
    ['a product the store no longer lists', 'CH-GONE', PRODUCT_REFRESH_STATUS.UNAVAILABLE],
    ['an out-of-stock product', 'CH-SOLD', PRODUCT_REFRESH_STATUS.UNAVAILABLE],
    ['a response that is not a product list', 'CH-BLANK', PRODUCT_REFRESH_STATUS.FAILED],
    ['a failed request', 'CH-ERROR', PRODUCT_REFRESH_STATUS.FAILED],
  ])('reports %s', async (_case, sku, status) => {
    const { results } = await refresh([sku]);
    expect(results.map((result) => result.status)).toEqual([status]);
  });
});
