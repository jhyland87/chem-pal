// ProductBuilder must load before SupplierBase to avoid the module-init cycle.
import { ProductBuilder } from '@/utils/ProductBuilder';
import { describe, expect, it } from 'vitest';
import searchResponse from '../__fixtures__/labsupply/search.json';
import variationResponse from '../__fixtures__/labsupply/variations.json';
import { SupplierLabSupply } from '../SupplierLabSupply';
import type { WooCommerceSearchResponseItem } from '@/suppliers/SupplierBaseWoocommerce';

const items = searchResponse as unknown as WooCommerceSearchResponseItem[];
const variations = variationResponse as unknown as WooCommerceSearchResponseItem[];

/** The supplier's protected parsing surface, exposed for the tests. */
type Internals = {
  initProductBuilders: (results: WooCommerceSearchResponseItem[]) => ProductBuilder<Product>[];
  enrichVariants: (builders: ProductBuilder<Product>[]) => Promise<void>;
  fetchVariantData: (ids: number[]) => Promise<Map<number, WooCommerceSearchResponseItem>>;
  getVariantTitle: (data: Partial<WooCommerceSearchResponseItem>) => string;
};

/** A supplier whose variation request is answered from the fixture. */
const supplier = (): Internals => {
  const instance = new SupplierLabSupply('test', 1) as unknown as Internals;
  instance.fetchVariantData = async (ids) =>
    new Map(variations.filter((item) => ids.includes(item.id)).map((item) => [item.id, item]));
  return instance;
};

/** A fixture item by id, cloned so a test can mutate it. */
const itemWithId = (id: number): WooCommerceSearchResponseItem => {
  const item = items.find((candidate) => candidate.id === id);
  if (!item) throw new Error(`fixture is missing product ${id}`);
  return structuredClone(item);
};

/** What each fixture product should parse to. */
const EXPECTED = [
  { id: 5837, title: 'Acetone', price: 87, quantity: 500, uom: 'ml' },
  { id: 12440, title: 'Sodium Sulfate Anhydrous Powder', price: 84.8, quantity: 500, uom: 'g' },
  {
    id: 12448,
    title: 'Sodium Silicate Solution (water glass)',
    price: 110,
    quantity: 500,
    uom: 'ml',
  },
];

describe('SupplierLabSupply', () => {
  it.for(EXPECTED)('reads price and pack size of $title', (expected) => {
    const [builder] = supplier().initProductBuilders([itemWithId(expected.id)]);
    expect(builder.get('title')).toBe(expected.title);
    expect(builder.get('supplier')).toBe('Lab Supply');
    expect(builder.get('price')).toBe(expected.price);
    expect(builder.get('currencyCode')).toBe('AUD');
    expect(builder.get('quantity')).toBe(expected.quantity);
    expect(builder.get('uom')).toBe(expected.uom);
  });

  it('reads each variation size from the "Size & Grade" attribute', () => {
    const [builder] = supplier().initProductBuilders([itemWithId(5837)]);
    expect(builder.get('variants')).toEqual([
      { id: 14539, quantity: 500, uom: 'ml' },
      { id: 5842, quantity: 2.5, uom: 'l' },
    ]);
  });

  it('prices and titles variants from the variation request', async () => {
    const instance = supplier();
    const builders = instance.initProductBuilders([itemWithId(5837)]);
    await instance.enrichVariants(builders);
    expect(builders[0].get('variants')).toMatchObject([
      { id: 14539, title: 'ACETN 500ML EP', price: 87, currencyCode: 'AUD', sku: 'ACETN 500/AR' },
      { id: 5842, title: 'ACETN 2.5L AR', price: 176, currencyCode: 'AUD', sku: 'ACETN 2.5 AR' },
    ]);
  });

  it('falls back to the product name for a variant with no variation text', () => {
    expect(supplier().getVariantTitle({ name: 'Acetone', variation: '' })).toBe('Acetone');
  });
});
