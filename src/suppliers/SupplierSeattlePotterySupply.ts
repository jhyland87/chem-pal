import type { ProductBuilder } from '@/utils/ProductBuilder';
import {
  SupplierBaseShopify,
  type ShopifyQueryVariables,
  type ShopifyProductNode,
  type ShopifyVariantNode,
} from './SupplierBaseShopify';

/**
 * The Shopify product types Seattle Pottery Supply files its raw chemicals under. Everything
 * else in the store (glazes, clay, tools, kilns, books) is left out.
 */
const CHEMICAL_PRODUCT_TYPES: ReadonlySet<string> = new Set([
  'Carbonates',
  'Dry Materials',
  'Other Materials',
  'Oxides',
  'Silicas',
  'Sulfates',
  'Wet Materials',
]);

/** Millilitres in a US pint, a unit the quantity parser does not know. */
const MILLILITERS_PER_PINT = 473;

/**
 * SupplierSeattlePotterySupply class that extends SupplierBaseShopify.
 *
 * @remarks
 * Seattle Pottery Supply is a US ceramics store whose raw-materials range (oxides, carbonates,
 * sulfates and other glaze chemicals) is sold by the pound. Uses the Shopify GraphQL Storefront
 * API via their myshopify.com domain. The search is restricted to the raw-material product
 * types, and pack sizes are the variant titles (`5# Bag`, `1 Pint`).
 *
 * @category Suppliers
 * @example
 * ```typescript
 * const supplier = new SupplierSeattlePotterySupply('sodium bicarbonate', 10, new AbortController());
 * await supplier.execute((product) => {
 *   console.log(product.title, product.price, product.quantity, product.uom);
 *   // "Sodium Bicarbonate" 5.2 453.59 "g"
 * });
 * ```
 * @source
 */
export class SupplierSeattlePotterySupply extends SupplierBaseShopify implements ISupplier {
  // Name of supplier (for display purposes)
  public static readonly supplierName: string = 'Seattle Pottery Supply';

  // Base URL for HTTP(s) requests
  public static readonly baseURL: string = 'https://seattlepotterysupply.com';

  // Shipping scope: the store does not ship internationally.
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
  protected static readonly apiURL: string = 'seattle-pottery-supply.myshopify.com';

  /**
   * Restricts the search to the raw-material product types on the server, so a query such as
   * "copper" isn't crowded out of the result page by glazes and tools.
   * @param query - The search term to match
   * @param limit - Maximum number of products to return
   * @returns The GraphQL variables, with the product-type restriction appended to the query
   * @example
   * ```typescript
   * this.getGraphQLVariables('copper', 200).q;
   * // "(title:*copper*) AND (product_type:'Carbonates' OR product_type:'Dry Materials' OR …)"
   * ```
   * @source
   */
  protected override getGraphQLVariables(query: string, limit: number): ShopifyQueryVariables {
    const variables = super.getGraphQLVariables(query, limit);
    const typeFilter = [...CHEMICAL_PRODUCT_TYPES]
      .map((productType) => `product_type:'${productType}'`)
      .join(' OR ');
    return { ...variables, q: `(${variables.q}) AND (${typeFilter})` };
  }

  /**
   * Keeps only raw-material products, in case the server-side restriction lets another type
   * through.
   * @param products - The fuzzy-matched Shopify product nodes
   * @returns Only the nodes with a raw-material product type
   * @example
   * ```typescript
   * this.filterProducts(nodes); // Drops a "Copper Blue" node typed "Midrange Glazes"
   * ```
   * @source
   */
  protected override filterProducts(products: ShopifyProductNode[]): ShopifyProductNode[] {
    return products.filter((product) => CHEMICAL_PRODUCT_TYPES.has(product.productType ?? ''));
  }

  /**
   * Rewrites the store's size shorthand into units the quantity parser reads: `5# Bag` is five
   * pounds, and a pint becomes millilitres.
   * @param variant - The raw Shopify variant node
   * @returns The variant title with `#` and pints converted
   * @example
   * ```typescript
   * this.variantSizeText({ title: '5# Bag' }); // "5 lb Bag"
   * this.variantSizeText({ title: '1 Pint' }); // "473 ml"
   * ```
   * @source
   */
  protected override variantSizeText(variant: ShopifyVariantNode): string {
    return variant.title
      .replace(/(\d)\s*#/, '$1 lb')
      .replace(
        /(\d+(?:\.\d+)?)\s*pints?/i,
        (_match, pints: string) => `${Number(pints) * MILLILITERS_PER_PINT} ml`,
      );
  }

  /**
   * Sets the product's quantity from its first pack-size variant. Titles carry no size and the
   * variant weight is a shipping weight.
   * @param builder - The product builder to enrich
   * @param product - The raw Shopify product node
   * @returns Nothing; the builder's quantity is set when the variant title can be read
   * @example
   * ```typescript
   * this.enrichBuilder(builder, product); // first variant "1# Bag"
   * // builder.get("quantity") === 453.59, builder.get("uom") === "g"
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
