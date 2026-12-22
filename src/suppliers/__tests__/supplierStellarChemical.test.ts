// ProductBuilder must load before SupplierBase to avoid the module-init cycle.
import '@/utils/ProductBuilder';
import { CURRENCY_SYMBOL_MAP } from '@/constants/currency';
import type { ProductBuilder } from '@/utils/ProductBuilder';
import { describe, expect, it, vi } from 'vitest';
import searchResponse from '../__fixtures__/stellarchemical/search.json';
import type { ShopifyProductNode, ShopifyQueryVariables } from '@/suppliers/SupplierBaseShopify';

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

const { SupplierStellarChemical } = await import('@/suppliers/SupplierStellarChemical');

const nodes = searchResponse.data.products.edges.map(
  (edge) => edge.node,
) as unknown as ShopifyProductNode[];

/** The supplier's protected parsing surface, exposed for the tests. */
type Internals = {
  initProductBuilders: (n: ShopifyProductNode[]) => ProductBuilder<Product>[];
  filterProducts: (n: ShopifyProductNode[]) => ShopifyProductNode[];
  getGraphQLVariables: (query: string, limit: number) => ShopifyQueryVariables;
};

const supplier = (): Internals =>
  new SupplierStellarChemical('sodium', 5, new AbortController()) as unknown as Internals;

/** Runs the supplier's search-result parser over raw Shopify nodes. */
const buildFrom = (input: ShopifyProductNode[]): ProductBuilder<Product>[] =>
  supplier().initProductBuilders(input);

/** A fixture node by title, cloned so a test can mutate it. */
const nodeTitled = (title: string): ShopifyProductNode => {
  const node = nodes.find((candidate) => candidate.title === title);
  if (!node) throw new Error(`fixture is missing ${title}`);
  return structuredClone(node);
};

/** What each fixture product should parse to. */
const EXPECTED = [
  {
    title: 'Sodium Benzoate Powder | USP Grade',
    price: 39.99,
    quantity: 2.27,
    uom: 'kg',
    grade: 'USP Grade',
  },
  {
    title: 'Sodium Chlorite 80% Flakes | Technical Grade',
    price: 34.99,
    quantity: 500,
    uom: 'g',
    grade: 'Technical Grade',
  },
  {
    title: 'Sodium Hypochlorite 12.5% | Commercial Strength Bleach',
    price: 44.99,
    quantity: 3.79,
    uom: 'l',
    grade: undefined,
  },
  {
    title: 'Sodium Bicarbonate USP | Baking Soda | Food & Pharmaceutical Grade',
    price: 29.99,
    quantity: 2.27,
    uom: 'kg',
    grade: 'Food & Pharmaceutical Grade',
  },
];

describe('SupplierStellarChemical', () => {
  it('builds a product for every search result, priced in USD', () => {
    const builders = buildFrom(nodes);
    expect(builders).toHaveLength(nodes.length);
    for (const builder of builders) {
      expect(builder.get('supplier')).toBe('Stellar Chemical');
      expect(builder.get('currencyCode')).toBe('USD');
      expect(builder.get('currencySymbol')).toBe(CURRENCY_SYMBOL_MAP.USD);
      expect(builder.get('url')).toMatch(/^https:\/\/shop\.stellarchemicalcorp\.com\/products\//);
    }
  });

  it.for(EXPECTED)('reads price and pack size of $title', (expected) => {
    const [builder] = buildFrom([nodeTitled(expected.title)]);
    expect(builder.get('title')).toBe(expected.title);
    expect(builder.get('price')).toBe(expected.price);
    expect(builder.get('quantity')).toBe(expected.quantity);
    expect(builder.get('uom')).toBe(expected.uom);
  });

  it.for(EXPECTED)('takes the grade of $title from its title segment', (expected) => {
    const [builder] = buildFrom([nodeTitled(expected.title)]);
    expect(builder.get('grade')).toBe(expected.grade);
  });

  it('lists every pack size as a variant, converting mixed units to metric', () => {
    const [builder] = buildFrom([nodeTitled('Sodium Chlorite 80% Flakes | Technical Grade')]);
    expect(builder.get('variants')).toMatchObject([
      { quantity: 500, uom: 'g', price: 34.99 },
      { quantity: 1, uom: 'kg', price: 44.99 },
      { quantity: 5, uom: 'kg', price: 129.99 },
      { quantity: 4.54, uom: 'kg', price: 119.99 },
      { quantity: 20.41, uom: 'kg', price: 399.99 },
      { quantity: 45.36, uom: 'kg', price: 899.99 },
      { quantity: 226.8, uom: 'kg', price: 4299.99 },
    ]);
  });

  it('reads the CAS number from the description', () => {
    const [builder] = buildFrom([nodeTitled('Sodium Chlorite 80% Flakes | Technical Grade')]);
    expect(builder.get('cas')).toBe('7758-19-2');
  });
});
