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
import { SupplierDudaDiesel } from '../SupplierDudaDiesel';

const fixture = (name: string) =>
  readFileSync(resolve(__dirname, `../__fixtures__/dudadiesel/${name}`), 'utf8');

const SEARCH = fixture('search-sodium.html');
const NO_RESULTS = fixture('search-none.html');
const ITEM = fixture('item-1sn.html');

/** A request to the stubbed store. */
type Call = { path: string; params?: Record<string, unknown>; rethrowErrors?: boolean };

/** The supplier's protected surface, exposed for the tests. */
type Internals = {
  queryProducts: (query: string, limit?: number) => Promise<ProductBuilder<Product>[] | void>;
  getProductData: (builder: ProductBuilder<Product>) => Promise<ProductBuilder<Product> | void>;
  refreshProducts: SupplierDudaDiesel['refreshProducts'];
};

beforeAll(() => {
  setupChromeStorageMock();
});

beforeEach(() => {
  resetChromeStorageMock();
});

afterEach(() => vi.restoreAllMocks());

/** A supplier whose search returns `html`, with the fuzzy filter and detail cache bypassed. */
const makeSupplier = (html: string = SEARCH, query: string = 'sodium') => {
  const supplier = new SupplierDudaDiesel(query, 10, new AbortController());
  vi.spyOn(supplier as never, 'fuzzyFilterAst').mockImplementation((items: unknown) => items);
  vi.spyOn(supplier as never, 'getProductDataWithCache').mockImplementation(((
    builder: ProductBuilder<Product>,
    fetcher: (builder: ProductBuilder<Product>) => unknown,
  ) => fetcher(builder)) as never);
  const httpGetHtml = vi
    .spyOn(supplier as never, 'httpGetHtml')
    .mockResolvedValue(html as never) as unknown as { mock: { calls: [Call][] } };
  return { supplier: supplier as unknown as Internals, httpGetHtml };
};

/** Searches the fixture and returns the products as plain objects. */
const search = async (html: string = SEARCH) => {
  const builders = (await makeSupplier(html).supplier.queryProducts('sodium', 10)) ?? [];
  return builders.map((builder) => builder.dump());
};

describe('SupplierDudaDiesel search', () => {
  it('limits every search to chemicals', async () => {
    const { supplier, httpGetHtml } = makeSupplier(SEARCH, 'sodium nitrate');
    await supplier.queryProducts('sodium nitrate', 10);
    expect(httpGetHtml.mock.calls).toHaveLength(1);
    expect(httpGetHtml.mock.calls[0][0]).toEqual({
      path: '/search.php',
      params: { query: '+chemicals sodium nitrate' },
    });
  });

  it('lists only items that can be ordered singly and are in stock', async () => {
    // Left out: snbags (freight quote, from 5), Csoda (out of stock).
    expect((await search()).map((product) => product.id)).toEqual([
      '1sn',
      '5sn',
      'meta08',
      'SodiumAscorbateBags',
      'sbc5f',
    ]);
  });

  it.for([
    { id: '1sn', title: 'Sodium Nitrate, 1 lb Bag', price: 5.25, quantity: 453.59, uom: 'g' },
    // The price for one, not the 2+ discount.
    { id: '5sn', title: 'Sodium Nitrate, 5 lb Bag', price: 12.72, quantity: 2.27, uom: 'kg' },
    { id: 'meta08', title: 'Sodium Metabisulfite, 8oz', price: 3.09, quantity: 226.8, uom: 'g' },
    {
      id: 'SodiumAscorbateBags',
      title: 'Sodium Ascorbate, 25KG / 55 lb Bag',
      price: 177.28,
      quantity: 25,
      uom: 'kg',
    },
    {
      id: 'sbc5f',
      title: 'Sodium Bicarbonate, 5 lb - FREE SHIPPING',
      price: 20,
      quantity: 2.27,
      uom: 'kg',
    },
  ])('reads price and pack size of $title', async (expected) => {
    const product = (await search()).find((candidate) => candidate.id === expected.id);
    expect(product).toMatchObject({
      ...expected,
      supplier: 'Duda Diesel',
      cacheKey: expected.id,
      sku: expected.id,
      url: `https://www.dudadiesel.com/choose_item.php?id=${expected.id}`,
      currencyCode: 'USD',
      currencySymbol: '$',
      availability: 'in_stock',
    });
  });

  it.each([
    ['1sn', 'Tech Grade', '99%'],
    ['meta08', 'Food Grade', '98.6+%'],
    ['sbc5f', 'USP / Food Grade', '99+%'],
  ])('reads grade and purity of %s from its spec bullets', async (id, grade, purity) => {
    const product = (await search()).find((candidate) => candidate.id === id);
    expect(product?.grade).toBe(grade);
    expect(product?.purity).toBe(purity);
  });

  it("takes the thumbnail from the item's image", async () => {
    const [product] = await search();
    expect(product.images).toEqual([
      { type: 'thumbnail', href: 'https://www.dudadiesel.com/img/items/1sn_4194_S.jpg' },
    ]);
  });

  it('keeps the spec bullets as the description', async () => {
    const [product] = await search();
    expect(product.description).toBe('In a Bag, Tech Grade, White Pellets, 99% Minimum');
  });

  it('respects the result limit', async () => {
    expect(await makeSupplier().supplier.queryProducts('sodium', 2)).toHaveLength(2);
  });

  it('returns nothing when the store finds no match', async () => {
    expect(await search(NO_RESULTS)).toEqual([]);
  });

  it('needs no product page during a search', async () => {
    const { supplier, httpGetHtml } = makeSupplier();
    const [builder] = (await supplier.queryProducts('sodium', 10)) ?? [];
    expect(await supplier.getProductData(builder)).toBe(builder);
    expect(httpGetHtml.mock.calls).toHaveLength(1);
  });
});

