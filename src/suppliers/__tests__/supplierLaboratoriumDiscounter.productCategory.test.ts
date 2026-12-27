// ProductBuilder must load before SupplierBase to avoid the module-init cycle.
import '@/utils/ProductBuilder';
import { describe, expect, it } from 'vitest';
import { ProductCategory } from '../SupplierLaboratoriumDiscounter';

describe('ProductCategory', () => {
  it('maps every category to a distinct numeric id', () => {
    const ids = Object.values(ProductCategory).filter((v) => typeof v === 'number');

    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('exposes the chemicals A-Z root', () => {
    expect(ProductCategory.CHEMICALS_AZ).toBe(9319959);
  });
});
