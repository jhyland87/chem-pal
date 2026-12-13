// ProductBuilder must be imported before SupplierBase (module-init cycle).
import { ProductBuilder } from '@/utils/ProductBuilder';
import {
  resetChromeStorageMock,
  setupChromeStorageMock,
} from '@/__fixtures__/helpers/chrome/storageMock';
import { PRODUCT_REFRESH_STATUS } from '@/constants/common';
import { HttpError } from '@/helpers/exceptions';
import type { ProductRef } from '@/helpers/productRef';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SupplierChemiekontor } from '../SupplierChemiekontor';

// Refreshed products are built, which converts EUR to USD; keep that off the network.
vi.mock('@/helpers/currency', async () => {
  const actual = await vi.importActual<typeof import('@/helpers/currency')>('@/helpers/currency');
  return { ...actual, toUSD: vi.fn(() => Promise.resolve(600)) };
});

const fixture = (name: string) =>
  readFileSync(resolve(__dirname, `../__fixtures__/chemiekontor/${name}`), 'utf8');

const SEARCH = fixture('search-ethanol.html');
const PRODUCT = fixture('product-ethanol-200l.html');
const NO_RESULTS = '<html><body><div class="alert">No products found.</div></body></html>';
const PRODUCT_ID = '019cd854b19473649170f2671ba55d62';

/** A request to the stubbed store. */
type Call = { path: string; params?: Record<string, unknown>; rethrowErrors?: boolean };

/** The supplier's protected surface, exposed for the tests. */
type Internals = {
  queryProducts: (query: string, limit?: number) => Promise<ProductBuilder<Product>[] | void>;
  getProductData: (builder: ProductBuilder<Product>) => Promise<ProductBuilder<Product> | void>;
  refreshProducts: SupplierChemiekontor['refreshProducts'];
};

beforeAll(() => {
  setupChromeStorageMock();
});

beforeEach(() => {
  resetChromeStorageMock();
});

afterEach(() => vi.restoreAllMocks());

/**
 * A supplier whose search page is `searchHtml` and whose product pages are `productHtml`, with
 * the fuzzy filter and detail cache bypassed.
 */
const makeSupplier = (searchHtml: string = SEARCH, productHtml: string = PRODUCT) => {
  const supplier = new SupplierChemiekontor('ethanol', 10, new AbortController());
  vi.spyOn(supplier as never, 'fuzzyFilterAst').mockImplementation((items: unknown) => items);
  vi.spyOn(supplier as never, 'getProductDataWithCache').mockImplementation(((
    builder: ProductBuilder<Product>,
    fetcher: (builder: ProductBuilder<Product>) => unknown,
  ) => fetcher(builder)) as never);
  const httpGetHtml = vi
    .spyOn(supplier as never, 'httpGetHtml')
    .mockImplementation((async (request: Call) =>
      request.path === '/en/search' ? searchHtml : productHtml) as never) as unknown as {
    mock: { calls: [Call][] };
  };
  return { supplier: supplier as unknown as Internals, httpGetHtml };
};

