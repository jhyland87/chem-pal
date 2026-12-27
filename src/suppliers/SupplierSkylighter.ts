import { parseQuantity, toMetricQuantity } from '@/helpers/quantity';
import type { ProductBuilder } from '@/utils/ProductBuilder';
import { SupplierBaseShopify, type ShopifyProductNode } from './SupplierBaseShopify';

/** The Shopify product type Skylighter files most of its chemicals under. */
const CHEMICAL_PRODUCT_TYPE = 'Chemicals';

/** Tags that mark a chemical even when its product type is blank. */
const CHEMICAL_TAGS: ReadonlySet<string> = new Set([
  'Binders',
  'Chemicals',
  'Color',
  'Fuels',
  'Metals',
  'Oxidizers',
]);

/** Prefix of the tag naming the unit a product is sold by, e.g. `.unit-lb` or `.unit-5lb. Box`. */
const UNIT_TAG_PREFIX = '.unit-';

/**
 * SupplierSkylighter class that extends SupplierBaseShopify.
 *
 * @remarks
 * Skylighter is a US pyrotechnics store selling oxidizers, fuels, metal powders and colorants,
 * mostly by the pound. Uses the Shopify GraphQL Storefront API via their myshopify.com domain.
 * The store also sells tubes, fuse, tools, kits and books, which are filtered out by product
 * type and tag.
 *
 * @category Suppliers
 * @example
 * ```typescript
 * const supplier = new SupplierSkylighter('sodium oxalate', 10, new AbortController());
 * await supplier.execute((product) => {
 *   console.log(product.title, product.price, product.quantity, product.uom);
 *   // "Sodium Oxalate" 17.04 453.59 "g"
 * });
 * ```
 * @source
 */
export class SupplierSkylighter extends SupplierBaseShopify implements ISupplier {
  // Name of supplier (for display purposes)
  public static readonly supplierName: string = 'Skylighter';

  // Base URL for HTTP(s) requests
  public static readonly baseURL: string = 'https://www.skylighter.com';

  // Shipping scope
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
  protected static readonly apiURL: string = 'sky-lighter.myshopify.com';

  /**
   * Keeps only chemicals: products typed `Chemicals`, or carrying a chemical tag (some chemicals
   * have a blank product type).
   * @param products - The fuzzy-matched Shopify product nodes
   * @returns Only the nodes that are chemicals
   * @example
   * ```typescript
   * this.filterProducts(nodes); // Drops a "Sodium Vapor Fuse Kit" node typed "Other Kits"
   * ```
   * @source
   */
  protected override filterProducts(products: ShopifyProductNode[]): ShopifyProductNode[] {
    return products.filter(
      (product) =>
        product.productType === CHEMICAL_PRODUCT_TYPE ||
        product.tags?.some((tag) => CHEMICAL_TAGS.has(tag)),
    );
  }

  /**
   * Sets the quantity from the product's unit tag when the title names no size. Most chemicals
   * are tagged `.unit-lb` (sold by the pound), and without it the base class would read a
   * quantity out of the description's formulas or fall back to the shipping weight.
   * @param builder - The product builder to enrich
   * @param product - The raw Shopify product node
   * @returns Nothing; the builder's quantity is set when the unit tag can be read
   * @example
   * ```typescript
   * this.enrichBuilder(builder, product); // title "Sodium Oxalate", tags [".unit-lb"]
   * // builder.get("quantity") === 453.59, builder.get("uom") === "g"
   * ```
   * @source
   */
  protected override enrichBuilder(
    builder: ProductBuilder<Product>,
    product: ShopifyProductNode,
  ): void {
    // A size in the title ("Sodium Silicate, 1 quart") is already what the base class used.
    if (parseQuantity(product.title)) return;

    const unit = product.tags
      ?.find((tag) => tag.startsWith(UNIT_TAG_PREFIX))
      ?.slice(UNIT_TAG_PREFIX.length);
    if (!unit) return;

    // A bare unit ("lb") means one of it; a counted one ("5lb. Box") parses as written.
    const packSize = parseQuantity(/^\d/.test(unit) ? unit : `1 ${unit}`);
    if (!packSize) return;
    const metric = toMetricQuantity(packSize);
    builder.setQuantity(metric.quantity, metric.uom);
  }
}
