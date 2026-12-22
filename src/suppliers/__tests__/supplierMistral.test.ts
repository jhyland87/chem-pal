// ProductBuilder must load before SupplierBase to avoid the module-init cycle.
import '@/utils/ProductBuilder';
import { CURRENCY_SYMBOL_MAP } from '@/constants/currency';
import type { ProductBuilder } from '@/utils/ProductBuilder';
import { describe, expect, it, vi } from 'vitest';
import searchResponse from '../__fixtures__/mistral/search.json';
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

const { SupplierMistral } = await import('@/suppliers/SupplierMistral');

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
  new SupplierMistral('sodium', 5, new AbortController()) as unknown as Internals;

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
  { title: 'Sodium Benzoate', price: 9.99, quantity: 500, uom: 'g' },
  {
    title: 'Sodium Acetate Trihydrate - Sodium Ethanoate (Hot Ice)',
    price: 9.99,
    quantity: 100,
    uom: 'g',
  },
  {
    title: '40% EDTA Na4 Liquor - Ethylene diamine tetraacetic acid Tetra Sodium Salt Solution',
    price: 13.99,
    quantity: 1,
    uom: 'l',
  },
];

describe('SupplierMistral', () => {
  it('builds a product for every search result, priced in GBP', () => {
    const builders = buildFrom(nodes);
    expect(builders).toHaveLength(nodes.length);
    for (const builder of builders) {
      expect(builder.get('supplier')).toBe('Mistral');
      expect(builder.get('currencyCode')).toBe('GBP');
      expect(builder.get('currencySymbol')).toBe(CURRENCY_SYMBOL_MAP.GBP);
      expect(builder.get('url')).toMatch(/^https:\/\/mistralni\.co\.uk\/products\//);
    }
  });

  it.for(EXPECTED)('reads price and pack size of $title', (expected) => {
    const [builder] = buildFrom([nodeTitled(expected.title)]);
    expect(builder.get('title')).toBe(expected.title);
    expect(builder.get('price')).toBe(expected.price);
    expect(builder.get('quantity')).toBe(expected.quantity);
    expect(builder.get('uom')).toBe(expected.uom);
  });

  it('lists every pack size as a variant, multiplying out multipacks', () => {
    const node = nodeTitled('Sodium Benzoate');
    expect(node.variants.edges.map((edge) => edge.node.title)).toEqual([
      '500g',
      '1kg',
      '5kg',
      '25Kg',
      '5 x 25Kg',
    ]);
    const [builder] = buildFrom([node]);
    expect(builder.get('variants')).toMatchObject([
      { quantity: 500, uom: 'g', price: 9.99 },
      { quantity: 1, uom: 'kg', price: 14.99 },
      { quantity: 5, uom: 'kg', price: 34.99 },
      { quantity: 25, uom: 'kg', price: 125 },
      { quantity: 125, uom: 'kg', price: 599 },
    ]);
  });

  it('reads the CAS number from the description', () => {
    const [builder] = buildFrom([nodeTitled('Sodium Benzoate')]);
    expect(builder.get('cas')).toBe('532-32-1');
  });
});
