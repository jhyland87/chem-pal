// ProductBuilder must load before SupplierBase to avoid the module-init cycle.
import '@/utils/ProductBuilder';
import type { ProductBuilder } from '@/utils/ProductBuilder';
import { describe, expect, it, vi } from 'vitest';
import type { ProductObject } from '../SupplierBaseWix';
import searchResponse from '../__fixtures__/bonnymans/search.json';

// initProductBuilders is pure parsing (no cache/network); a light SupplierCache
// stub keeps the constructor happy.
vi.mock('@/utils/SupplierCache', () => ({
  SupplierCache: class {
    constructor(..._args: unknown[]) {}
    getProductIdentityCacheKey(identity: string) {
      return `id:${identity}`;
    }
  },
}));

const { SupplierBonnymans } = await import('@/suppliers/SupplierBonnymans');

const products = searchResponse.data.catalog.category.productsWithMetaData
  .list as unknown as ProductObject[];

/** The supplier's protected surface, exposed for the tests. */
type Internals = {
  initProductBuilders: (results: ProductObject[]) => ProductBuilder<Product>[];
  queryProductsById: (
    refs: { cacheKey: string }[],
  ) => Promise<{ builders: ProductBuilder<Product>[] }>;
  httpGetJson: (options: { path: string; params: Record<string, string> }) => Promise<unknown>;
};

const supplier = (): Internals =>
  new SupplierBonnymans('sodium', 5, new AbortController()) as unknown as Internals;

/** The builder for the fixture product whose name starts with `name`. */
const builderFor = (name: string): ProductBuilder<Product> => {
  const builder = supplier()
    .initProductBuilders(products)
    .find((candidate) => String(candidate.get('title')).startsWith(name));
  if (!builder) throw new Error(`no product built for ${name}`);
  return builder;
};

describe('SupplierBonnymans', () => {
  it('reads title, GBP price and pack size from the size option', () => {
    const builder = builderFor('Sodium Metasilicate');
    expect(builder.get('supplier')).toBe('Bonnymans');
    expect(builder.get('price')).toBe(9.5);
    expect(builder.get('currencyCode')).toBe('GBP');
    expect(builder.get('quantity')).toBe(1);
    expect(builder.get('uom')).toBe('kg');
    expect(builder.get('url')).toBe(
      'https://www.bonnymans.co.uk/product-page/sodium-metasilicate-pentahydrate-metso-520',
    );
  });

  it('lists every pack size as a variant with its own price', () => {
    expect(builderFor('Sodium Metasilicate').get('variants')).toMatchObject([
      { quantity: 1, uom: 'kg', price: 9.5 },
      { quantity: 5, uom: 'kg', price: 29.5 },
      { quantity: 25, uom: 'kg', price: 59.5 },
    ]);
  });

  it('leaves out a pack size priced at zero', () => {
    const raw = products.find((product) => product.name.startsWith('Sodium laureth'));
    expect(raw?.productItems?.some((item) => item.price === 0)).toBe(true);
    expect(builderFor('Sodium laureth').get('variants')).toMatchObject([
      { quantity: 1, uom: 'l', price: 6.5 },
      { quantity: 5, uom: 'l', price: 22 },
      { quantity: 25, uom: 'l', price: 65 },
    ]);
  });

  it('skips a product that states no pack size anywhere', () => {
    expect(products).toHaveLength(3);
    expect(supplier().initProductBuilders(products)).toHaveLength(2);
  });

  it('refetches watched products by their catalog ids', async () => {
    const instance = supplier();
    const get = vi.spyOn(instance, 'httpGetJson').mockResolvedValue(searchResponse);
    const ids = products.map((product) => product.id);
    const { builders } = await instance.queryProductsById(ids.map((cacheKey) => ({ cacheKey })));
    const { params } = get.mock.calls[0][0];
    expect(JSON.parse(params.v).filters).toEqual({
      term: { field: 'id', op: 'IN', values: ids },
    });
    expect(builders.map((builder) => builder.get('price'))).toEqual([9.5, 6.5]);
  });
});
