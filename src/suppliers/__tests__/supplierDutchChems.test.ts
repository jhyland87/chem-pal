// ProductBuilder must load before SupplierBase to avoid the module-init cycle.
import { ProductBuilder } from '@/utils/ProductBuilder';
import { describe, expect, it } from 'vitest';
import searchResponse from '../__fixtures__/dutchchems/search.json';
import { SupplierDutchChems } from '../SupplierDutchChems';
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

const supplier = (): Internals => new SupplierDutchChems('test', 1) as unknown as Internals;

/** A fixture item by id, cloned so a test can mutate it. */
const itemWithId = (id: number): WooCommerceSearchResponseItem => {
  const item = items.find((candidate) => candidate.id === id);
  if (!item) throw new Error(`fixture is missing product ${id}`);
  return structuredClone(item);
};

/** What each fixture product should parse to. */
const EXPECTED = [
  { id: 51699, title: 'Sodium bicarbonate (1.0 kg)', price: 9.95, quantity: 1, uom: 'kg' },
  { id: 51771, title: 'Sodium bicarbonate (25.0 kg)', price: 40.84, quantity: 25, uom: 'kg' },
  {
    id: 49695,
    title: 'Acetone 99.5% | Dimethyl Ketone (Propanone, 2-Propanone) (1.0 L)',
    price: 7.95,
    quantity: 1,
    uom: 'l',
  },
];

describe('SupplierDutchChems', () => {
  it.for(EXPECTED)('reads price and pack size of $title', (expected) => {
    const [builder] = supplier().initProductBuilders([itemWithId(expected.id)]);
    expect(builder.get('title')).toBe(expected.title);
    expect(builder.get('supplier')).toBe('DutchChems');
    expect(builder.get('price')).toBe(expected.price);
    expect(builder.get('currencyCode')).toBe('EUR');
    expect(builder.get('quantity')).toBe(expected.quantity);
    expect(builder.get('uom')).toBe(expected.uom);
  });

  it('fetches from the Store API and links to the product page', () => {
    const [builder] = supplier().initProductBuilders([itemWithId(EXPECTED[0].id)]);
    expect(builder.get('url')).toBe(
      `https://www.dutchchems.com/wp-json/wc/store/v1/products/${EXPECTED[0].id}`,
    );
    expect(builder.get('permalink')).toContain('https://www.dutchchems.com/');
  });

  it('reads CAS and purity from the acetone listing', () => {
    const [builder] = supplier().initProductBuilders([itemWithId(49695)]);
    expect(builder.get('cas')).toBe('67-64-1');
    expect(builder.get('purity')).toBe('99.5%');
  });

  it('decodes HTML entities in a product title', () => {
    expect(itemWithId(51645).name).toBe('Borax powder &#8211; Sodium tetraborate (25 kg bag)');
    const [builder] = supplier().initProductBuilders([itemWithId(51645)]);
    expect(builder.get('title')).toBe('Borax powder – Sodium tetraborate (25 kg bag)');
  });

  it('drops out-of-stock sizes and unpriced, non-purchasable listings', () => {
    expect(itemWithId(51771).is_in_stock).toBe(false);
    expect(itemWithId(51099)).toMatchObject({ is_purchasable: false, prices: { price: '0' } });
    expect(
      supplier()
        .stripInvalidResults(items)
        .map((item) => item.id),
    ).toEqual([51699, 49695]);
  });
});
