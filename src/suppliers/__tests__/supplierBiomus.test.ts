// ProductBuilder must load before SupplierBase to avoid the module-init cycle.
import { ProductBuilder } from '@/utils/ProductBuilder';
import { afterEach, describe, expect, it, vi } from 'vitest';
import searchResponse from '../__fixtures__/biomus/search.json';
import { isSearchResponse } from '../SupplierBaseWoocommerce';
import { SupplierBiomus } from '../SupplierBiomus';
import type { WooCommerceSearchResponseItem } from '@/suppliers/SupplierBaseWoocommerce';

const items = searchResponse as unknown as WooCommerceSearchResponseItem[];

/** The supplier's protected surface, exposed for the tests. */
type Internals = {
  queryProducts: (query: string, limit?: number) => Promise<unknown>;
  initProductBuilders: (results: WooCommerceSearchResponseItem[]) => ProductBuilder<Product>[];
  fetchItemBatch: (ids: number[]) => Promise<WooCommerceSearchResponseItem[] | undefined>;
  httpGetJson: (options: { path: string; params: Record<string, unknown> }) => Promise<unknown>;
};

const supplier = (): Internals => new SupplierBiomus('test', 1) as unknown as Internals;

/** What each fixture product should parse to. */
const EXPECTED = [
  { id: 13672, price: 119, quantity: 5, uom: 'kg' },
  { id: 13677, price: 19.9, quantity: 500, uom: 'g' },
  { id: 13682, price: 350, quantity: 25, uom: 'kg' },
  { id: 13687, price: 11.9, quantity: 250, uom: 'g' },
];

describe('SupplierBiomus', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.for(EXPECTED)('reads price and pack size of product $id', (expected) => {
    const item = items.find((candidate) => candidate.id === expected.id);
    if (!item) throw new Error(`fixture is missing product ${expected.id}`);
    const [builder] = supplier().initProductBuilders([item]);
    expect(builder.get('title')).toContain('Sodium hydroxide');
    expect(builder.get('supplier')).toBe('Biomus');
    expect(builder.get('price')).toBe(expected.price);
    expect(builder.get('currencyCode')).toBe('PLN');
    expect(builder.get('quantity')).toBe(expected.quantity);
    expect(builder.get('uom')).toBe(expected.uom);
    expect(builder.get('permalink')).toContain('https://sklep.biomus.eu/en/');
  });

  // Biomus runs an older WooCommerce whose images carry no thumbnail srcset.
  it('accepts search results whose images have no thumbnail srcset', () => {
    expect(items[0].images?.[0]).not.toHaveProperty('thumbnail_srcset');
    expect(isSearchResponse(searchResponse)).toBe(true);
  });

  it('asks for the English catalog when searching', async () => {
    const instance = supplier();
    const get = vi.spyOn(instance, 'httpGetJson').mockResolvedValue([]);
    await instance.queryProducts('sodium', 5);
    expect(get).toHaveBeenCalledWith(
      expect.objectContaining({
        params: expect.objectContaining({ lang: 'en', search: 'sodium' }),
      }),
    );
  });

  it('asks for the English catalog when refetching products by id', async () => {
    const instance = supplier();
    const get = vi.spyOn(instance, 'httpGetJson').mockResolvedValue(items);
    await instance.fetchItemBatch([13677, 13687]);
    expect(get).toHaveBeenCalledWith(
      expect.objectContaining({
        params: expect.objectContaining({ lang: 'en', include: '13677,13687' }),
      }),
    );
  });
});
