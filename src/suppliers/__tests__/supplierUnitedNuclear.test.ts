// ProductBuilder must be imported before SupplierBase (module-init cycle).
import { ProductBuilder } from '@/utils/ProductBuilder';
import {
  resetChromeStorageMock,
  setupChromeStorageMock,
} from '@/__fixtures__/helpers/chrome/storageMock';
import { PRODUCT_REFRESH_STATUS } from '@/constants/common';
import { SupplierHttpError } from '@/helpers/supplierErrors';
import type { ProductRef } from '@/helpers/productRef';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest';
import { SupplierUnitedNuclear } from '../SupplierUnitedNuclear';

const fixture = (name: string) =>
  readFileSync(resolve(__dirname, `../__fixtures__/unitednuclear/${name}`), 'utf8');

const SEARCH = fixture('search-sodium.html');
const NO_RESULTS = fixture('search-none.html');
const ACETATE = fixture('product-sodium-acetate.html');
const PROPANOL = fixture('product-2-propanol.html');
const SODIUM_METAL = fixture('product-sodium-metal.html');
const COAL = fixture('product-coal.html');

/** The supplier's protected surface, exposed for the tests. */
type Internals = {
  queryProducts: (query: string, limit?: number) => Promise<ProductBuilder<Product>[] | void>;
  getProductData: (builder: ProductBuilder<Product>) => Promise<ProductBuilder<Product> | void>;
  applyProductPage: (
    builder: ProductBuilder<Product>,
    html: string,
  ) => ProductBuilder<Product> | undefined;
  optionPackSize: (size: string, optionName: string) => QuantityObject | undefined;
  unlistedPackSize: (title: string, description: string) => QuantityObject;
  refreshProducts: SupplierUnitedNuclear['refreshProducts'];
};

beforeAll(() => {
  setupChromeStorageMock();
});

beforeEach(() => {
  resetChromeStorageMock();
});

afterEach(() => vi.restoreAllMocks());

/** A supplier whose search returns `html`, with the fuzzy filter and detail cache bypassed. */
const makeSupplier = (html: string = SEARCH) => {
  const supplier = new SupplierUnitedNuclear('sodium', 10, new AbortController());
  vi.spyOn(supplier as any, 'fuzzyFilterAst').mockImplementation((items: unknown) => items);
  vi.spyOn(supplier as any, 'getProductDataWithCache').mockImplementation(((
    builder: ProductBuilder<Product>,
    fetcher: (builder: ProductBuilder<Product>) => unknown,
  ) => fetcher(builder)) as never);
  // A fresh Response per call: a body can only be read once.
  const backgroundFetch = vi
    .spyOn(supplier as any, 'backgroundFetch')
    .mockImplementation((async () => new Response(html)) as never) as unknown as MockInstance<
    (url: string, init?: unknown) => Promise<Response>
  >;
  return { supplier: supplier as unknown as Internals, backgroundFetch };
};

/** A bare builder, as a search result would seed it. */
const seed = (title: string, path: string) =>
  new ProductBuilder<Product>('https://unitednuclear.com').setBasicInfo(
    title,
    `https://unitednuclear.com/${path}`,
    'United Nuclear',
  );

/** Applies a product page to a fresh builder. */
const apply = (html: string) => {
  const builder = makeSupplier().supplier.applyProductPage(seed('Product', 'product.html'), html);
  if (!builder) throw new Error('page was not read as a product');
  return builder;
};

