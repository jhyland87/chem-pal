// ProductBuilder must load before SupplierBase to avoid the module-init cycle.
import { ProductBuilder } from '@/utils/ProductBuilder';
import { describe, expect, it } from 'vitest';
import searchResponse from '../__fixtures__/asisscientific/search.json';
import { SupplierAsisScientific } from '../SupplierAsisScientific';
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

const supplier = (): Internals => new SupplierAsisScientific('test', 1) as unknown as Internals;

/** A fixture item by id, cloned so a test can mutate it. */
const itemWithId = (id: number): WooCommerceSearchResponseItem => {
  const item = items.find((candidate) => candidate.id === id);
  if (!item) throw new Error(`fixture is missing product ${id}`);
  return structuredClone(item);
};

/** What each fixture product should parse to. */
const EXPECTED = [
  { id: 81430, title: 'Sodium Metabisulfite 500 g', price: 78, quantity: 500, uom: 'g' },
  {
    id: 81953,
    title: 'Sodium Acetate Anhydrous AR (ACS), 500g',
    price: 148,
    quantity: 500,
    uom: 'g',
  },
  { id: 81375, title: 'Sodium Hydroxide 0.1M 2.5ltr', price: 46.8, quantity: 2.5, uom: 'l' },
];

describe('SupplierAsisScientific', () => {
  it.for(EXPECTED)('reads price and pack size of $title', (expected) => {
    const [builder] = supplier().initProductBuilders([itemWithId(expected.id)]);
    expect(builder.get('title')).toBe(expected.title);
    expect(builder.get('supplier')).toBe('ASIS Scientific');
    expect(builder.get('price')).toBe(expected.price);
    expect(builder.get('currencyCode')).toBe('AUD');
    expect(builder.get('quantity')).toBe(expected.quantity);
    expect(builder.get('uom')).toBe(expected.uom);
  });

  it('fetches from the Store API and links to the product page', () => {
    const [builder] = supplier().initProductBuilders([itemWithId(EXPECTED[0].id)]);
    expect(builder.get('url')).toBe(
      `https://asisscientific.com.au/wp-json/wc/store/v1/products/${EXPECTED[0].id}`,
    );
    expect(builder.get('permalink')).toContain('https://asisscientific.com.au/');
  });

  it('drops quote-only listings, which are not purchasable', () => {
    expect(itemWithId(82062).is_purchasable).toBe(false);
    expect(
      supplier()
        .stripInvalidResults(items)
        .map((item) => item.id),
    ).toEqual([81430, 81953, 81375]);
  });

  it('offers the SKU as a quantity source', () => {
    expect(supplier().getAdditionalQuantityStrings(itemWithId(81375))).toEqual(['CS-SL131-2.5L']);
    expect(supplier().getAdditionalQuantityStrings({ ...itemWithId(81375), sku: '' })).toEqual([]);
  });

  it('falls back to the SKU when nothing else states a size', () => {
    const item = itemWithId(81430);
    item.name = 'Sodium Metabisulfite';
    item.description = '';
    item.short_description = '';
    const [builder] = supplier().initProductBuilders([item]);
    expect(builder.get('quantity')).toBe(500);
    expect(builder.get('uom')).toBe('g');
  });
});
