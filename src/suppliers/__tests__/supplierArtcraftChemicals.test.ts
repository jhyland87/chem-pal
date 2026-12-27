// ProductBuilder must load before SupplierBase to avoid the module-init cycle.
import '@/utils/ProductBuilder';
import { CURRENCY_SYMBOL_MAP } from '@/constants/currency';
import type { ProductBuilder } from '@/utils/ProductBuilder';
import { describe, expect, it, vi } from 'vitest';
import searchResponse from '../__fixtures__/artcraftchemicals/search.json';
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

const { SupplierArtcraftChemicals } = await import('@/suppliers/SupplierArtcraftChemicals');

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
  new SupplierArtcraftChemicals('sodium', 5, new AbortController()) as unknown as Internals;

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
  { title: 'Sodium Hydroxide (Part#: 1759)', price: 9.95, quantity: 453.59, uom: 'g' },
  { title: 'Sodium Bromide (Part#: 1360)', price: 22.95, quantity: 250, uom: 'g' },
  { title: 'Na2 Sodium Platinum (#PT320)', price: 41.74, quantity: 1, uom: 'g' },
  { title: 'Sodium Thiosulfate penta', price: 7.64, quantity: 453.59, uom: 'g' },
  { title: 'Sodium Sulfite, anhy', price: 21.92, quantity: 2.27, uom: 'kg' },
];

describe('SupplierArtcraftChemicals', () => {
  it('builds a product for every search result, priced in USD', () => {
    const builders = buildFrom(nodes);
    expect(builders).toHaveLength(nodes.length);
    for (const builder of builders) {
      expect(builder.get('supplier')).toBe('ArtCraft Chemicals');
      expect(builder.get('currencyCode')).toBe('USD');
      expect(builder.get('currencySymbol')).toBe(CURRENCY_SYMBOL_MAP.USD);
      expect(builder.get('url')).toMatch(/^https:\/\/artcraftchemicals\.com\/products\//);
    }
  });

  it.for(EXPECTED)('reads price and pack size of $title', (expected) => {
    const [builder] = buildFrom([nodeTitled(expected.title)]);
    expect(builder.get('title')).toBe(expected.title);
    expect(builder.get('price')).toBe(expected.price);
    expect(builder.get('quantity')).toBe(expected.quantity);
    expect(builder.get('uom')).toBe(expected.uom);
  });

  it("takes a multi-size product's quantity from its first variant, not the shipping weight", () => {
    const node = nodeTitled('Sodium Sulfite, anhy');
    expect(node.variants.edges[0].node).toMatchObject({ title: '5 pounds', weight: 6 });
    const [builder] = buildFrom([node]);
    expect(builder.get('quantity')).toBe(2.27);
    expect(builder.get('uom')).toBe('kg');
  });

  it('lists every pack size as a variant with its own quantity and price', () => {
    const [builder] = buildFrom([nodeTitled('Sodium Thiosulfate penta')]);
    expect(builder.get('variants')).toMatchObject([
      { quantity: 453.59, uom: 'g', price: 7.64 },
      { quantity: 2.27, uom: 'kg', price: 21.95 },
      { quantity: 8.62, uom: 'kg', price: 62.65 },
    ]);
  });

  it('keeps the description size when the product is not priced per gram', () => {
    const node = nodeTitled('Na2 Sodium Platinum (#PT320)');
    node.descriptionHtml = '<p>5 grams</p>';
    const [builder] = buildFrom([node]);
    expect(builder.get('quantity')).toBe(5);
    expect(builder.get('uom')).toBe('g');
  });
});
