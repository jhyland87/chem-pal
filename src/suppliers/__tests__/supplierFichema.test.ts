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
import refresh721 from '../__fixtures__/fichema/refresh-721.json';
import searchNone from '../__fixtures__/fichema/search-none.json';
import searchResponse from '../__fixtures__/fichema/search.json';
import { SupplierFichema } from '../SupplierFichema';

// Refreshed products are built, which converts CZK to USD; keep that off the network.
vi.mock('@/helpers/currency', async () => {
  const actual = await vi.importActual<typeof import('@/helpers/currency')>('@/helpers/currency');
  return { ...actual, toUSD: vi.fn(() => Promise.resolve(2.5)) };
});

/** A request to the stubbed store. */
type Call = {
  path: string;
  params?: Record<string, unknown>;
  headers?: Record<string, string>;
  rethrowErrors?: boolean;
};

/** The supplier's protected surface, exposed for the tests. */
type Internals = {
  queryProducts: (query: string, limit?: number) => Promise<ProductBuilder<Product>[] | void>;
  refreshProducts: SupplierFichema['refreshProducts'];
};

beforeAll(() => {
  setupChromeStorageMock();
});

beforeEach(() => {
  resetChromeStorageMock();
});

afterEach(() => vi.restoreAllMocks());

/** A supplier whose search pages are served from `pages` in order, the fuzzy filter bypassed. */
const makeSupplier = (...pages: unknown[]) => {
  const supplier = new SupplierFichema('kyselina', 10, new AbortController());
  vi.spyOn(supplier as never, 'fuzzyFilterAst').mockImplementation((items: unknown) => items);
  const httpGetJson = vi.spyOn(supplier as never, 'httpGetJson') as unknown as {
    mock: { calls: [Call][] };
    mockResolvedValueOnce: (value: never) => unknown;
  };
  for (const page of pages) httpGetJson.mockResolvedValueOnce(page as never);
  return { supplier: supplier as unknown as Internals, httpGetJson };
};

/** The fixture page, claiming `total` matches in all. */
const pageOf = (total: number) => ({
  ...searchResponse,
  pagination: { ...searchResponse.pagination, total_items: String(total) },
});

describe('SupplierFichema search', () => {
  it('reads title, CZK price, pack size and link from each result', async () => {
    const { supplier } = makeSupplier(pageOf(4));
    const builders = (await supplier.queryProducts('kyselina', 10)) ?? [];
    expect(builders.map((builder) => builder.dump())).toMatchObject([
      {
        title: 'Kyselina vinná 0,1 kg (hroznová, E334)',
        supplier: 'Fichema',
        url: 'https://fichema.cz/kyselina-vinna/721-kyselina-vinna-01-kg-hroznova-e334-8592861156047.html',
        price: 59,
        currencyCode: 'CZK',
        quantity: 100,
        uom: 'g',
        id: '721',
        sku: '04156',
        cacheKey: '721',
      },
      { title: 'Kyselina vinná 4,5 kg (hroznová, E334)', price: 1050, quantity: 4.5, uom: 'kg' },
      { title: 'Kyselina chlorovodíková 3,5-4%, 500 ml', price: 40, quantity: 500, uom: 'ml' },
    ]);
  });

  it('leaves out products the store only hands over in person', async () => {
    expect(searchResponse.products.map((product) => product.name)).toContain(
      'Kyselina chlorovodíková 33%, 10 l - nezasíláme',
    );
    const { supplier } = makeSupplier(pageOf(4));
    const builders = (await supplier.queryProducts('kyselina', 10)) ?? [];
    expect(builders.map((builder) => builder.get('id'))).toEqual(['721', '724', '1422']);
  });

  it('asks for JSON search pages until the store has no more', async () => {
    const { supplier, httpGetJson } = makeSupplier(pageOf(8), pageOf(8));
    await supplier.queryProducts('kyselina', 10);
    expect(httpGetJson.mock.calls.map(([call]) => call)).toEqual([
      { path: '/vyhledavani', params: { controller: 'search', s: 'kyselina', page: 1 } },
      { path: '/vyhledavani', params: { controller: 'search', s: 'kyselina', page: 2 } },
    ]);
  });

  it('stops paging once enough results match', async () => {
    const { supplier, httpGetJson } = makeSupplier(pageOf(76));
    const builders = (await supplier.queryProducts('kyselina', 2)) ?? [];
    expect(httpGetJson.mock.calls).toHaveLength(1);
    expect(builders).toHaveLength(2);
  });

  it('returns nothing when the store finds no products', async () => {
    const { supplier } = makeSupplier(searchNone);
    expect(await supplier.queryProducts('kyselina', 10)).toEqual([]);
  });

  it('returns nothing for a response that is not a product list', async () => {
    const { supplier } = makeSupplier({ error: 'nope' });
    expect(await supplier.queryProducts('kyselina', 10)).toBeUndefined();
  });
});

describe('SupplierFichema refreshProducts', () => {
  /** The refresh answer for each product id; a missing one is the store's 404. */
  const ANSWERS: Record<string, unknown> = {
    '721': refresh721,
    blank: { product_prices: '<div class="product-prices"></div>' },
    pickup: {
      ...refresh721,
      product_url:
        'https://fichema.cz/kyseliny/2037-kyselina-chlorovodikova-33-10-l-nezasilame-8592861709045.html',
    },
  };

  const ref = (cacheKey: string): ProductRef => ({
    cacheKey,
    id: cacheKey,
    title: 'Kyselina vinná 0,1 kg (hroznová, E334)',
    url: 'https://fichema.cz/kyselina-vinna/721-kyselina-vinna-01-kg-hroznova-e334-8592861156047.html',
    variants: [],
  });

  /** Refreshes the given product ids against {@link ANSWERS}. */
  const refresh = async (ids: string[]) => {
    const { supplier } = makeSupplier();
    const httpGet = vi.spyOn(supplier as never, 'httpGet').mockImplementation((async (
      request: Call,
    ) => {
      const answer = ANSWERS[String(request.params?.id_product)];
      if (!answer) throw new HttpError(404, 'Not Found');
      return Response.json(answer);
    }) as never) as unknown as { mock: { calls: [Call][] } };
    return { results: await supplier.refreshProducts(ids.map(ref)), calls: httpGet.mock.calls };
  };

  it('refetches a product price by its id', async () => {
    const { results, calls } = await refresh(['721']);
    expect(calls[0][0]).toEqual({
      path: '/index.php',
      params: { controller: 'product', id_product: '721', action: 'refresh', ajax: 1, qty: 1 },
      headers: { accept: 'application/json' },
      rethrowErrors: true,
    });
    expect(results).toMatchObject([
      {
        status: PRODUCT_REFRESH_STATUS.OK,
        product: {
          title: 'Kyselina vinná 0,1 kg (hroznová, E334)',
          price: 59,
          currencyCode: 'CZK',
          quantity: 100,
          uom: 'g',
        },
      },
    ]);
  });

  it.each([
    ['a product the store no longer has', 'missing', PRODUCT_REFRESH_STATUS.UNAVAILABLE],
    [
      'a product the store now only hands over in person',
      'pickup',
      PRODUCT_REFRESH_STATUS.UNAVAILABLE,
    ],
    ['a response with no price', 'blank', PRODUCT_REFRESH_STATUS.FAILED],
  ])('reports %s', async (_case, id, status) => {
    const { results } = await refresh([id]);
    expect(results.map((result) => result.status)).toEqual([status]);
  });
});
