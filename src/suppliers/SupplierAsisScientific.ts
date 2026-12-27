import {
  SupplierBaseWoocommerce,
  type WooCommerceSearchResponseItem,
} from './SupplierBaseWoocommerce';

/**
 * Supplier class for ASIS Scientific, an Australian laboratory supplier using the WooCommerce
 * platform.
 *
 * @remarks
 * ASIS Scientific resells reagents from Chem-Supply, Ajax, Merck and others, each pack size as
 * its own product. Prices are in AUD. Much of the catalog is quote-only; the base class drops
 * those (they are not purchasable), leaving the products that can be bought online. The size is
 * usually at the end of the name (`Sodium Metabisulfite 500 g`) and always at the end of the SKU
 * (`AC-S133280-500G`), so the SKU is offered as a fallback. Uses the WooCommerce Store API.
 *
 * @category Suppliers
 * @example
 * ```typescript
 * const supplier = new SupplierAsisScientific('sodium metabisulfite', 10, new AbortController());
 * await supplier.execute((product) => {
 *   console.log(product.title, product.currencyCode, product.quantity, product.uom);
 *   // "Sodium Metabisulfite 500 g" "AUD" 500 "g"
 * });
 * ```
 *
 * @see https://asisscientific.com.au/
 * @see https://asisscientific.com.au/wp-json/wc/store/v1/products
 * @source
 */
export class SupplierAsisScientific extends SupplierBaseWoocommerce implements ISupplier {
  // Name of supplier (for display purposes)
  public static readonly supplierName: string = 'ASIS Scientific';

  // The base URL for the supplier's website.
  public static readonly baseURL: string = 'https://asisscientific.com.au';

  // Shipping scope for ASIS Scientific
  public static readonly shipping: ShippingRange = 'domestic';

  // The country code of the supplier.
  public static readonly country: CountryCode = 'AU';

  // The payment methods accepted by the supplier.
  public static readonly paymentMethods: PaymentMethod[] = ['mastercard', 'visa'];

  // Specific products can be refetched by id, so they can be watched for price drops.
  public static readonly supportsPriceAlerts: boolean = true;

  /**
   * Offers the SKU as a quantity source, since it always ends with the pack size even when the
   * product name doesn't state one.
   * @param item - The raw WooCommerce search response item
   * @returns The SKU, when the product has one
   * @example
   * ```typescript
   * this.getAdditionalQuantityStrings({ sku: 'MER-H9269-100ML' }); // ["MER-H9269-100ML"]
   * ```
   * @source
   */
  protected override getAdditionalQuantityStrings(item: WooCommerceSearchResponseItem): string[] {
    return item.sku ? [item.sku] : [];
  }
}
