// ProductBuilder must load before SupplierBase to avoid the module-init cycle.
import '@/utils/ProductBuilder';
import { CURRENCY_SYMBOL_MAP } from '@/constants/currency';
import type { ProductBuilder } from '@/utils/ProductBuilder';
import { describe, expect, it, vi } from 'vitest';
import searchResponse from '../__fixtures__/chemicalshop/search.json';
import type { ShopifyProductNode } from '@/suppliers/SupplierBaseShopify';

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

const { SupplierChemicalShop } = await import('@/suppliers/SupplierChemicalShop');

const nodes = searchResponse.data.products.edges.map(
  (edge) => edge.node,
) as unknown as ShopifyProductNode[];

/** Runs the supplier's (protected) search-result parser over raw Shopify nodes. */
const buildFrom = (input: ShopifyProductNode[]): ProductBuilder<Product>[] => {
  const supplier = new SupplierChemicalShop('sodium', 5, new AbortController());
  return (
    supplier as unknown as {
      initProductBuilders: (n: ShopifyProductNode[]) => ProductBuilder<Product>[];
    }
  ).initProductBuilders(input);
};

/** The fixture's Sodium Citrate node, cloned so a test can mutate it. */
const sodiumCitrate = (): ShopifyProductNode => {
  const node = nodes.find((candidate) => candidate.handle === 'sodium-citrate');
  if (!node) throw new Error('fixture is missing sodium-citrate');
  return structuredClone(node);
};

describe('SupplierChemicalShop', () => {
  it('has the fixture shape the tests rely on', () => {
    expect(nodes).toHaveLength(4);
    expect(sodiumCitrate().variants.edges.map((edge) => edge.node.title)).toEqual([
      '100 gram',
      '1 kg',
      '10 kg',
      '100 kg',
    ]);
  });

  it('builds a product for every search result, priced in AUD', () => {
    const builders = buildFrom(nodes);
    expect(builders).toHaveLength(nodes.length);
    for (const builder of builders) {
      expect(builder.get('supplier')).toBe('ChemicalShop');
      expect(builder.get('currencyCode')).toBe('AUD');
      expect(builder.get('currencySymbol')).toBe(CURRENCY_SYMBOL_MAP.AUD);
      expect(builder.get('url')).toMatch(/^https:\/\/www\.chemicalshop\.com\.au\/products\//);
    }
  });

  it('reads title, price, CAS and grade from the listing', () => {
    const [builder] = buildFrom([sodiumCitrate()]);
    expect(builder.get('title')).toBe('Sodium Citrate');
    expect(builder.get('price')).toBe(10);
    expect(builder.get('cas')).toBe('68-04-2');
    expect(builder.get('grade')).toBe('Food Grade');
  });

  it.each(nodes.map((node) => [node.title, node] as const))(
    'takes the quantity of %s from the first pack size, not the description',
    (_title, node) => {
      const [builder] = buildFrom([node]);
      expect(builder.get('quantity')).toBe(100);
      expect(builder.get('uom')).toBe('g');
    },
  );

  it('lists every pack size as a variant with its own quantity and price', () => {
    const [builder] = buildFrom([sodiumCitrate()]);
    expect(builder.get('variants')).toMatchObject([
      { quantity: 100, uom: 'g', price: 10 },
      { quantity: 1, uom: 'kg', price: 30 },
      { quantity: 10, uom: 'kg', price: 150 },
      { quantity: 100, uom: 'kg', price: 950 },
    ]);
  });

  it('leaves the base quantity alone when the first variant has no pack size', () => {
    const node = sodiumCitrate();
    node.title = 'Sodium Citrate 250g';
    node.variants.edges[0].node.title = 'Default Title';
    const [builder] = buildFrom([node]);
    expect(builder.get('quantity')).toBe(250);
    expect(builder.get('uom')).toBe('g');
  });

  it('leaves grade unset when the description has no purity grade line', () => {
    const node = sodiumCitrate();
    node.descriptionHtml = '<p>Sodium citrate powder.</p>';
    const [builder] = buildFrom([node]);
    expect(builder.get('grade')).toBeUndefined();
  });
});
