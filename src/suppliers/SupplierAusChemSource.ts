import type { ProductBuilder } from '@/utils/ProductBuilder';
import { SupplierBaseShopify, type ShopifyProductNode } from './SupplierBaseShopify';

/** Matches the `Grade` row of the spec table Aus Chem Source puts in its product descriptions. */
const GRADE_ROW_PATTERN = /<td>\s*Grade\s*<\/td>\s*<td>\s*([^<]+?)\s*<\/td>/i;

/**
 * SupplierAusChemSource class that extends SupplierBaseShopify.
 *
 * @remarks
 * Aus Chem Source is a Perth store selling technical and reagent chemicals in pouches and
 * bottles, shipped within Australia only. Uses the Shopify GraphQL Storefront API via their
 * myshopify.com domain. Prices are in AUD. Product titles carry no size; each pack size is a
 * variant titled with its packaging and size (`POUCH / 100G`). The variant weight is not the
 * pack size (it is half of it for pouches and zero for liquids), so it is never used.
 *
 * @category Suppliers
 * @example
 * ```typescript
 * const supplier = new SupplierAusChemSource('sodium molybdate', 10, new AbortController());
 * await supplier.execute((product) => {
 *   console.log(product.title, product.price, product.currencyCode, product.quantity, product.uom);
 *   // "Sodium Molybdate" 21.99 "AUD" 100 "g"
 * });
 * ```
 *
 * @see https://auschemsource.com.au/
 * @source
 */
export class SupplierAusChemSource extends SupplierBaseShopify implements ISupplier {
  // Name of supplier (for display purposes)
  public static readonly supplierName: string = 'Aus Chem Source';

  // Base URL for HTTP(s) requests
  public static readonly baseURL: string = 'https://auschemsource.com.au';

  // Shipping scope
  public static readonly shipping: ShippingRange = 'domestic';

  // The country code of the supplier.
  public static readonly country: CountryCode = 'AU';

  // The payment methods accepted by the supplier.
  public static readonly paymentMethods: PaymentMethod[] = ['mastercard', 'visa'];

  // Specific products can be refetched by id, so they can be watched for price drops.
  public static readonly supportsPriceAlerts: boolean = true;

  // Pure-search supplier: the initial search returns every field and
  // getProductData is a passthrough, so there's no per-product detail to cache.
  protected readonly skipProductDetailCache: boolean = true;

  // Shopify API URL for GraphQL queries
  protected static readonly apiURL: string = 'wqnzat-6n.myshopify.com';

  /**
   * Sets the product's quantity from its first pack-size variant and its grade from the
   * description's spec table.
   * @param builder - The product builder to enrich
   * @param product - The raw Shopify product node
   * @returns Nothing; the builder's quantity and grade are set when they can be read
   * @example
   * ```typescript
   * this.enrichBuilder(builder, product);
   * // builder.get("quantity") === 100, builder.get("uom") === "g", builder.get("grade") === "Technical"
   * ```
   * @source
   */
  protected override enrichBuilder(
    builder: ProductBuilder<Product>,
    product: ShopifyProductNode,
  ): void {
    builder.setGrade(GRADE_ROW_PATTERN.exec(product.descriptionHtml)?.[1]);
    this.setQuantityFromFirstVariant(builder, product);
  }
}