describe('SupplierChemiekontor search', () => {
  it('searches the English storefront', async () => {
    const { supplier, httpGetHtml } = makeSupplier();
    await supplier.queryProducts('ethanol', 10);
    expect(httpGetHtml.mock.calls.map(([call]) => call)).toEqual([
      { path: '/en/search', params: { search: 'ethanol' } },
    ]);
  });

  it('reads title, link, id and container size from each card', async () => {
    const { supplier } = makeSupplier();
    const builders = (await supplier.queryProducts('ethanol', 10)) ?? [];
    expect(builders.map((builder) => builder.dump())).toMatchObject([
      {
        title: 'Ethanol 96.6 % - high purity (fully denatured) (200 litres)',
        supplier: 'Chemiekontor',
        url: 'https://www.chemiekontor.de/en/solvents/ethanol-96.6-high-purity-fully-denatured/ethanol-96.6-high-purity-fully-denatured-200-litres',
        id: PRODUCT_ID,
        cacheKey: PRODUCT_ID,
        currencyCode: 'EUR',
        quantity: 200,
        uom: 'l',
      },
      { title: expect.stringContaining('(20x1 litre)'), quantity: 20, uom: 'l' },
      { title: expect.stringContaining('(1000 litres)'), quantity: 1000, uom: 'l' },
    ]);
  });

  it('reads a title when the base class calls titleSelector without its this', () => {
    const { supplier } = makeSupplier();
    const { titleSelector } = supplier as unknown as { titleSelector: (card: Element) => string };
    const card = new DOMParser()
      .parseFromString(SEARCH, 'text/html')
      .querySelector('div.product-box');
    expect(titleSelector(card as Element)).toBe(
      'Ethanol 96.6 % - high purity (fully denatured) (200 litres)',
    );
  });

  it('returns nothing when the store finds no products', async () => {
    const { supplier } = makeSupplier(NO_RESULTS);
    expect(await supplier.queryProducts('ethanol', 10)).toEqual([]);
  });

  it('replaces the net listing price with the price including VAT', async () => {
    const { supplier, httpGetHtml } = makeSupplier();
    const [builder] = (await supplier.queryProducts('ethanol', 10)) ?? [];
    expect(builder.get('price')).toBe(462.95);

    const detailed = await supplier.getProductData(builder);
    expect(httpGetHtml.mock.calls[1][0]).toEqual({ path: `/en/detail/${PRODUCT_ID}` });
    expect(detailed?.dump()).toMatchObject({
      price: 550.91,
      currencyCode: 'EUR',
      sku: '0400-200.0',
      availability: 'in_stock',
    });
  });

  it.each([
    ['fails to load', ''],
    ['states no price', '<html><body><div itemprop="offers"></div></body></html>'],
  ])('drops a product whose page %s', async (_case, productHtml) => {
    const { supplier } = makeSupplier(SEARCH, productHtml);
    const [builder] = (await supplier.queryProducts('ethanol', 10)) ?? [];
    expect(await supplier.getProductData(builder)).toBeUndefined();
  });
});

describe('SupplierChemiekontor refreshProducts', () => {
  const NOT_ORDERABLE = PRODUCT.replace(/<button class="btn btn-primary btn-buy"/, '<button');
  /** The product page each id serves; a missing one is the store's 404. */
  const PAGES: Record<string, string> = {
    [PRODUCT_ID]: PRODUCT,
    locked: NOT_ORDERABLE,
    blank: NO_RESULTS,
  };

  const ref = (cacheKey: string): ProductRef => ({
    cacheKey,
    id: cacheKey,
    title: 'Ethanol 96.6 % - high purity (fully denatured) (200 litres)',
    url: 'https://www.chemiekontor.de/en/solvents/ethanol-96.6-high-purity-fully-denatured/ethanol-96.6-high-purity-fully-denatured-200-litres',
    variants: [],
  });

  /** Refreshes the given product ids against {@link PAGES}. */
  const refresh = async (ids: string[]) => {
    const { supplier } = makeSupplier();
    const httpGet = vi.spyOn(supplier as never, 'httpGet').mockImplementation((async (
      request: Call,
    ) => {
      const page = PAGES[request.path.replace('/en/detail/', '')];
      if (!page) throw new HttpError(404, 'Not Found');
      return new Response(page, { headers: { 'content-type': 'text/html' } });
    }) as never) as unknown as { mock: { calls: [Call][] } };
    return { results: await supplier.refreshProducts(ids.map(ref)), calls: httpGet.mock.calls };
  };

  it('refetches a product page by product id', async () => {
    const { results, calls } = await refresh([PRODUCT_ID]);
    expect(calls[0][0]).toEqual({ path: `/en/detail/${PRODUCT_ID}`, rethrowErrors: true });
    expect(results).toMatchObject([
      {
        status: PRODUCT_REFRESH_STATUS.OK,
        product: {
          title: 'Ethanol 96.6 % - high purity (fully denatured) (200 litres)',
          price: 550.91,
          currencyCode: 'EUR',
          quantity: 200,
          uom: 'l',
        },
      },
    ]);
  });

  it.each([
    ['a product that can no longer be ordered', 'locked', PRODUCT_REFRESH_STATUS.UNAVAILABLE],
    ['a product the store no longer has', 'missing', PRODUCT_REFRESH_STATUS.UNAVAILABLE],
    ['a page with no price', 'blank', PRODUCT_REFRESH_STATUS.FAILED],
  ])('reports %s', async (_case, id, status) => {
    const { results } = await refresh([id]);
    expect(results.map((result) => result.status)).toEqual([status]);
  });
});
