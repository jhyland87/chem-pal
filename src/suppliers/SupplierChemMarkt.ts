import { SupplierBaseShopify } from './SupplierBaseShopify';

/**
 * SupplierChemMarkt class that extends SupplierBaseShopify.
 *
 * @remarks
 * ChemMarkt.de is a German-language store, run from Poland, that resells reagents from Warchem,
 * Chempur, Biomus and BioLaboratorium to private buyers across Europe. Uses the Shopify GraphQL
 * Storefront API via their myshopify.com domain. Prices are in EUR. Product titles are mostly
 * German (`Natriumnitrat 1kg BIOLABORATORIUM`) and end with the pack size and brand, so the
 * base class reads the quantity from the title.
 *
 * @category Suppliers
 * @example
 * ```typescript
 * const supplier = new SupplierChemMarkt('natriumnitrat', 10, new AbortController());
 * for await (const product of supplier) {
 *   console.log(product.title, product.price, product.currencyCode, product.quantity, product.uom);
 *   // "Natriumnitrat 1kg BIOLABORATORIUM" 7.99 "EUR" 1 "kg"
 * }
 * ```
 * @source
 */
export class SupplierChemMarkt extends SupplierBaseShopify implements ISupplier {
  // Name of supplier (for display purposes)
  public static readonly supplierName: string = 'ChemMarkt';

  // Base URL for HTTP(s) requests
  public static readonly baseURL: string = 'https://chemmarkt.de';

  // Shipping scope
  public static readonly shipping: ShippingRange = 'international';

  // The country code of the supplier.
  public static readonly country: CountryCode = 'PL';

  // The payment methods accepted by the supplier.
  public static readonly paymentMethods: PaymentMethod[] = ['mastercard', 'visa'];

  // Specific products can be refetched by id, so they can be watched for price drops.
  public static readonly supportsPriceAlerts: boolean = true;

  // Pure-search supplier: the initial search returns every field and
  // getProductData is a passthrough, so there's no per-product detail to cache.
  protected readonly skipProductDetailCache: boolean = true;

  // Shopify API URL for GraphQL queries
  protected static readonly apiURL: string = 'bumbum-io.myshopify.com';
}
