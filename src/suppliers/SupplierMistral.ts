import type { ProductBuilder } from '@/utils/ProductBuilder';
import { SupplierBaseShopify, type ShopifyProductNode } from './SupplierBaseShopify';

/**
 * SupplierMistral class that extends SupplierBaseShopify.
 *
 * @remarks
 * Mistral Industrial Chemicals is a Northern Ireland store selling technical and cosmetic grade
 * chemicals in pack sizes from 100 g to pallets. Uses the Shopify GraphQL Storefront API via
 * their myshopify.com domain. Prices are in GBP. Titles carry no size; pack sizes are the
 * variant titles (`500g`, `1kg`, `4x5Kg`).
 *
 * @category Suppliers
 * @example
 * ```typescript
 * const supplier = new SupplierMistral('sodium benzoate', 10, new AbortController());
 * await supplier.execute((product) => {
 *   console.log(product.title, product.price, product.currencyCode, product.quantity, product.uom);
 *   // "Sodium Benzoate" 9.99 "GBP" 500 "g"
 * });
 * ```
 * @source
 */
export class SupplierMistral extends SupplierBaseShopify implements ISupplier {
  // Name of supplier (for display purposes)
  public static readonly supplierName: string = 'Mistral';

  // Base URL for HTTP(s) requests
  public static readonly baseURL: string = 'https://mistralni.co.uk';

  // Shipping scope: the store ships to the UK, Ireland and the Isle of Man only.
  public static readonly shipping: ShippingRange = 'international';

  // The countries the store ships to.
  public static readonly shipsTo: CountryCode[] = ['GB', 'IE', 'IM'];

  // The country code of the supplier.
  public static readonly country: CountryCode = 'GB';

  // The payment methods accepted by the supplier.
  public static readonly paymentMethods: PaymentMethod[] = ['mastercard', 'visa'];

  // Specific products can be refetched by id, so they can be watched for price drops.
  public static readonly supportsPriceAlerts: boolean = true;

  // Pure-search supplier: the initial search returns every field and
  // getProductData is a passthrough, so there's no per-product detail to cache.
  protected readonly skipProductDetailCache: boolean = true;

  // Shopify API URL for GraphQL queries
  protected static readonly apiURL: string = 'mistral-2.myshopify.com';

  /**
   * Sets the product's quantity from its first pack-size variant. Titles carry no size and the
   * variant weight is a shipping weight.
   * @param builder - The product builder to enrich
   * @param product - The raw Shopify product node
   * @returns Nothing; the builder's quantity is set when the variant title can be read
   * @example
   * ```typescript
   * this.enrichBuilder(builder, product); // first variant "500g"
   * // builder.get("quantity") === 500, builder.get("uom") === "g"
   * ```
   * @source
   */
  protected override enrichBuilder(
    builder: ProductBuilder<Product>,
    product: ShopifyProductNode,
  ): void {
    this.setQuantityFromFirstVariant(builder, product);
  }
}
