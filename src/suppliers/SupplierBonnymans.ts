import type { ProductBuilder } from '@/utils/ProductBuilder';
import { SupplierBaseWix, type ProductObject } from './SupplierBaseWix';

/**
 * SupplierBonnymans class that extends SupplierBaseWix.
 *
 * @remarks
 * Bonnymans is a UK supplier of cleaning and technical grade chemicals (hydroxides, acids,
 * alcohols, glycols), delivered to the UK mainland only. Prices are in GBP. Each pack size is a
 * `Size` option with its own price; sizes sold on application are listed at zero and left out.
 * Some products need a UK precursor declaration at checkout.
 *
 * @category Suppliers
 * @example
 * ```typescript
 * const supplier = new SupplierBonnymans('sodium metasilicate', 10, new AbortController());
 * await supplier.execute((product) => {
 *   console.log(product.title, product.price, product.currencyCode, product.quantity, product.uom);
 *   // "Sodium Metasilicate Pentahydrate, Metso 520" 9.5 "GBP" 1 "kg"
 * });
 * ```
 *
 * @see https://www.bonnymans.co.uk/
 * @source
 */
export class SupplierBonnymans extends SupplierBaseWix implements ISupplier {
  // Name of supplier (for display purposes)
  public static readonly supplierName: string = 'Bonnymans';

  // Base URL for HTTP(s) requests
  public static readonly baseURL: string = 'https://www.bonnymans.co.uk';

  // Shipping scope for Bonnymans
  public static readonly shipping: ShippingRange = 'domestic';

  // The country code of the supplier.
  public static readonly country: CountryCode = 'GB';

  // The payment methods accepted by the supplier.
  public static readonly paymentMethods: PaymentMethod[] = ['mastercard', 'visa'];

  // Specific products can be refetched by id, so they can be watched for price drops.
  public static readonly supportsPriceAlerts: boolean = true;

  // Pure-search supplier: the initial search returns every field and
  // getProductData is a passthrough, so there's no per-product detail to cache.
  protected readonly skipProductDetailCache: boolean = true;

  /**
   * Builds the products, then drops pack sizes priced at zero, which Bonnymans sells on
   * application only.
   * @param results - Array of Wix product objects from search results
   * @returns Product builders whose variants all carry a real price
   * @example
   * ```typescript
   * const [builder] = this.initProductBuilders(results);
   * builder.get('variants'); // [{ quantity: 1, uom: 'l', price: 6.5 }, …] with no zero-priced size
   * ```
   * @source
   */
  protected override initProductBuilders(results: ProductObject[]): ProductBuilder<Product>[] {
    const builders = super.initProductBuilders(results);
    for (const builder of builders) {
      const variants = builder.get('variants');
      if (!Array.isArray(variants)) continue;
      builder.setVariants(variants.filter((variant) => Number(variant.price) > 0));
    }
    return builders;
  }
}
