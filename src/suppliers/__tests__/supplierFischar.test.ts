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
import searchResponse from '../__fixtures__/fischar/search.json';
import variationsResponse from '../__fixtures__/fischar/variations.json';
import { SupplierFischar } from '../SupplierFischar';

// Refreshed products are built, which converts EUR to USD; keep that off the network.
vi.mock('@/helpers/currency', async () => {
  const actual = await vi.importActual<typeof import('@/helpers/currency')>('@/helpers/currency');
  return { ...actual, toUSD: vi.fn(() => Promise.resolve(11)) };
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
  refreshProducts: SupplierFischar['refreshProducts'];
};

beforeAll(() => {
  setupChromeStorageMock();
});

beforeEach(() => {
  resetChromeStorageMock();
});

afterEach(() => vi.restoreAllMocks());

/** The store's answer: JSON labelled as HTML, as the real API sends it. */
const htmlLabelledJson = (body: unknown): Response =>
  new Response(JSON.stringify(body), { headers: { 'content-type': 'text/html; charset=utf-8' } });

/** A supplier whose requests are answered by `answer`, with the fuzzy filter bypassed. */
const makeSupplier = (answer: (request: Call) => Response | undefined) => {
  const supplier = new SupplierFischar('natriumhydroxid', 10, new AbortController());
  vi.spyOn(supplier as never, 'fuzzyFilterAst').mockImplementation((items: unknown) => items);
  const httpGet = vi
    .spyOn(supplier as never, 'httpGet')
    .mockImplementation((async (request: Call) => answer(request)) as never) as unknown as {
    mock: { calls: [Call][] };
  };
  return { supplier: supplier as unknown as Internals, httpGet };
};

/** Searches `body` and returns the products as plain objects. */
const search = async (body: unknown = searchResponse) => {
  const { supplier } = makeSupplier(() => htmlLabelledJson(body));
  const builders = (await supplier.queryProducts('natriumhydroxid', 10)) ?? [];
  return builders.map((builder) => builder.dump());
};

describe('SupplierFischar search', () => {
  it('queries the storefront search API', async () => {
    const { supplier, httpGet } = makeSupplier(() => htmlLabelledJson(searchResponse));
    await supplier.queryProducts('natriumhydroxid', 10);
    expect(httpGet.mock.calls.map(([call]) => call)).toEqual([
      {
        path: '/rest/io/item/search',
        params: { query: 'natriumhydroxid', itemsPerPage: 100 },
        headers: { accept: 'application/json' },
      },
    ]);
  });

  it('reads title, rounded EUR price, pack size and link from each result', async () => {
    expect(await search()).toMatchObject([
      {
        title: 'Natriumhydroxid techn. 1 Kg',
        supplier: 'Fischar',
        url: 'https://www.fischar.de/technische-chemikalien/natriumhydroxid/natriumhydroxid-1-kg-techn_31_1004',
        price: 10.16,
        currencyCode: 'EUR',
        quantity: 1,
        uom: 'kg',
        id: '1004',
        cacheKey: '1004',
      },
      { title: 'Natriumhydroxid techn. 5 Kg', price: 42.82, quantity: 5, uom: 'kg' },
      { title: 'Aceton techn. 250 ml', price: 4.96, quantity: 250, uom: 'ml' },
    ]);
  });

  it('leaves out a variation that cannot be ordered', async () => {
    const unsalable = searchResponse.data.itemList.documents.filter(
      (document) => !document.data.filter.isSalable,
    );
    expect(unsalable.map((document) => document.data.variation.id)).toEqual([1068]);
    expect((await search()).map((product) => product.id)).not.toContain('1068');
  });

  it.each([
    ['a response that is not a product list', htmlLabelledJson({ error: 'nope' })],
    ['a response that is not JSON', new Response('<html>Captcha</html>')],
    ['a failed request', undefined],
  ])('returns nothing for %s', async (_case, response) => {
    const { supplier } = makeSupplier(() => response);
    expect(await supplier.queryProducts('natriumhydroxid', 10)).toBeUndefined();
  });
});

describe('SupplierFischar refreshProducts', () => {
  const ref = (cacheKey: string): ProductRef => ({
    cacheKey,
    id: cacheKey,
    title: 'Natriumhydroxid techn. 1 Kg',
    url: 'https://www.fischar.de/technische-chemikalien/natriumhydroxid/natriumhydroxid-1-kg-techn_31_1004',
    variants: [],
  });

  it('refetches a batch of products in one request by variation id', async () => {
    const { supplier, httpGet } = makeSupplier(() => htmlLabelledJson(variationsResponse));
    const results = await supplier.refreshProducts(['1004', '1013', '9999'].map(ref));
    expect(httpGet.mock.calls.map(([call]) => call)).toEqual([
      {
        path: '/rest/io/variations',
        params: { variationIds: { 0: '1004', 1: '1013', 2: '9999' } },
        headers: { accept: 'application/json' },
        rethrowErrors: true,
      },
    ]);
    expect(results).toMatchObject([
      {
        status: PRODUCT_REFRESH_STATUS.OK,
        product: { title: 'Natriumhydroxid techn. 1 Kg', price: 10.16, quantity: 1, uom: 'kg' },
      },
      {
        status: PRODUCT_REFRESH_STATUS.OK,
        product: { title: 'Aceton techn. 1 L', price: 10.59, quantity: 1, uom: 'l' },
      },
      { status: PRODUCT_REFRESH_STATUS.UNAVAILABLE },
    ]);
  });

  it.each([
    ['a response that is not a variation list', () => htmlLabelledJson({ error: 'nope' })],
    [
      'a failed request',
      () => {
        throw new HttpError(503, 'Service Unavailable');
      },
    ],
  ])('fails the batch for %s', async (_case, answer) => {
    const { supplier } = makeSupplier(answer);
    const results = await supplier.refreshProducts(['1004', '1013'].map(ref));
    expect(results.map((result) => result.status)).toEqual([
      PRODUCT_REFRESH_STATUS.FAILED,
      PRODUCT_REFRESH_STATUS.FAILED,
    ]);
  });
});
