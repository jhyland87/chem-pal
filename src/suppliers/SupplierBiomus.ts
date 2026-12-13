import { SupplierBaseWoocommerce } from './SupplierBaseWoocommerce';

/**
 * Supplier class for Biomus, a Polish chemical supplier using the WooCommerce platform.
 *
 * @remarks
 * Biomus sells basic reagents and raw materials, each pack size as its own product with the
 * size at the end of the name (`Sodium hydroxide. Wodorotlenek sodu 500g`), which the base class
 * reads the quantity from. Prices are in PLN. The shop is on the `sklep.` subdomain and serves
 * Polish and English catalogs with separate product ids; `lang=en` selects the English one, so
 * English queries match, and must accompany by-id fetches too. Uses the WooCommerce Store API.
 *
 * @category Suppliers
 * @example
 * ```typescript
 * const supplier = new SupplierBiomus('sodium hydroxide', 10, new AbortController());
 * for await (const product of supplier) {
 *   console.log(product.title, product.price, product.currencyCode, product.quantity, product.uom);
 *   // "Sodium hydroxide. Wodorotlenek sodu 500g" 19.9 "PLN" 500 "g"
 * }
 * ```
 *
 * @see https://sklep.biomus.eu/en/
 * @see https://sklep.biomus.eu/wp-json/wc/store/v1/products?lang=en
 * @source
 */
export class SupplierBiomus extends SupplierBaseWoocommerce implements ISupplier {
  // Name of supplier (for display purposes)
  public static readonly supplierName: string = 'Biomus';

  // The base URL for the supplier's website.
  public static readonly baseURL: string = 'https://sklep.biomus.eu';

  // Shipping scope for Biomus
  public static readonly shipping: ShippingRange = 'domestic';

  // The country code of the supplier.
  public static readonly country: CountryCode = 'PL';

  // The payment methods accepted by the supplier.
  public static readonly paymentMethods: PaymentMethod[] = ['mastercard', 'visa'];

  // Specific products can be refetched by id, so they can be watched for price drops.
  public static readonly supportsPriceAlerts: boolean = true;

  // Selects the English catalog on searches and by-id fetches alike.
  protected override readonly storeApiParams: Record<string, string> = { lang: 'en' };
}
