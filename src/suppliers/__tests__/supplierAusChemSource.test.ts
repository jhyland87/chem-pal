// ProductBuilder must load before SupplierBase to avoid the module-init cycle.
import '@/utils/ProductBuilder';
import type { ProductBuilder } from '@/utils/ProductBuilder';
import { describe, expect, it, vi } from 'vitest';
import searchResponse from '../__fixtures__/auschemsource/search.json';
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

const { SupplierAusChemSource } = await import('@/suppliers/SupplierAusChemSource');

const nodes = searchResponse.data.products.edges.map(
  (edge) => edge.node,
) as unknown as ShopifyProductNode[];

/** Runs the supplier's (protected) search-result parser over raw Shopify nodes. */
const buildFrom = (input: ShopifyProductNode[]): ProductBuilder<Product>[] => {
  const supplier = new SupplierAusChemSource('sodium', 5, new AbortController());
  return (
    supplier as unknown as {
      initProductBuilders: (n: ShopifyProductNode[]) => ProductBuilder<Product>[];
    }
  ).initProductBuilders(input);
};

/** A fixture node by handle, cloned so a test can mutate it. */
const nodeWithHandle = (handle: string): ShopifyProductNode => {
  const node = nodes.find((candidate) => candidate.handle === handle);
  if (!node) throw new Error(`fixture is missing ${handle}`);
  return structuredClone(node);
};

describe('SupplierAusChemSource', () => {
  it('builds a product for every search result, priced in AUD', () => {
    const builders = buildFrom(nodes);
    expect(builders).toHaveLength(3);
    for (const builder of builders) {
      expect(builder.get('supplier')).toBe('Aus Chem Source');
      expect(builder.get('currencyCode')).toBe('AUD');
      expect(builder.get('url')).toMatch(/^https:\/\/auschemsource\.com\.au\/products\//);
    }
  });

  it('reads title, price, CAS, grade and pack size from the listing', () => {
    const [builder] = buildFrom([nodeWithHandle('sodium-molybdate')]);
    expect(builder.get('title')).toBe('Sodium Molybdate');
    expect(builder.get('price')).toBe(21.99);
    expect(builder.get('cas')).toBe('10102-40-6');
    expect(builder.get('grade')).toBe('Technical');
    expect(builder.get('quantity')).toBe(100);
    expect(builder.get('uom')).toBe('g');
  });

  it('takes a liquid pack size from the variant title, not the zero variant weight', () => {
    const node = nodeWithHandle('acetone');
    expect(node.variants.edges[0].node.weight).toBe(0);
    const [builder] = buildFrom([node]);
    expect(builder.get('quantity')).toBe(500);
    expect(builder.get('uom')).toBe('ml');
  });

  it('lists every pack size as a variant with its own quantity and price', () => {
    const [builder] = buildFrom([nodeWithHandle('acetone')]);
    expect(builder.get('variants')).toMatchObject([
      { title: 'HDPE Plastic / 500ML', quantity: 500, uom: 'ml', price: 25 },
      { title: 'HDPE Plastic / 1L', quantity: 1, uom: 'l', price: 26.5 },
      { title: 'HDPE Plastic / 4L', quantity: 4, uom: 'l', price: 45 },
      { title: 'Amber Glass / 500ML', quantity: 500, uom: 'ml', price: 32.5 },
      { title: 'Amber Glass / 1L', quantity: 1, uom: 'l', price: 57.5 },
    ]);
  });

  it('leaves grade unset when the description has no grade row', () => {
    const node = nodeWithHandle('sodium-molybdate');
    node.descriptionHtml = '<p>Sodium molybdate.</p>';
    const [builder] = buildFrom([node]);
    expect(builder.get('grade')).toBeUndefined();
  });
});
