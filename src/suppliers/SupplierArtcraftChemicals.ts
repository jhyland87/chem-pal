import { UOM } from '@/constants/common';
import type { ProductBuilder } from '@/utils/ProductBuilder';
import { SupplierBaseShopify, type ShopifyProductNode } from './SupplierBaseShopify';

/** Matches the "priced per gram" note on ArtCraft's precious-metal salts. */
const PER_GRAM_PATTERN = /\bper gram\b/i;

/**
 * SupplierArtcraftChemicals class that extends SupplierBaseShopify.
 *
 * @remarks
 * ArtCraft Chemicals is a US store selling photographic chemistry as plain reagents in small
 * packs. Uses the Shopify GraphQL Storefront API via their myshopify.com domain. Products with
 * several pack sizes list them as variant titles (`1 pound`, `5 pounds`); single-size products
 * state the size in the description (`250 grams`), which the base class already reads.
 *
 * @category Suppliers
 * @example
 * ```typescript
 * const supplier = new SupplierArtcraftChemicals('sodium sulfite', 10, new AbortController());
 * await supplier.execute((product) => {
 *   console.log(product.title, product.price, product.quantity, product.uom);
 *   // "Sodium Sulfite, anhy" 21.92 2.27 "kg"
 * });
 * ```
 * @source
 */
export class SupplierArtcraftChemicals extends SupplierBaseShopify implements ISupplier {
  // Name of supplier (for display purposes)
  public static readonly supplierName: string = 'ArtCraft Chemicals';

  // Base URL for HTTP(s) requests
  public static readonly baseURL: string = 'https://artcraftchemicals.com';

  // Shipping scope: the store ships to the US and Canada only.
  public static readonly shipping: ShippingRange = 'international';

  // The countries the store ships to.
  public static readonly shipsTo: CountryCode[] = ['US', 'CA'];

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
  protected static readonly apiURL: string = 'artcraftchemicals.myshopify.com';

  /**
   * Fixes the quantity for the two cases the base class misreads: products sold in several pack
   * sizes (the size is the first variant's title, and the base would fall back to the shipping
   * weight) and precious-metal salts priced per gram.
   * @param builder - The product builder to enrich
   * @param product - The raw Shopify product node
   * @returns Nothing; the builder's quantity is corrected when either case applies
   * @example
   * ```typescript
   * this.enrichBuilder(builder, product); // first variant "5 pounds"
   * // builder.get("quantity") === 2.27, builder.get("uom") === "kg"
   * ```
   * @source
   */
  protected override enrichBuilder(
    builder: ProductBuilder<Product>,
    product: ShopifyProductNode,
  ): void {
    if (this.setQuantityFromFirstVariant(builder, product)) return;
    if (PER_GRAM_PATTERN.test(product.descriptionHtml)) {
      builder.setQuantity(1, UOM.G);
    }
  }
}
