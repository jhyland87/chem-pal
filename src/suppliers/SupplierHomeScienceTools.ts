import { assertProductAvailable, assertResponseFormat } from '@/helpers/supplierErrors';
import { AVAILABILITY, UOM } from '@/constants/common';
import type { ProductLookup, ProductRef } from '@/helpers/productRef';
import { parseQuantity, toMetricQuantity } from '@/helpers/quantity';
import { decodeHTMLEntities, mapDefined } from '@/helpers/utils';
import { ProductBuilder } from '@/utils/ProductBuilder';
import { SupplierBase } from './SupplierBase';
import * as v from 'valibot';

/**
 * One product in a Home Science Tools search response. The search service returns every value
 * as a string, numbers included.
 */
export interface HomeScienceToolsItem {
  /** The store's product id, e.g. "14843". */
  uid: string;
  /** The stock-keeping unit, e.g. "CH-NACL". */
  sku: string;
  /** Product name, ending in the pack size, e.g. "Sodium Chloride, 30 g". */
  name: string;
  /** Price in USD, e.g. "4.5". */
  price: string;
  /** Product page path, e.g. "/product/sodium-chloride/". */
  url: string;
  /** Top-level category, e.g. "Chemistry". */
  category?: string;
  /** "1" when the product is in stock. */
  ss_in_stock?: string;
  /** One-paragraph product summary, entity-encoded. */
  custom_short_description?: string;
  /** Small product image URL. */
  thumbnailImageUrl?: string;
  /** Average review score, e.g. "4.96". */
  rating?: string;
  /** Number of reviews, e.g. "49". */
  ratingCount?: string;
}

/** A Home Science Tools search response. */
export interface HomeScienceToolsSearchResponse {
  /** The products on this page of results. */
  results: HomeScienceToolsItem[];
}

const itemSchema = v.object({
  uid: v.string(),
  sku: v.string(),
  name: v.string(),
  price: v.string(),
  url: v.string(),
  category: v.optional(v.string()),
  ss_in_stock: v.optional(v.string()),
  custom_short_description: v.optional(v.string()),
  thumbnailImageUrl: v.optional(v.string()),
  rating: v.optional(v.string()),
  ratingCount: v.optional(v.string()),
});

const searchResponseSchema = v.object({
  results: v.array(itemSchema),
});

/**
 * Type guard for a Home Science Tools search response: an object whose `results` are products
 * with a string id, SKU, name, price and URL.
 * @category Typeguards
 * @param response - The parsed search response to test
 * @returns True when `response` is a usable search response
 * @example
 * ```typescript
 * isHomeScienceToolsSearchResponse({
 *   results: [{ uid: '14843', sku: 'CH-NACL', name: 'Sodium Chloride, 30 g', price: '4.5', url: '/product/sodium-chloride/' }],
 * }); // true
 * isHomeScienceToolsSearchResponse({ results: [{ name: 'Sodium Chloride, 30 g' }] }); // false
 * ```
 * @source
 */
export function isHomeScienceToolsSearchResponse(
  response: unknown,
): response is HomeScienceToolsSearchResponse {
  return v.safeParse(searchResponseSchema, response).success;
}

/**
 * Home Science Tools, a US seller of small-pack chemicals for home and school labs alongside
 * kits, microscopes and other science supplies. Its storefront search is a hosted JSON service
 * (Athos Commerce, formerly Searchspring), which is queried directly. Only products in the
 * store's Chemistry category are kept.
 *
 * Each pack size is its own product with the size at the end of its name, and a search result
 * already shows its price and stock state, so no product page is fetched.
 *
 * @category Suppliers
 * @example
 * ```typescript
 * const supplier = new SupplierHomeScienceTools('sodium chloride', 5, new AbortController());
 * await supplier.execute((product) => {
 *   console.log(product.title, product.price, product.quantity, product.uom);
 *   // "Sodium Chloride, 30 g" 4.5 30 "g"
 * });
 * ```
 * @source
 */
