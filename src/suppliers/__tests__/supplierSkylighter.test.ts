// ProductBuilder must load before SupplierBase to avoid the module-init cycle.
import '@/utils/ProductBuilder';
import { CURRENCY_SYMBOL_MAP } from '@/constants/currency';
import type { ProductBuilder } from '@/utils/ProductBuilder';
import { describe, expect, it, vi } from 'vitest';
import searchResponse from '../__fixtures__/skylighter/search.json';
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

const { SupplierSkylighter } = await import('@/suppliers/SupplierSkylighter');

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
  new SupplierSkylighter('sodium', 5, new AbortController()) as unknown as Internals;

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
  { title: 'Sodium Oxalate', price: 17.04, quantity: 453.59, uom: 'g' },
  { title: 'Sodium Silicate, 1 quart', price: 30.87, quantity: 946.35, uom: 'ml' },
  { title: 'Sodium Borate (Borax)', price: 5.5, quantity: 453.59, uom: 'g' },
  { title: 'Sodium Nitrate, Prill Form,  1 lb.', price: 8.49, quantity: 453.59, uom: 'g' },
];

describe('SupplierSkylighter', () => {
  it('builds a product for every search result, priced in USD', () => {
    const builders = buildFrom(nodes);
    expect(builders).toHaveLength(nodes.length);
    for (const builder of builders) {
      expect(builder.get('supplier')).toBe('Skylighter');
      expect(builder.get('currencyCode')).toBe('USD');
      expect(builder.get('currencySymbol')).toBe(CURRENCY_SYMBOL_MAP.USD);
      expect(builder.get('url')).toMatch(/^https:\/\/www\.skylighter\.com\/products\//);
    }
  });

  it.for(EXPECTED)('reads price and pack size of $title', (expected) => {
    const [builder] = buildFrom([nodeTitled(expected.title)]);
    expect(builder.get('title')).toBe(expected.title);
    expect(builder.get('price')).toBe(expected.price);
    expect(builder.get('quantity')).toBe(expected.quantity);
    expect(builder.get('uom')).toBe(expected.uom);
  });

  it('reads a counted unit tag as written', () => {
    const node = nodeTitled('Sodium Oxalate');
    node.tags = ['.unit-5lb. Box', 'Color'];
    const [builder] = buildFrom([node]);
    expect(builder.get('quantity')).toBe(2.27);
    expect(builder.get('uom')).toBe('kg');
  });

  it('leaves the base quantity alone when the unit tag is not a measure', () => {
    const node = nodeTitled('Sodium Borate (Borax)');
    node.tags = ['.unit-kit', 'Color'];
    const [builder] = buildFrom([node]);
    expect(builder.get('quantity')).toBe(453.59);
    expect(builder.get('uom')).toBe('g');
  });

  it('keeps chemicals, including one with a blank product type but a chemical tag', () => {
    expect(nodeTitled('Sodium Borate (Borax)')).toMatchObject({ productType: '', tags: ['Color'] });
    expect(supplier().filterProducts(nodes)).toHaveLength(nodes.length);
  });

  it.each([
    ['Tubes', ['PaperTubes']],
    ['Other Kits', ['Kits', '.unit-kit']],
    ['', []],
  ])('drops a product typed %j with tags %j', (productType, tags) => {
    const node = nodeTitled('Sodium Oxalate');
    node.productType = productType;
    node.tags = tags;
    expect(supplier().filterProducts([node])).toEqual([]);
  });
});
