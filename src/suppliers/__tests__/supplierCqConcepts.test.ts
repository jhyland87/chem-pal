// ProductBuilder must load before SupplierBase to avoid the module-init cycle.
import { ProductBuilder } from '@/utils/ProductBuilder';
import { describe, expect, it } from 'vitest';
import searchResponse from '../__fixtures__/cqconcepts/search.json';
import { SupplierCqConcepts } from '../SupplierCqConcepts';
import type { WooCommerceSearchResponseItem } from '@/suppliers/SupplierBaseWoocommerce';

const items = searchResponse as unknown as WooCommerceSearchResponseItem[];

/** The supplier's protected parsing surface, exposed for the tests. */
type Internals = {
  initProductBuilders: (results: WooCommerceSearchResponseItem[]) => ProductBuilder<Product>[];
  stripInvalidResults: (
    results: WooCommerceSearchResponseItem[],
  ) => WooCommerceSearchResponseItem[];
  getAdditionalQuantityStrings: (item: WooCommerceSearchResponseItem) => string[];
};

const supplier = (): Internals => new SupplierCqConcepts('test', 1) as unknown as Internals;

/** A fixture item by id, cloned so a test can mutate it. */
const itemWithId = (id: number): WooCommerceSearchResponseItem => {
  const item = items.find((candidate) => candidate.id === id);
  if (!item) throw new Error(`fixture is missing product ${id}`);
  return structuredClone(item);
};

/** What each fixture product should parse to. */
const EXPECTED = [
  { id: 8044, title: 'Sodium Silicate 40%- 32 oz', price: 12.99, quantity: 32, uom: 'oz' },
  { id: 227, title: 'Trisodium Phosphate- 1 lb', price: 5.36, quantity: 1, uom: 'lb' },
  { id: 231, title: 'Trisodium Phosphate- 100 lbs', price: 175.63, quantity: 100, uom: 'lb' },
  { id: 219, title: 'Sodium Silicate 40%- 55 Gallons', price: 426.32, quantity: 55, uom: 'gal' },
];

describe('SupplierCqConcepts', () => {
  it.for(EXPECTED)('reads price and pack size of $title', (expected) => {
    const [builder] = supplier().initProductBuilders([itemWithId(expected.id)]);
    expect(builder.get('title')).toBe(expected.title);
    expect(builder.get('supplier')).toBe('CQ Concepts');
    expect(builder.get('price')).toBe(expected.price);
    expect(builder.get('currencyCode')).toBe('USD');
    expect(builder.get('quantity')).toBe(expected.quantity);
    expect(builder.get('uom')).toBe(expected.uom);
  });

  it('fetches from the Store API and links to the product page', () => {
    const [builder] = supplier().initProductBuilders([itemWithId(EXPECTED[0].id)]);
    expect(builder.get('url')).toBe(
      `https://cqconcepts.com/wp-json/wc/store/v1/products/${EXPECTED[0].id}`,
    );
    expect(builder.get('permalink')).toContain('https://cqconcepts.com/');
  });

  it('keeps every product, since each pack size is purchasable and in stock', () => {
    expect(supplier().stripInvalidResults(items)).toHaveLength(items.length);
  });
});
