import { SupplierBaseWoocommerce } from './SupplierBaseWoocommerce';

/**
 * Supplier class for CQ Concepts, a US chemical supplier using the WooCommerce platform.
 *
 * @remarks
 * CQ Concepts sells common industrial and hobby chemicals, each pack size as its own product
 * with the size at the end of the name (`Sodium Carbonate- 25 lbs`), which the base class reads
 * the quantity from. Uses the WooCommerce Store API.
 *
 * @category Suppliers
 * @example
 * ```typescript
 * const supplier = new SupplierCqConcepts('trisodium phosphate', 10, new AbortController());
 * for await (const product of supplier) {
 *   console.log(product.title, product.price, product.quantity, product.uom);
 *   // "Trisodium Phosphate- 1 lb" 5.36 453.59 "g"
 * }
 * ```
 *
 * @see https://cqconcepts.com/
 * @see https://cqconcepts.com/wp-json/wc/store/v1/products
 * @source
 */
export class SupplierCqConcepts extends SupplierBaseWoocommerce implements ISupplier {
  // Name of supplier (for display purposes)
  public static readonly supplierName: string = 'CQ Concepts';

  // The base URL for the supplier's website.
  public static readonly baseURL: string = 'https://cqconcepts.com';

  // Shipping scope for CQ Concepts
  public static readonly shipping: ShippingRange = 'domestic';

  // The country code of the supplier.
  public static readonly country: CountryCode = 'US';

  // The payment methods accepted by the supplier.
  public static readonly paymentMethods: PaymentMethod[] = ['mastercard', 'visa'];

  // Specific products can be refetched by id, so they can be watched for price drops.
  public static readonly supportsPriceAlerts: boolean = true;
}
