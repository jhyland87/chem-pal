// ProductBuilder must load before SupplierBase to avoid the module-init cycle.
import '@/utils/ProductBuilder';
import { CURRENCY_SYMBOL_MAP } from '@/constants/currency';
import type { ProductBuilder } from '@/utils/ProductBuilder';
import { describe, expect, it, vi } from 'vitest';
import searchResponse from '../__fixtures__/seattlepotterysupply/search.json';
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

const { SupplierSeattlePotterySupply } = await import('@/suppliers/SupplierSeattlePotterySupply');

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
  new SupplierSeattlePotterySupply('sodium', 5, new AbortController()) as unknown as Internals;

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
  { title: 'Sodium Bicarbonate', price: 5.2, quantity: 453.59, uom: 'g' },
  { title: 'Sodium Nitrate', price: 5.68, quantity: 453.59, uom: 'g' },
  { title: 'Sodium Silicate', price: 8, quantity: 473, uom: 'ml' },
];

describe('SupplierSeattlePotterySupply', () => {
  it('builds a product for every search result, priced in USD', () => {
    const builders = buildFrom(nodes);
    expect(builders).toHaveLength(nodes.length);
    for (const builder of builders) {
      expect(builder.get('supplier')).toBe('Seattle Pottery Supply');
      expect(builder.get('currencyCode')).toBe('USD');
      expect(builder.get('currencySymbol')).toBe(CURRENCY_SYMBOL_MAP.USD);
      expect(builder.get('url')).toMatch(/^https:\/\/seattlepotterysupply\.com\/products\//);
    }
  });

  it.for(EXPECTED)('reads price and pack size of $title', (expected) => {
    const [builder] = buildFrom([nodeTitled(expected.title)]);
    expect(builder.get('title')).toBe(expected.title);
    expect(builder.get('price')).toBe(expected.price);
    expect(builder.get('quantity')).toBe(expected.quantity);
    expect(builder.get('uom')).toBe(expected.uom);
  });

  it('reads "#" bag sizes as pounds for every variant', () => {
    const node = nodeTitled('Sodium Bicarbonate');
    expect(node.variants.edges.map((edge) => edge.node.title)).toEqual([
      '1# Bag',
      '5# Bag',
      '10# Bag',
      '25# Bag',
      '50# Bag',
    ]);
    const [builder] = buildFrom([node]);
    expect(builder.get('variants')).toMatchObject([
      { quantity: 453.59, uom: 'g', price: 5.2 },
      { quantity: 2.27, uom: 'kg', price: 15.32 },
      { quantity: 4.54, uom: 'kg', price: 24.96 },
      { quantity: 11.34, uom: 'kg', price: 50.61 },
      { quantity: 22.68, uom: 'kg', price: 80.3 },
    ]);
  });

  it('reads pint, quart and gallon variants as volumes', () => {
    const [builder] = buildFrom([nodeTitled('Sodium Silicate')]);
    expect(builder.get('variants')).toMatchObject([
      { quantity: 473, uom: 'ml', price: 8 },
      { quantity: 946.35, uom: 'ml', price: 14 },
      { quantity: 3.79, uom: 'l', price: 33.5 },
    ]);
  });

  it('restricts the search to the raw-material product types', () => {
    expect(supplier().getGraphQLVariables('sodium', 200)).toEqual({
      q:
        "(title:*sodium*) AND (product_type:'Carbonates' OR product_type:'Dry Materials' OR " +
        "product_type:'Other Materials' OR product_type:'Oxides' OR product_type:'Silicas' OR " +
        "product_type:'Sulfates' OR product_type:'Wet Materials')",
      n: 200,
      cursor: null,
    });
  });

  it('keeps every raw-material product in the fixture', () => {
    expect(supplier().filterProducts(nodes)).toHaveLength(nodes.length);
  });

  it.each(['Midrange Glazes', 'Tools', 'Books', ''])('drops a product typed %j', (productType) => {
    const node = nodeTitled('Sodium Bicarbonate');
    node.productType = productType;
    expect(supplier().filterProducts([node])).toEqual([]);
  });
});
