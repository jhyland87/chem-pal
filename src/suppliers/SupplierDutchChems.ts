import { SupplierBaseWoocommerce } from './SupplierBaseWoocommerce';

/**
 * Supplier class for DutchChems, a Dutch chemical supplier using the WooCommerce platform.
 *
 * @remarks
 * DutchChems sells solvents, salts and other chemicals to private buyers, each pack size as its
 * own product with the size at the end of the name (`Sodium bicarbonate (1.0 kg)`), which the
 * base class reads the quantity from. Prices are in EUR. The store runs three language sites on
 * one catalog; this uses the English one (`dutchchems.com`) so English queries match, where the
 * Dutch site (`dutchchems.nl`) only matches Dutch names. Uses the WooCommerce Store API.
 *
 * @category Suppliers
 * @example
 * ```typescript
 * const supplier = new SupplierDutchChems('sodium bicarbonate', 10, new AbortController());
 * for await (const product of supplier) {
 *   console.log(product.title, product.price, product.currencyCode, product.quantity, product.uom);
 *   // "Sodium bicarbonate (1.0 kg)" 9.95 "EUR" 1 "kg"
 * }
 * ```
 *
 * @see https://www.dutchchems.com/
 * @see https://www.dutchchems.com/wp-json/wc/store/v1/products
 * @source
 */
export class SupplierDutchChems extends SupplierBaseWoocommerce implements ISupplier {
  // Name of supplier (for display purposes)
  public static readonly supplierName: string = 'DutchChems';

  // The base URL for the supplier's website.
  public static readonly baseURL: string = 'https://www.dutchchems.com';

  // Shipping scope for DutchChems
  public static readonly shipping: ShippingRange = 'international';

  // The country code of the supplier.
  public static readonly country: CountryCode = 'NL';

  // The payment methods accepted by the supplier.
  public static readonly paymentMethods: PaymentMethod[] = ['mastercard', 'visa'];

  // Specific products can be refetched by id, so they can be watched for price drops.
  public static readonly supportsPriceAlerts: boolean = true;
}
