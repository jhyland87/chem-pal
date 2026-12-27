import type { ProductBuilder } from '@/utils/ProductBuilder';
import { SupplierBaseShopify, type ShopifyProductNode } from './SupplierBaseShopify';

/**
 * SupplierStellarChemical class that extends SupplierBaseShopify.
 *
 * @remarks
 * Stellar Chemical Corp. is a US store selling technical, USP and food grade chemicals in pack
 * sizes from 500 g to 550 lb. Uses the Shopify GraphQL Storefront API via their myshopify.com
 * domain. Titles are pipe-delimited (`Name | Synonym | Grade`) and carry no size; pack sizes are
 * the variant titles, in mixed units (`500 g`, `5 lbs.`, `1 gallon`).
 *
 * @category Suppliers
 * @example
 * ```typescript
 * const supplier = new SupplierStellarChemical('sodium benzoate', 10, new AbortController());
 * await supplier.execute((product) => {
 *   console.log(product.title, product.price, product.quantity, product.uom);
 *   // "Sodium Benzoate Powder | USP Grade" 39.99 2.27 "kg"
 * });
 * ```
 * @source
 */
export class SupplierStellarChemical extends SupplierBaseShopify implements ISupplier {
  // Name of supplier (for display purposes)
  public static readonly supplierName: string = 'Stellar Chemical';

  // Base URL for HTTP(s) requests
  public static readonly baseURL: string = 'https://shop.stellarchemicalcorp.com';

  // Shipping scope: the store only ships within the US.
  public static readonly shipping: ShippingRange = 'domestic';

  // The country code of the supplier.
  public static readonly country: CountryCode = 'US';

  // The payment methods accepted by the supplier.
  public static readonly paymentMethods: PaymentMethod[] = ['mastercard', 'visa'];

  // Specific products can be refetched by id, so they can be watched for price drops.
  public static readonly supportsPriceAlerts: boolean = true;

  // Pure-search supplier: the initial search returns every field and
  // getProductData is a passthrough, so there's no per-product detail to cache.
  protected readonly skipProductDetailCache: boolean = true;

  // Shopify API URL for GraphQL queries
  protected static readonly apiURL: string = 'jwf1kp-cy.myshopify.com';

  /**
   * Sets the product's quantity from its first pack-size variant and its grade from the title
   * segment that names one (`… | USP Grade`).
   * @param builder - The product builder to enrich
   * @param product - The raw Shopify product node
   * @returns Nothing; the builder's quantity and grade are set when they can be read
   * @example
   * ```typescript
   * this.enrichBuilder(builder, product); // "Sodium Benzoate Powder | USP Grade", first variant "5 lbs."
   * // builder.get("quantity") === 2.27, builder.get("uom") === "kg", builder.get("grade") === "USP Grade"
   * ```
   * @source
   */
  protected override enrichBuilder(
    builder: ProductBuilder<Product>,
    product: ShopifyProductNode,
  ): void {
    const grade = product.title
      .split('|')
      .map((segment) => segment.trim())
      .find((segment) => /\bgrade\b/i.test(segment));
    builder.setGrade(grade);
    this.setQuantityFromFirstVariant(builder, product);
  }
}