describe('SupplierUnitedNuclear search', () => {
  it('only ever searches product titles in the Chemicals & Metals category', async () => {
    const { supplier, backgroundFetch } = makeSupplier();
    await supplier.queryProducts('sodium', 10);
    // One plain request through the service worker, with no headers or cookies of its own.
    expect(backgroundFetch.mock.calls).toEqual([
      [
        'https://unitednuclear.com/index.php?main_page=search_result&keyword=sodium' +
          '&search_in_description=0&categories_id=69&inc_subcat=1',
        undefined,
      ],
    ]);
  });

  it('fails the search when the store answers with an error status', async () => {
    const { supplier, backgroundFetch } = makeSupplier();
    backgroundFetch.mockResolvedValue(new Response('', { status: 403, statusText: 'Forbidden' }));
    await expect(supplier.queryProducts('sodium', 10)).rejects.toThrow(SupplierHttpError);
  });

  it.for([
    {
      title: 'Sodium Acetate',
      id: '191',
      price: 5.5,
      path: 'chemicals-metals-c-69/sodium-acetate-p-191.html',
      image: 'sodium_acetate_1000jpg',
    },
    {
      title: 'Sodium Chloride',
      id: '811',
      price: 4.75,
      path: 'chemicals-metals-c-69/sodium-chloride-p-811.html',
      image: 'sodium_chloride_1000jpg',
    },
    // Linked into the category from elsewhere, so its URL names another category.
    {
      title: 'Sodium Hydroxide',
      id: '196',
      price: 5.5,
      path: 'restricted-to-ups-only-c-105_87/sodium-hydroxide-p-196.html',
      image: 'sodium_hydroxide_1000jpg',
    },
    {
      title: 'Sodium Metal',
      id: '1345',
      price: 39,
      path: 'restricted-to-ups-only-c-105_87/sodium-metal-p-1345.html',
      image: 'sodium_metal_ingot_blue_glove_foil_pack_black_1000jpg',
    },
  ])('lists $title with its id, URL, thumbnail and lowest price', async (expected) => {
    const builders = (await makeSupplier().supplier.queryProducts('sodium', 10)) ?? [];
    expect(builders).toHaveLength(4);
    const builder = builders.find((candidate) => candidate.get('title') === expected.title);
    expect(builder?.dump()).toMatchObject({
      supplier: 'United Nuclear',
      id: expected.id,
      cacheKey: expected.id,
      url: `https://unitednuclear.com/${expected.path}`,
      price: expected.price,
      currencyCode: 'USD',
      currencySymbol: '$',
      images: [
        {
          type: 'thumbnail',
          href: `https://unitednuclear.com/bmz_cache/c/chemicals-and-metals-${expected.image}.image.280x280.jpg`,
        },
      ],
    });
  });

  it('respects the result limit', async () => {
    expect(await makeSupplier().supplier.queryProducts('sodium', 2)).toHaveLength(2);
  });

  it('returns nothing when the store finds no match', async () => {
    expect(await makeSupplier(NO_RESULTS).supplier.queryProducts('zzzz', 10)).toEqual([]);
  });

  it('reads the product page a single-hit search is redirected to', async () => {
    const builders = (await makeSupplier(PROPANOL).supplier.queryProducts('propanol', 10)) ?? [];
    expect(builders.map((builder) => builder.dump())).toMatchObject([
      {
        title: '2-Propanol-99%',
        id: '181',
        url: 'https://unitednuclear.com/restricted-to-ups-only-c-105_87/2propanol99-p-181.html',
        price: 7,
      },
    ]);
  });

  it('leaves out a sold-out product page', async () => {
    expect(await makeSupplier(COAL).supplier.queryProducts('coal', 10)).toEqual([]);
  });

  it('leaves out a sold-out listing row', async () => {
    const soldOut = SEARCH.replace(
      '<span class="tt-label-location"></span>',
      '<span class="tt-label-location"><span class="tt-label-our-stock">Sold Out</span></span>',
    );
    const builders = (await makeSupplier(soldOut).supplier.queryProducts('sodium', 10)) ?? [];
    expect(builders.map((builder) => builder.get('title'))).toEqual([
      'Sodium Chloride',
      'Sodium Hydroxide',
      'Sodium Metal',
    ]);
  });
});