describe('SupplierDudaDiesel refreshProducts', () => {
  const OUT_OF_STOCK = ITEM.replace(
    '<td class="instock">In stock</td>',
    '<td class="nostock">Out of stock.</td>',
  );
  /** The item page each part number serves; a missing one throws the store's 404. */
  const PAGES: Record<string, string> = { '1sn': ITEM, gone: OUT_OF_STOCK, blank: NO_RESULTS };

  const ref = (cacheKey: string): ProductRef => ({
    cacheKey,
    id: cacheKey,
    title: 'Sodium Nitrate, 1 lb Bag',
    url: `https://www.dudadiesel.com/choose_item.php?id=${cacheKey}`,
    variants: [],
  });

  /** Refreshes the given part numbers against {@link PAGES}. */
  const refresh = async (ids: string[]) => {
    const { supplier } = makeSupplier();
    const httpGet = vi.spyOn(supplier as never, 'httpGet').mockImplementation((async (
      request: Call,
    ) => {
      const page = PAGES[String(request.params?.id)];
      if (!page) throw new HttpError(404, 'Not Found');
      return new Response(page, { headers: { 'content-type': 'text/html' } });
    }) as never) as unknown as { mock: { calls: [Call][] } };
    return { results: await supplier.refreshProducts(ids.map(ref)), calls: httpGet.mock.calls };
  };

  it('refetches an item page by part number', async () => {
    const { results, calls } = await refresh(['1sn']);
    expect(calls[0][0]).toEqual({
      path: '/choose_item.php',
      params: { id: '1sn' },
      rethrowErrors: true,
    });
    expect(results).toMatchObject([
      {
        status: PRODUCT_REFRESH_STATUS.OK,
        product: { title: 'Sodium Nitrate, 1 lb Bag', price: 5.25, quantity: 453.59, uom: 'g' },
      },
    ]);
  });

  it.each([
    ['an out-of-stock item', 'gone', PRODUCT_REFRESH_STATUS.UNAVAILABLE],
    ['an item the store no longer has', 'missing', PRODUCT_REFRESH_STATUS.UNAVAILABLE],
    ['a response with no item', 'blank', PRODUCT_REFRESH_STATUS.FAILED],
  ])('reports %s', async (_case, id, status) => {
    const { results } = await refresh([id]);
    expect(results.map((result) => result.status)).toEqual([status]);
  });
});
