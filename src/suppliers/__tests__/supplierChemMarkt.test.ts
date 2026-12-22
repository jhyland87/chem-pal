// ProductBuilder must load before SupplierBase to avoid the module-init cycle.
import '@/utils/ProductBuilder';
import { CURRENCY_SYMBOL_MAP } from '@/constants/currency';
import type { ProductBuilder } from '@/utils/ProductBuilder';
import { describe, expect, it, vi } from 'vitest';
import searchResponse from '../__fixtures__/chemmarkt/search.json';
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

const { SupplierChemMarkt } = await import('@/suppliers/SupplierChemMarkt');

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
  new SupplierChemMarkt('sodium', 5, new AbortController()) as unknown as Internals;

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
    title: 'Natriumpercarbonat 5kg BIOLABORATORIUM',
    price: 23.19,
    quantity: 5,
    uom: 'kg',
    cas: '15630-89-4',
  },
  {
    title: 'Natriumnitrat 1kg BIOLABORATORIUM',
    price: 7.99,
    quantity: 1,
    uom: 'kg',
    cas: '7631-99-4',
  },
  {
    title: 'Natriumhydroxid R-R 2Mol/L 500ml',
    price: 14.93,
    quantity: 500,
    uom: 'ml',
    cas: '1310-73-2',
  },
];

describe('SupplierChemMarkt', () => {
  it('builds a product for every search result, priced in EUR', () => {
    const builders = buildFrom(nodes);
    expect(builders).toHaveLength(nodes.length);
    for (const builder of builders) {
      expect(builder.get('supplier')).toBe('ChemMarkt');
      expect(builder.get('currencyCode')).toBe('EUR');
      expect(builder.get('currencySymbol')).toBe(CURRENCY_SYMBOL_MAP.EUR);
      expect(builder.get('url')).toMatch(/^https:\/\/chemmarkt\.de\/products\//);
    }
  });

  it.for(EXPECTED)('reads price and pack size of $title', (expected) => {
    const [builder] = buildFrom([nodeTitled(expected.title)]);
    expect(builder.get('title')).toBe(expected.title);
    expect(builder.get('price')).toBe(expected.price);
    expect(builder.get('quantity')).toBe(expected.quantity);
    expect(builder.get('uom')).toBe(expected.uom);
  });

  it.for(EXPECTED)('reads the CAS number of $title from the description', (expected) => {
    const [builder] = buildFrom([nodeTitled(expected.title)]);
    expect(builder.get('cas')).toBe(expected.cas);
  });

  it('reads the pack size, not the molarity, from a solution title', () => {
    const [builder] = buildFrom([nodeTitled('Natriumhydroxid R-R 2Mol/L 500ml')]);
    expect(builder.get('quantity')).toBe(500);
    expect(builder.get('uom')).toBe('ml');
    expect(builder.get('concentration')).toBe('2 mol/L');
  });
});