describe('SupplierUnitedNuclear product page', () => {
  it('lists each pack size as a variant and prices the product at the first', () => {
    expect(apply(ACETATE).dump()).toMatchObject({
      price: 5.5,
      currencyCode: 'USD',
      quantity: 56.7,
      uom: 'g',
      availability: 'in_stock',
      variants: [
        { id: '5', title: '2 ounces', price: 5.5, quantity: 56.7, uom: 'g' },
        { id: '6', title: '4 ounces', price: 10, quantity: 113.4, uom: 'g' },
        { id: '7', title: '8 ounces', price: 18, quantity: 226.8, uom: 'g' },
      ],
    });
  });

  it('takes the main image from the product page', () => {
    expect(apply(ACETATE).get('images')).toEqual([
      {
        type: 'image',
        href: 'https://unitednuclear.com/bmz_cache/c/chemicals-and-metals-sodium_acetate_1000jpg.image.450x450.jpg',
        altText: 'Sodium Acetate',
      },
    ]);
  });

  it('leaves a product without a main image imageless', () => {
    expect(apply(PROPANOL).get('images')).toBeUndefined();
  });

  it('takes the unit from the option name and reads "+$" options as full prices', () => {
    expect(apply(PROPANOL).dump()).toMatchObject({
      price: 7,
      quantity: 236.59,
      uom: 'ml',
      variants: [
        { id: '17', title: '8 Fluid Ounces', price: 7, quantity: 236.59, uom: 'ml' },
        { id: '18', title: '16 Fluid Ounces', price: 12, quantity: 473.18, uom: 'ml' },
      ],
    });
  });

  it('reads the size of a one-size product from the price line in its description', () => {
    const product = apply(SODIUM_METAL).dump();
    expect(product).toMatchObject({ price: 39, quantity: 28.35, uom: 'g' });
    expect(product.variants ?? []).toEqual([]);
  });

  it('adds what an option costs over the cheapest one to the shown price', () => {
    const page = ACETATE.replace('2 ounces ( $5.50 )', '2 ounces')
      .replace('4 ounces ( $10.00 )', '4 ounces ( +$4.50 )')
      .replace('8 ounces ( $18.00 )', '8 ounces ( +$12.50 )');
    expect(apply(page).get('variants')).toMatchObject([
      { title: '2 ounces', price: 5.5 },
      { title: '4 ounces', price: 10 },
      { title: '8 ounces', price: 18 },
    ]);
  });

  it('does not read an option that is not a pack size as a quantity', () => {
    const page = ACETATE.replace('>Weight<', '>Gauge<')
      .replace('2 ounces ( $5.50 )', '28 ( $5.50 )')
      .replace('4 ounces ( $10.00 )', '30 ( $10.00 )')
      .replace('8 ounces ( $18.00 )', '32 ( $18.00 )');
    expect(apply(page).dump()).toMatchObject({
      price: 5.5,
      quantity: 1,
      uom: 'ea',
      variants: [
        { title: '28 Gauge', price: 5.5, quantity: 1, uom: 'ea' },
        { title: '30 Gauge', price: 10 },
        { title: '32 Gauge', price: 18 },
      ],
    });
  });

  it('marks a sold-out product', () => {
    expect(apply(COAL).dump()).toMatchObject({
      availability: 'sold_out',
      price: 5.5,
      quantity: 453.59,
      uom: 'g',
    });
  });

  it('rejects a page that is not a product page', () => {
    const { supplier } = makeSupplier();
    expect(supplier.applyProductPage(seed('Product', 'product.html'), NO_RESULTS)).toBeUndefined();
  });

  it('fetches the product URL and applies the page', async () => {
    const { supplier, backgroundFetch } = makeSupplier(ACETATE);
    const url = 'chemicals-metals-c-69/sodium-acetate-p-191.html';
    const builder = await supplier.getProductData(seed('Sodium Acetate', url));
    expect(backgroundFetch.mock.calls).toEqual([[`https://unitednuclear.com/${url}`, undefined]]);
    expect(builder?.get('variants')).toHaveLength(3);
  });

  it.each([
    ['2 ounces', 'Weight', { quantity: 56.7, uom: 'g' }],
    ['16 ounce', 'Weight', { quantity: 453.59, uom: 'g' }],
    ['10 pounds', 'Weight', { quantity: 4.54, uom: 'kg' }],
    ['1 gram', 'Weight', { quantity: 1, uom: 'g' }],
    ['8', 'Fluid Ounces', { quantity: 236.59, uom: 'ml' }],
    ['28', 'Gauge', undefined],
  ])('reads option %j under %j', (size, optionName, expected) => {
    expect(makeSupplier().supplier.optionPackSize(size, optionName)).toEqual(expected);
  });

  it.each([
    ['DMSO 16oz', 'Pure DMSO.', { quantity: 453.59, uom: 'g' }],
    ['Hydrochloric Acid 500ml', '', { quantity: 500, uom: 'ml' }],
    ['Coal', 'Over 95% pure Carbon. Coal chunks, 1 pound: $5.50', { quantity: 453.59, uom: 'g' }],
    ['Carbon Rod', 'A rod of pure carbon, 6 inches long.', { quantity: 1, uom: 'ea' }],
  ])('sizes one-size product %j', (title, description, expected) => {
    expect(makeSupplier().supplier.unlistedPackSize(title, description)).toEqual(expected);
  });
});

describe('SupplierUnitedNuclear refreshProducts', () => {
  /** The product page each id serves; a missing id throws the store's 404. */
  const PAGES: Record<string, string> = { '191': ACETATE, '119': COAL, '7': NO_RESULTS };

  const ref = (cacheKey: string, title: string): ProductRef => ({
    cacheKey,
    id: cacheKey,
    title,
    url: `https://unitednuclear.com/chemicals-metals-c-69/product-p-${cacheKey}.html`,
    variants: [],
  });

  /** Refreshes the given refs against {@link PAGES}, returning results and the requests made. */
  const refresh = async (refs: ProductRef[]) => {
    const { supplier, backgroundFetch } = makeSupplier();
    backgroundFetch.mockImplementation(async (url: string) => {
      const page = PAGES[new URL(url).searchParams.get('products_id') ?? ''];
      return page ? new Response(page) : new Response('', { status: 404, statusText: 'Not Found' });
    });
    return { results: await supplier.refreshProducts(refs), calls: backgroundFetch.mock.calls };
  };

  it('refetches a product by id with its current price and pack sizes', async () => {
    const { results, calls } = await refresh([ref('191', 'Sodium Acetate')]);
    expect(calls).toEqual([
      ['https://unitednuclear.com/index.php?main_page=product_info&products_id=191', undefined],
    ]);
    expect(results).toMatchObject([
      {
        status: PRODUCT_REFRESH_STATUS.OK,
        product: { title: 'Sodium Acetate', price: 5.5, quantity: 56.7, uom: 'g' },
      },
    ]);
  });

  it.each([
    ['a sold-out product', '119', PRODUCT_REFRESH_STATUS.UNAVAILABLE],
    ['a product the store no longer has', '404', PRODUCT_REFRESH_STATUS.UNAVAILABLE],
    ['a response that is not a product page', '7', PRODUCT_REFRESH_STATUS.FAILED],
  ])('reports %s', async (_case, id, status) => {
    const { results } = await refresh([ref(id, 'Product')]);
    expect(results.map((result) => result.status)).toEqual([status]);
  });
});