export class SupplierHomeScienceTools
  extends SupplierBase<HomeScienceToolsItem, Product>
  implements ISupplier
{
  // Display name of the supplier used for UI and logging
  public static readonly supplierName: string = 'Home Science Tools';

  // Base URL for product pages
  public static readonly baseURL: string = 'https://www.homesciencetools.com';

  // Chemicals ship within the United States only
  public static readonly shipping: ShippingRange = 'domestic';

  // The country code of the supplier.
  public static readonly country: CountryCode = 'US';

  // The payment methods accepted by the supplier.
  public static readonly paymentMethods: PaymentMethod[] = ['mastercard', 'visa'];

  // A product can be refetched by its SKU
  public static readonly supportsPriceAlerts: boolean = true;

  // Host of the store's search service
  protected static readonly apiURL: string = 'atjhlx.a.athoscommerce.net';

  // The store's id at the search service
  private static readonly SITE_ID: string = 'atjhlx';

  // Path of the search endpoint
  private static readonly SEARCH_PATH: string = '/api/search/search.json';

  // The category that holds the chemicals; kits, tools and gifts are in others
  private static readonly CHEMISTRY_CATEGORY: string = 'Chemistry';

  // The most results the search service returns in one page
  private static readonly RESULTS_PER_PAGE: number = 100;

  /**
   * Reads the product name from a search result.
   * @param data - A search result
   * @returns The product name
   * @example
   * ```typescript
   * this.titleSelector(item); // "Sodium Chloride, 30 g"
   * ```
   * @source
   */
  protected titleSelector(data: HomeScienceToolsItem): string {
    return data.name;
  }

  /**
   * Derives the product key: its SKU, which the search service can look a product up by.
   * @param data - A search result
   * @returns The SKU
   * @example
   * ```typescript
   * this.getUniqueProductKey(item); // "CH-NACL"
   * ```
   * @source
   */
  protected getUniqueProductKey(data: HomeScienceToolsItem): string {
    return data.sku;
  }

  /**
   * Searches the store and keeps the chemicals. One page of the most relevant results is read.
   * @param query - The search term
   * @param limit - The maximum number of results to return
   * @returns Builders for the chemicals in stock, or void when the request yields nothing
   * @example
   * ```typescript
   * const builders = await this.queryProducts('sodium chloride', 5);
   * builders?.[0].get('title'); // "Sodium Chloride, 30 g"
   * ```
   * @source
   */
  protected async queryProducts(
    query: string,
    limit: number = this.limit,
  ): Promise<ProductBuilder<Product>[] | void> {
    const response = await this.httpGetJson({
      path: SupplierHomeScienceTools.SEARCH_PATH,
      host: this.apiURL,
      params: {
        siteId: SupplierHomeScienceTools.SITE_ID,
        q: this.effectiveQuery,
        resultsPerPage: SupplierHomeScienceTools.RESULTS_PER_PAGE,
      },
    });
    if (!isHomeScienceToolsSearchResponse(response)) {
      this.logger.warn('Invalid search response', { query, limit, response });
      return;
    }

    const chemicals = response.results.filter(
      (item) => item.category === SupplierHomeScienceTools.CHEMISTRY_CATEGORY,
    );
    return this.initProductBuilders(this.fuzzyFilterAst(chemicals)).slice(0, limit);
  }

  /**
   * Builds a product from each search result. Results that are out of stock or have no price
   * are skipped.
   * @param items - Search results
   * @returns Builders with title, URL, price, pack size and stock state
   * @example
   * ```typescript
   * const [builder] = this.initProductBuilders(items);
   * builder.get('price'); // 4.5
   * ```
   * @source
   */
  protected initProductBuilders(items: HomeScienceToolsItem[]): ProductBuilder<Product>[] {
    return mapDefined(items, (item) => {
      const builder = new ProductBuilder<Product>(this.baseURL)
        .setBasicInfo(item.name, this.href(item.url), this.supplierName)
        .setMatchPercentage(this.matchScoreOf(item))
        .setCacheKey(item.sku);
      const applied = this.applyItem(builder, item);
      return applied?.get('availability') === AVAILABILITY.IN_STOCK ? applied : undefined;
    });
  }

  /**
   * Returns the builder as is: a search result already carries everything the store shows.
   * @param product - A builder from {@link initProductBuilders}
   * @returns The same builder
   * @example
   * ```typescript
   * const detailed = await this.getProductData(builder);
   * ```
   * @source
   */
  protected async getProductData(
    product: ProductBuilder<Product>,
  ): Promise<ProductBuilder<Product> | void> {
    return this.getProductDataWithCache(product, async (builder) => builder);
  }

  /**
   * Refetches specific products, one search-service request per SKU. Out-of-stock products are
   * reported as unavailable.
   * @param refs - The products to refetch
   * @returns The builders found, and the refs whose request failed
   * @example
   * ```typescript
   * const { builders } = await this.queryProductsById(refs);
   * ```
   * @source
   */
  protected override async queryProductsById(
    refs: readonly ProductRef[],
  ): Promise<ProductLookup<Product>> {
    const lookup = await this.refreshViaDetail(refs, (builder, ref) =>
      this.refetchItem(builder, ref),
    );
    const inStock = lookup.builders.filter(
      (builder) => builder.get('availability') === AVAILABILITY.IN_STOCK,
    );
    return { ...lookup, builders: inStock };
  }

  /**
   * Fills a seeded builder from the search service's record for its SKU.
   * @param builder - A builder seeded from the ref
   * @param ref - The product to refetch
   * @returns The builder with current price and stock state, or undefined when it has no price
   * @throws SupplierHttpError when the request fails
   * @throws ProductUnavailableError when the store no longer lists the SKU
   * @throws SupplierResponseFormatError when the response is not a search response
   * @example
   * ```typescript
   * const refreshed = await this.refetchItem(builder, ref);
   * ```
   * @source
   */
  private async refetchItem(
    builder: ProductBuilder<Product>,
    ref: ProductRef,
  ): Promise<ProductBuilder<Product> | undefined> {
    const response = await this.httpGet({
      path: SupplierHomeScienceTools.SEARCH_PATH,
      host: this.apiURL,
      params: { siteId: SupplierHomeScienceTools.SITE_ID, 'bgfilter.sku': ref.cacheKey },
    });
    const body: unknown = await response?.json();
    assertResponseFormat(
      isHomeScienceToolsSearchResponse(body),
      `Home Science Tools returned no product list for ${ref.cacheKey}`,
    );
    const item = body.results.find((result) => result.sku === ref.cacheKey);
    assertProductAvailable(item, 'Product is no longer listed');
    return this.applyItem(builder, item);
  }

  /**
   * Applies a search result to a builder: ids, price, stock state, pack size and summary.
   * @param builder - The builder to fill
   * @param item - A search result
   * @returns The builder, or undefined when the product has no price
   * @example
   * ```typescript
   * this.applyItem(builder, item)?.get('quantity'); // 30
   * ```
   * @source
   */
  protected applyItem(
    builder: ProductBuilder<Product>,
    item: HomeScienceToolsItem,
  ): ProductBuilder<Product> | undefined {
    const price = Number(item.price);
    if (!(price > 0)) return undefined;

    const parsed = parseQuantity(item.name);
    const quantity = parsed ? toMetricQuantity(parsed) : { quantity: 1, uom: UOM.EA };

    return builder
      .setID(item.uid)
      .setSku(item.sku)
      .setPricing(price, 'USD', '$')
      .setQuantity(quantity.quantity, quantity.uom)
      .setDescription(decodeHTMLEntities(item.custom_short_description ?? ''))
      .setThumbnail(item.thumbnailImageUrl)
      .setRating(item.rating)
      .setReviewCount(item.ratingCount)
      .setAvailability(
        item.ss_in_stock === '1' ? AVAILABILITY.IN_STOCK : AVAILABILITY.OUT_OF_STOCK,
      );
  }
}
