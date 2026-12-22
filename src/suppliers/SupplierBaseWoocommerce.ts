import { assertResponseFormat } from '@/helpers/supplierErrors';
import { findCAS } from '@/helpers/cas';
import type { ProductLookup, ProductRef } from '@/helpers/productRef';
import { parseQuantity } from '@/helpers/quantity';
import { findPurity, parseChemicalSpecs } from '@/helpers/science';
import { decodeHTMLEntities, firstMap, mapDefined } from '@/helpers/utils';
import { ProductBuilder } from '@/utils/ProductBuilder';
import { SupplierBase } from './SupplierBase';
import * as v from 'valibot';

/**
 * Search parameters for WooCommerce API
 */
export interface SearchParams {
  /**
   * Search query string to filter products
   */
  search: string;
}

export interface WooCommercePriceRange {
  /** Minimum price in the range, in the currency's minor unit (e.g. cents) */
  min_amount?: string;
  /** Maximum price in the range, in the currency's minor unit (e.g. cents) */
  max_amount?: string;
}
/**
 * Search response from WooCommerce API
 */
export type WooCommerceSearchResponse = Array<WooCommerceSearchResponseItem>;

/**
 * Represents a product item from the WooCommerce API search response
 */
export interface WooCommerceSearchResponseItem extends SyntheticFields {
  /** Unique identifier for the product */
  id: number;

  /** Name of the product */
  name: string;

  /** Type of product (e.g., 'simple', 'variable', 'grouped') */
  type: string;

  /** Full HTML description of the product */
  description: string;

  /** Brief HTML description of the product */
  short_description: string;

  /** Average rating for the product */
  average_rating: string;

  /** Number of reviews for the product */
  review_count: number;

  /** URL to the product's page on the store */
  permalink: string;

  /** Whether the product is currently in stock */
  is_in_stock: boolean;

  /** Whether the product can only be bought one at a time */
  sold_individually: boolean;

  /** Stock keeping unit - unique product identifier */
  sku: string;

  /** Detailed pricing information for the product */
  prices: {
    /** Current price of the product */
    price: string;

    /** Regular price before any sales */
    regular_price: string;

    /** Sale price if the product is on sale */
    sale_price: string;

    /** Price range of the product */
    price_range?: WooCommercePriceRange;

    /** ISO currency code (e.g., 'USD', 'EUR') */
    currency_code: string;

    /** Currency symbol (e.g., '$', '€') */
    currency_symbol: string;

    /** Number of decimal places for the currency */
    currency_minor_unit: number;

    /** Character used as decimal separator */
    currency_decimal_separator: string;

    /** Character used as thousands separator */
    currency_thousand_separator: string;

    /** Text to display before the price */
    currency_prefix: string;

    /** Text to display after the price */
    currency_suffix: string;
  };

  /** Price HTML of the product */
  price_html: string;

  /** Categories the product belongs to */
  categories?: {
    /** Unique identifier for the category */
    id: number;

    /** Display name of the category */
    name: string;

    /** URL-friendly version of the category name */
    slug: string;

    /** URL to the category page */
    link: string;
  }[];

  /** Product attributes and their possible values */
  attributes: {
    /** Unique identifier for the attribute */
    id: number;
    /** Display name of the attribute */
    name: string;
    /** Taxonomy identifier for the attribute */
    taxonomy: string;
    /** Whether this attribute is used for product variations */
    has_variations: boolean;
    /** Possible values for this attribute */
    terms: {
      /** Unique identifier for the term */
      id: number;
      /** Display name of the term */
      name: string;
      /** URL-friendly version of the term name */
      slug: string;
    }[];
  }[];

  /**
   * The attribute combination this item represents, e.g. "Size: 40 Pound
   * Pail (40lbs), Item Form: Sodium Metasilicate (Anhydrous)". Only
   * present on a single-product/variation fetch (`type: 'variation'`), not
   * on a plain search-result item — see {@link WooCommerceProductVariant}.
   */
  variation?: string;

  /** Product variations if this is a variable product */
  variations: {
    /** Unique identifier for the variation */
    id: number;
    /** Attributes that define this variation */
    attributes: {
      /** Name of the attribute */
      name: string;
      /** Value of the attribute */
      value: string;
    }[];
  }[];

  /** Add to cart button configuration */
  add_to_cart?: {
    /** Button text */
    text?: string;
    /** Button description */
    description?: string;
    /** URL to add the product to cart */
    url?: string;
  };

  /** Array of tag names associated with the product */
  tags?: string[];

  /** Whether the product is purchasable */
  is_purchasable?: boolean | null;

  /** Whether the product is on backorder */
  is_on_backorder?: boolean | null;

  /** Low stock remaining */
  low_stock_remaining?: boolean | null;

  /** Stock availability */
  stock_availability?: {
    /** Text description of the stock availability */
    text: string;
    /** Class name of the stock availability */
    class: string;
  };

  /** Weight of the product */
  weight: string | null;

  /** Formatted weight of the product */
  formatted_weight: string | null;

  /** Images of the product */
  images: {
    /** Unique identifier for the image */
    id: number;
    /** URL of the image */
    src: string;
    /** Thumbnail URL of the image */
    thumbnail: string;
    /** Srcset of the image */
    srcset: string;
    /** Sizes of the image */
    sizes: string;
    /** Thumbnail srcset of the image */
    thumbnail_srcset?: string;
    /** Thumbnail sizes of the image */
    thumbnail_sizes?: string;
    /** Name of the image */
    name: string;
    /** Alt text of the image */
    alt: string;
  }[];
}

/**
 * Individual product response format from WooCommerce API when requesting a single product.
 * Extends SearchResponseItem with variation-specific information.
 * @see https://github.com/woocommerce/woocommerce/blob/trunk/plugins/woocommerce/src/StoreApi/docs/products.md#get-product
 */
export interface WooCommerceProductVariant extends WooCommerceSearchResponseItem {
  /** Variation identifier */
  variation: string;
}

export type WooCommerceProductSearchParams = {
  // dev/wp-json-calls/products-args.json

  /** Scope under which the request is made; determines fields present in response. */
  context?: 'view' | 'edit' | 'embed';
  /** Current page of the collection. */
  page?: number;
  /** Maximum number of items to be returned in result set. */
  per_page?: number;
  /** Limit results to those matching a string. */
  search?: string;
  /** Limit result set to products with specific slug(s). Use commas to separate. */
  slug?: string;
  /** Limit response to resources published after a given ISO8601 compliant date. */
  after?: string;
  /** Limit response to resources published before a given ISO8601 compliant date. */
  before?: string;
  /** Column to use for ordering results. */
  date_column?: 'date' | 'date_gmt' | 'modified' | 'modified_gmt';
  /** Exclude products with specific IDs. */
  exclude?: number[];
  /** Include products with specific IDs. */
  include?: number[];
  /** Offset the result set by a specific number of items. */
  offset?: number;
  /** Order sort attribute ascending or descending. */
  order?: 'asc' | 'desc';
  /** Sort collection by object attribute. */
  orderby?:
    | 'date'
    | 'modified'
    | 'id'
    | 'include'
    | 'title'
    | 'slug'
    | 'price'
    | 'popularity'
    | 'rating'
    | 'menu_order'
    | 'comment_count';
  /** Limit result set to products with specific parent IDs. */
  parent?: number[];
  /** Exclude products with specific parent IDs. */
  parent_exclude?: number[];
  /** Limit result set to products with specific type. */
  type?: 'simple' | 'variable' | 'grouped' | 'external' | 'variation';
  /** Limit result set to products with specific SKU. */
  sku?: string;
  /** Limit result set to featured products. */
  featured?: boolean;
  /** Limit result set to products with specific category. */
  category?: string;
  /** Operator to use for category filtering. */
  category_operator?: 'in' | 'not_in' | 'and';
  /** Limit result set to products with specific brand. */
  brand?: string;
  /** Operator to use for brand filtering. */
  brand_operator?: 'in' | 'not_in' | 'and';
  /** Limit result set to products with specific tag. */
  tag?: string;
  /** Operator to use for tag filtering. */
  tag_operator?: 'in' | 'not_in' | 'and';
  on_sale?: boolean;
  /** Limit result set to products with minimum price. */
  min_price?: string;
  /** Limit result set to products with maximum price. */
  max_price?: string;
  stock_status?: Array<'instock' | 'outofstock' | 'onbackorder'>;
  /** Limit result set to products with specific attributes. */
  attributes?: {
    /** Attribute name. */
    attribute: string;
    /** Term ID. */
    term_id: number;
    /** Limit result set to products with specific slug. */
    slug?: string[];
    /** Operator to use for attribute filtering. */
    operator?: 'in' | 'not_in' | 'and';
  }[];
  /** Relation between attributes. */
  attribute_relation?: 'and' | 'in';
  /** Catalog visibility. */
  catalog_visibility?: 'any' | 'visible' | 'catalog' | 'search' | 'hidden';
  /** Limit result set to products with specific rating. */
  rating?: Array<1 | 2 | 3 | 4 | 5>;
  /** Limit result set to products with specific related ID. */
  related?: number;
};

const searchItemImagesSchema = v.array(
  v.object({
    id: v.number(),
    src: v.string(),
    thumbnail: v.string(),
    srcset: v.string(),
    sizes: v.string(),
    // Older WooCommerce versions (Biomus) omit the thumbnail srcset fields.
    thumbnail_srcset: v.optional(v.string()),
    thumbnail_sizes: v.optional(v.string()),
    name: v.string(),
    alt: v.string(),
  }),
);

const searchItemPricesSchema = v.object({
  price: v.string(),
  regular_price: v.string(),
  sale_price: v.string(),
  currency_code: v.string(),
  currency_symbol: v.string(),
  currency_minor_unit: v.number(),
  currency_decimal_separator: v.string(),
  currency_thousand_separator: v.string(),
  currency_prefix: v.string(),
  currency_suffix: v.string(),
  // The Store API returns price_range as { min_amount, max_amount } for
  // variable/grouped products. Fields are optional so a partial or evolving
  // shape can never reject the whole search response.
  price_range: v.optional(
    v.nullable(
      v.object({
        min_amount: v.optional(v.string()),
        max_amount: v.optional(v.string()),
      }),
    ),
  ),
});

const searchResponseItemSchema = v.object({
  id: v.number(),
  name: v.string(),
  type: v.string(),
  description: v.string(),
  short_description: v.string(),
  permalink: v.string(),
  is_in_stock: v.boolean(),
  sold_individually: v.boolean(),
  weight: v.optional(v.nullable(v.string())),
  formatted_weight: v.optional(v.nullable(v.string())),
  sku: v.string(),
  prices: searchItemPricesSchema,
  price_html: v.optional(v.nullable(v.string())),
  images: v.optional(v.nullable(searchItemImagesSchema)),
});

/**
 * Type guard to validate if an unknown object is a valid SearchResponseItem from WooCommerce.
 * Checks for the presence and correct types of all required properties including nested price information.
 *
 * @category Typeguards
 * @param item - Object to validate
 * @returns Type predicate indicating if the object is a valid SearchResponseItem
 * @example
 * ```typescript
 * // Valid search response item
 * const validItem = {
 *   id: 123,
 *   name: "Sodium Chloride",
 *   type: "simple",
 *   description: "High purity NaCl",
 *   short_description: "NaCl",
 *   permalink: "/product/sodium-chloride",
 *   is_in_stock: true,
 *   sold_individually: false,
 *   sku: "NACL-500",
 *   prices: {
 *     price: "29.99",
 *     regular_price: "34.99",
 *     sale_price: "29.99",
 *     currency_code: "USD",
 *     currency_symbol: "$",
 *     currency_minor_unit: 2,
 *     currency_decimal_separator: ".",
 *     currency_thousand_separator: ",",
 *     currency_prefix: "$",
 *     currency_suffix: ""
 *   }
 * };
 *
 * if (isSearchResponseItem(validItem)) {
 *   console.log('Valid item:', validItem.name);
 *   console.log('Price:', validItem.prices.price);
 * }
 * ```
 * @source
 */
export function isSearchResponseItem(item: unknown): item is WooCommerceSearchResponseItem {
  return v.safeParse(searchResponseItemSchema, item).success;
}

/**
 * Type guard to validate if an unknown value is a valid WooCommerce SearchResponse.
 * Checks if the value is an array and all items are valid SearchResponseItems.
 *
 * @category Typeguards
 * @param response - Value to validate
 * @returns Type predicate indicating if the value is a valid SearchResponse
 * @example
 * ```typescript
 * // Valid search response
 * const validResponse = [
 *   {
 *     id: 123,
 *     name: "Sodium Chloride",
 *     type: "simple",
 *     // ... other required properties
 *     prices: { price: "29.99", currency_code: "USD" }
 *   }
 * ];
 *
 * if (isSearchResponse(validResponse)) {
 *   console.log('Valid search response with', validResponse.length, 'items');
 * }
 * ```
 * @source
 */
export function isSearchResponse(response: unknown): response is WooCommerceSearchResponse {
  if (!Array.isArray(response)) {
    return false;
  }

  return response.every((item) => isSearchResponseItem(item));
}

/**
 * Type guard to validate if an unknown object is a valid WooCommerce WooCommerceProductVariant.
 * Checks if the object is a valid SearchResponseItem and has the required variant properties.
 *
 * @category Typeguards
 * @param product - Object to validate
 * @returns Type predicate indicating if the object is a valid WooCommerceProductVariant
 * @example
 * ```typescript
 * // Valid product variant
 * const validVariant = {
 *   id: 123,
 *   name: "Sodium Chloride 500g",
 *   type: "variation",
 *   variation: "500g",
 *   // ... other required SearchResponseItem properties
 * };
 *
 * if (isProductVariant(validVariant)) {
 *   console.log('Valid variant:', validVariant.variation);
 * }
 * ```
 * @source
 */
export function isProductVariant(product: unknown): product is WooCommerceProductVariant {
  if (!isSearchResponseItem(product)) {
    return false;
  }

  return !('variation' in product === false || typeof product.variation !== 'string');
}

const validProductVariantSchema = v.object({
  variation: v.string(),
  sku: v.string(),
  description: v.string(),
  variations: v.array(v.unknown()),
});

/**
 * Type guard to validate if a product response contains all required variant information.
 * Extends the basic WooCommerceProductVariant validation with additional required properties for complete variant data.
 *
 * @category Typeguards
 * @param response - Object to validate
 * @returns Type predicate indicating if the response is a valid and complete WooCommerceProductVariant
 * @example
 * ```typescript
 * // Valid complete product variant
 * const completeVariant = {
 *   id: 123,
 *   name: "Sodium Chloride 500g",
 *   type: "variation",
 *   variation: "500g",
 *   sku: "NACL-500",
 *   description: "High purity sodium chloride, 500g",
 *   variations: ["250g", "500g", "1000g"],
 *   // ... other required SearchResponseItem properties
 * };
 *
 * if (isValidProductVariant(completeVariant)) {
 *   console.log('Valid complete variant:', completeVariant.variation);
 *   console.log('Available variations:', completeVariant.variations);
 * }
 * ```
 * @source
 */
export function isValidProductVariant(response: unknown): response is WooCommerceProductVariant {
  if (!isProductVariant(response)) {
    return false;
  }
  return v.safeParse(validProductVariantSchema, response).success;
}

/**
 * Base class for WooCommerce-based suppliers that provides common functionality for
 * interacting with WooCommerce REST API endpoints.
 *
 * @remarks
 * Woocommerce has two versons of API endpoints for products.
 * The V1 endpoints are:
 * - `/wp-json/wc/v1`
 * - `/wp-json/wc/store/v1/products`
 * - `/wp-json/wc/store/v1/products?search=borohydride&per_page=20&page=1`
 * - `/wp-json/wc/store/v1/products/6981`
 *
 * And the V2 endpoints are:
 * - `/wp-json/wp/v2`
 * - `/wp-json/wp/v2/product`
 * - `/wp-json/wp/v2/product?search=borohydride&per_page=20&page=1`
 * - `/wp-json/wp/v2/product/6981`
 *
 * There are plenty of differences between the two, but mainly it looks like the v2 endpoint
 * doesn't include any of the variatins in the search responses.
 *
 * The first endpoint is used to search for products and returns a list of products.
 * The second endpoint is used to get the details of a single product.
 * @category Suppliers
 * @example
 * ```typescript
 * class MyChemicalSupplier extends SupplierBaseWoocommerce {
 *   public static readonly supplierName = "My Chemical Supplier";
 *   protected baseURL = "https://mychemicalsupplier.com";
 * }
 *
 * const supplier = new MyChemicalSupplier();
 * await supplier.execute((product) => {
 *   console.log(product);
 * });
 * ```
 *
 * @see https://github.com/woocommerce/woocommerce/blob/trunk/docs/apis/store-api/resources-endpoints/products.md
 * @source
 */
export abstract class SupplierBaseWoocommerce
  extends SupplierBase<WooCommerceSearchResponseItem, Product>
  implements ISupplier
{
  /**
   * API key for WooCommerce authentication.
   * Used for authenticating requests to the WooCommerce REST API.
   * Should be set in the constructor of implementing classes.
   *
   * @example
   * ```typescript
   * class MySupplier extends SupplierBaseWoocommerce {
   *   constructor() {
   *     super();
   *     this.apiKey = "wc_key_123456789";
   *   }
   * }
   * ```
   * @source
   */
  protected apiKey: string = '';

  protected static readonly supportsCAS: boolean = true;
  // protected static readonly supportsFormula: boolean = true;
  // protected static readonly supportsSMILES: boolean = true;

  /**
   * The maximum number of objects to fetch in a single request.
   * This is used to limit the number of objects fetched in a single request
   * to avoid overwhelming the API.
   * @source
   */
  public readonly fetchObjectSizeLimit: number = 95;

  // One request fetches the whole batch, plus the batched variant requests.
  protected refreshBatchSize: number = this.fetchObjectSizeLimit;

  /**
   * The default product search filters to use for the WooCommerce API.
   * Can be overridden by subclasses.
   * @source
   */
  public readonly productSearchFilters: WooCommerceProductSearchParams = {
    stock_status: ['instock', 'onbackorder'],
    orderby: 'title',
  };

  /**
   * Extra query parameters sent with every Store API request: searches, by-id fetches and
   * variation fetches. Empty by default; a multilingual store sets its language here.
   * @source
   */
  protected readonly storeApiParams: Record<string, string> = {};

  /**
   * Queries the WooCommerce API for products matching the given search term.
   * Makes a GET request to the WooCommerce Store API v1 products endpoint.
   *
   * @param query - Search term to filter products
   * @param limit - The maximum number of results to query for
   * @returns Promise resolving to an array of SearchResponseItem or void if the request fails
   *
   * @example
   * ```typescript
   * const products = await supplier.queryProducts("sodium chloride");
   * if (products) {
   *   console.log(`Found ${products.length} matching products`);
   * }
   * ```
   * https://carolinachemical.com/wp-json/wc/store/v1/products?search=a&page=1&per_page=100
   * @source
   */
  protected async queryProducts(
    query: string,
    limit: number = this.limit,
  ): Promise<ProductBuilder<Product>[] | void> {
    const searchRequest = await this.httpGetJson({
      path: `/wp-json/wc/store/v1/products`,

      params: {
        ...this.productSearchFilters,
        ...this.storeApiParams,
        search: query,
        per_page: this.fetchObjectSizeLimit,
      },
    });

    if (!isSearchResponse(searchRequest)) {
      this.logger.error('Invalid search response', { query, searchRequest });
      return;
    }

    this.logger.debug('Received search response', { searchRequest });

    const results: WooCommerceSearchResponseItem[] = this.stripInvalidResults(searchRequest);

    this.logger.debug('Parsed valid search results', { results });

    const fuzzedResults = this.fuzzyFilterAst<WooCommerceSearchResponseItem>(results);
    this.logger.debug('Applied fuzzy filter to search results', { query, results, fuzzedResults });

    const builders = this.initProductBuilders(fuzzedResults.slice(0, limit));

    // Partition before enriching: drop products the user ignored, hydrate any
    // whose detail data is already cached under their identity (from a prior,
    // possibly different, search), and enrich only the misses. This is what lets
    // a product enriched under one query hydrate a different query — the whole
    // reason per-product caching exists for batch suppliers.
    const { survivors, misses } = await this.partitionForBatch(builders);
    await this.enrichVariants(misses);
    await this.cacheProductBuilders(misses);

    return survivors;
  }

  /**
   * Derives the unique product key from a WooCommerce search item: its numeric
   * product `id`. Stable regardless of the query that surfaced it, and the same
   * id the Store API `include` endpoint keys on.
   * @param data - The raw WooCommerce search-response item
   * @returns The product's id as a string
   * @example
   * ```typescript
   * this.getUniqueProductKey(item); // "12345"
   * ```
   * @source
   */
  protected getUniqueProductKey(data: WooCommerceSearchResponseItem): string {
    return String(data.id);
  }

  /**
   * Enriches every builder's variants with detail data (title, price,
   * permalink, description, sku) fetched in bulk. Rather than one request per
   * variant, all variant IDs across all builders are gathered and requested
   * from the Store API's `include` endpoint in batches of
   * {@link fetchObjectSizeLimit}, then mapped back onto each variant by ID.
   * Variants whose detail data isn't returned are dropped. Mutates the builders
   * in place.
   * @param builders - The product builders whose variants should be enriched
   * @returns A promise that resolves once all variants have been enriched
   * @example
   * ```typescript
   * const builders = this.initProductBuilders(results);
   * await this.enrichVariants(builders);
   * // builders now carry fully-populated variants (title, price, ...)
   * ```
   * @source
   */
  protected async enrichVariants(builders: ProductBuilder<Product>[]): Promise<void> {
    const variantIds = builders.flatMap((builder) => {
      const variants = builder.get('variants');
      if (!Array.isArray(variants)) {
        return [];
      }
      return mapDefined(variants, (variant: Partial<Variant>) =>
        typeof variant.id === 'number' ? variant.id : undefined,
      );
    });

    if (variantIds.length === 0) {
      return;
    }

    const variantData = await this.fetchVariantData(variantIds);

    for (const builder of builders) {
      const variants = builder.get('variants');
      if (!Array.isArray(variants) || variants.length === 0) {
        continue;
      }

      const enriched = mapDefined(variants, (variant: Partial<Variant>) => {
        if (typeof variant.id !== 'number') {
          return;
        }
        const data = variantData.get(variant.id);
        if (!data) {
          this.logger.warn('No variant data returned for variant', { id: variant.id });
          return;
        }

        variant.title = this.getVariantTitle(data);
        variant.price = Number(data.prices.price) / 100;
        variant.currencyCode = data.prices.currency_code;
        variant.currencySymbol = data.prices.currency_symbol;
        // `url` is the Store API endpoint we queried; `permalink` is the
        // human-facing variant page.
        variant.url = `/wp-json/wc/store/v1/products/${variant.id}`;
        variant.permalink = data.permalink;
        variant.description = data.description;
        variant.sku = data.sku;

        return variant;
      });

      builder.setVariants(enriched);
    }
  }

  /**
   * Derives a variant's display title from its enrichment data. Default:
   * the variant's own product `name` — WooCommerce doesn't vary `name` per
   * variation, so every size/option of a product shares the same one; this
   * matches every WooCommerce supplier's behavior today. Subclasses whose
   * store surfaces a more descriptive per-variant string (e.g. the Store
   * API's `variation` field, `"Size: X, Item Form: Y"`) can override this to
   * prefer it instead, without changing enrichment for every other supplier.
   * @param data - The raw variant detail data
   * @returns The title to store on the variant
   * @example
   * ```typescript
   * this.getVariantTitle({ name: 'Sodium Chloride', ... }); // "Sodium Chloride"
   * ```
   * @source
   */
  protected getVariantTitle(data: WooCommerceSearchResponseItem): string {
    return String(data.name ?? '');
  }

  /**
   * Fetches variant detail data in bulk from the Store API's collection
   * endpoint, requesting IDs via `include` in batches of
   * {@link fetchObjectSizeLimit} (the API's `per_page` ceiling). IDs are
   * de-duplicated first so a variant shared across products is fetched once.
   * Batches that come back invalid are logged and skipped rather than failing
   * the whole search.
   * @param variantIds - The variant (product) IDs to fetch
   * @returns A map of variant ID to its Store API response item
   * @example
   * ```typescript
   * const data = await this.fetchVariantData([6981, 6982]);
   * data.get(6981)?.name; // "Sodium Chloride 500g"
   * ```
   * @source
   */
  protected async fetchVariantData(
    variantIds: number[],
  ): Promise<Map<number, WooCommerceSearchResponseItem>> {
    const uniqueIds = [...new Set(variantIds)];
    const variantData = new Map<number, WooCommerceSearchResponseItem>();

    for (let offset = 0; offset < uniqueIds.length; offset += this.fetchObjectSizeLimit) {
      const chunk = uniqueIds.slice(offset, offset + this.fetchObjectSizeLimit);
      const items = await this.fetchItemBatch(chunk, 'variation');
      for (const item of items ?? []) {
        variantData.set(item.id, item);
      }
    }

    return variantData;
  }

  /**
   * Fetches up to {@link fetchObjectSizeLimit} products or variations in one request by id.
   * @param ids - The ids to fetch
   * @param type - Product type to restrict to; variations are only returned for `'variation'`
   * @returns The items found, or undefined when the response is invalid
   * @example
   * ```typescript
   * await this.fetchItemBatch([6981, 6982]); // [{ id: 6981, … }, { id: 6982, … }]
   * ```
   * @source
   */
  protected async fetchItemBatch(
    ids: readonly number[],
    type?: string,
  ): Promise<WooCommerceSearchResponseItem[] | undefined> {
    const response = await this.httpGetJson({
      path: `/wp-json/wc/store/v1/products`,

      params: {
        ...this.storeApiParams,
        per_page: this.fetchObjectSizeLimit,
        ...(type && { type }),
        include: ids.join(','),
      },
    });

    if (!isSearchResponse(response)) {
      this.logger.warn('Invalid product batch response', { ids, type, response });
      return undefined;
    }
    return response;
  }

  /**
   * Fetches specific products in one request by id, then their variants as a search does. Products
   * that are out of stock or not purchasable are left out.
   *
   * @param refs - The products to fetch
   * @returns Builders for the products found
   * @throws SupplierResponseFormatError when the response is invalid
   * @example
   * ```typescript
   * const { builders } = await this.queryProductsById(refs);
   * ```
   * @source
   */
  protected override async queryProductsById(
    refs: readonly ProductRef[],
  ): Promise<ProductLookup<Product>> {
    const items = await this.fetchItemBatch(refs.map((ref) => Number(ref.cacheKey)));
    assertResponseFormat(items, 'Invalid WooCommerce products response');
    const builders = this.initProductBuilders(this.stripInvalidResults(items));
    await this.enrichVariants(builders);
    return { builders };
  }

  /**
   * Strips invalid results from the search response. This avoids having to run any
   * of the heavier functions (eg: fuzzyFilter) on products that are not purchasable,
   * out-of-stock, or have no price objects to parse.
   * @param results - The search response to strip invalid results from.
   * @returns The search response with invalid results stripped.
   * @source
   */
  protected stripInvalidResults(
    results: WooCommerceSearchResponseItem[],
  ): WooCommerceSearchResponseItem[] {
    return results.filter((productResult) => {
      if (productResult.is_purchasable === false) {
        this.logger.debug('stripInvalidResults: skipping non-purchasable product', {
          productResult,
        });
        return false;
      }
      if (productResult.is_in_stock === false) {
        this.logger.debug('stripInvalidResults: skipping out-of-stock product', { productResult });
        return false;
      }
      if (!productResult.prices.price && !productResult.price_html) {
        this.logger.debug('stripInvalidResults: skipping product with no price objects to parse', {
          productResult,
        });
        return false;
      }

      return true;
    });
  }
  /**
   * Selects the title of a product from the search response
   * @param data - Product object from search response
   * @returns Title of the product
   * @source
   */
  protected titleSelector(data: WooCommerceSearchResponseItem): string {
    return data.name;
  }

  /**
   * Hook for subclasses to contribute additional strings to be parsed for the
   * product's quantity/UoM. Returned values are appended to the list of
   * candidates fed through `parseQuantity`, after the standard
   * `name`/`description`/`short_description`/`weight`/`formatted_weight`
   * fields, so the standard fields win when they already contain a parseable
   * quantity. Default returns an empty array; subclasses opt in only when they
   * have non-standard quantity locations (e.g. attribute terms).
   * @param item - The raw WooCommerce search response item
   * @returns Extra candidate strings to parse for quantity
   * @example
   * ```typescript
   * // In a subclass that stores pack size under attributes[].terms[].name:
   * protected getAdditionalQuantityStrings(
   *   item: WooCommerceSearchResponseItem,
   * ): string[] {
   *   // input: { attributes: [{ terms: [{ name: "500 grams Plastic Tin" }] }] }
   *   // output: ["500 grams Plastic Tin"]
   *   return item.attributes?.flatMap((a) => a.terms?.map((t) => t.name) ?? []) ?? [];
   * }
   * ```
   * @source
   */
  protected getAdditionalQuantityStrings(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    item: WooCommerceSearchResponseItem,
  ): string[] {
    return [];
  }

  /**
   * Whether a variation attribute holds the pack size. Stores name it `Size` by default;
   * subclasses override this when theirs differs (e.g. `Size & Grade`).
   * @param name - The attribute name as the Store API returns it
   * @returns True when the attribute's value should be parsed as the variant's quantity
   * @example
   * ```typescript
   * this.isSizeAttribute('Size'); // true
   * this.isSizeAttribute('Colour'); // false
   * ```
   * @source
   */
  protected isSizeAttribute(name: string): boolean {
    return name.toLowerCase() === 'size';
  }

  /**
   * Initialize product builders from WooCommerce search response data.
   * Transforms WooCommerce product data into ProductBuilder instances, handling:
   * - Basic product information (name, URL, supplier)
   * - Product identifiers (ID, SKU)
   * - Pricing information with currency details
   * - CAS number extraction from descriptions
   * - Quantity parsing from product names and descriptions
   * - Product variations with their attributes
   *
   * @param results - Array of WooCommerce search response items
   * @returns Array of ProductBuilder instances initialized with WooCommerce product data
   * @example
   * ```typescript
   * const results = await this.queryProducts("sodium chloride");
   * if (results) {
   *   const builders = this.initProductBuilders(results);
   *   // Each builder contains parsed product data from WooCommerce
   *   for (const builder of builders) {
   *     const product = await builder.build();
   *     console.log(product.title, product.price, product.quantity);
   *   }
   * }
   * ```
   * @source
   */
  /**
   * Picks the smallest-width image URL from a `srcset` string. A srcset is a
   * comma-separated list of `<url> <width>w` candidates; this returns the URL
   * whose `w` descriptor is smallest — the least-bandwidth image, ideal for a
   * thumbnail. Candidates without a parseable `w` descriptor are ignored.
   * @param srcset - The srcset attribute value to parse, or undefined
   * @returns The smallest-width candidate URL, or undefined when none is usable
   * @example
   * ```typescript
   * this.smallestSrcsetUrl(".../a-300x300.jpg 300w, .../a-100x100.jpg 100w");
   * // "https://.../a-100x100.jpg"
   * this.smallestSrcsetUrl(undefined); // undefined
   * ```
   * @source
   */
  protected smallestSrcsetUrl(srcset: string | undefined): string | undefined {
    if (!srcset) {
      return undefined;
    }
    let smallest: { url: string; width: number } | undefined;
    for (const candidate of srcset.split(',')) {
      const parts = candidate.trim().split(/\s+/);
      const url = parts[0];
      const descriptor = /^(\d+)w$/.exec(parts[parts.length - 1] ?? '');
      if (!url || parts.length < 2 || !descriptor) {
        continue;
      }
      const width = Number(descriptor[1]);
      if (!smallest || width < smallest.width) {
        smallest = { url, width };
      }
    }
    return smallest?.url;
  }

  protected initProductBuilders(
    results: WooCommerceSearchResponseItem[],
  ): ProductBuilder<Product>[] {
    return results.map((item) => {
      const builder = new ProductBuilder<Product>(this.baseURL);

      builder
        // `url` is the Store API endpoint ChemPal fetches; `permalink` is the
        // human-facing product page the user opens in the browser.
        .setBasicInfo(
          // The Store API entity-encodes names ("Acetone 99% &#8211; 55 Gallons").
          decodeHTMLEntities(item.name),
          `/wp-json/wc/store/v1/products/${item.id}`,
          this.supplierName,
        )
        .setPermalink(item.permalink)
        .setMatchPercentage(item.matchPercentage)
        .setDescription(item.description)
        .setShortDescription(item.short_description)
        .setRating(item.average_rating)
        .setReviewCount(item.review_count)
        .setID(item.id)
        .setSku(item.sku)
        .setCacheKey(this.getUniqueProductKey(item))
        .setAvailability(item.is_in_stock)
        .setPricing(
          Number(item.prices.price) / 100,
          item.prices.currency_code,
          item.prices.currency_symbol,
        );

      const image = item.images?.[0];
      builder.setImage(image?.src, image?.alt);
      // Use the smallest candidate from the thumbnail srcset (e.g. the 100x100)
      // rather than the default `thumbnail` (usually 300x300). Fall back to the
      // main srcset, then to the plain `thumbnail` field.
      builder.setThumbnail(
        this.smallestSrcsetUrl(image?.thumbnail_srcset) ??
          this.smallestSrcsetUrl(image?.srcset) ??
          image?.thumbnail,
      );

      builder.setCAS(firstMap(findCAS, [item.description, item.short_description]));

      // Formula and molecular weight live in a labelled spec table (e.g. a
      // "Molecular Formula" / "Molecular Weight" row). parseChemicalSpecs is
      // label-aware, so — unlike findFormulaInHtml over the raw HTML — it won't
      // mistake grade codes or UN numbers in the marketing prose (e.g. "USP",
      // "UN1428") for a formula. Prefer whichever field first yields a value.
      const specs = firstMap(
        (html: string) => {
          const parsed = parseChemicalSpecs(html);
          return parsed.formula !== undefined || parsed.molecularWeight !== undefined
            ? parsed
            : undefined;
        },
        [item.short_description, item.description],
      );
      if (specs) {
        builder.setFormula(specs.formula);
        builder.setMoleweight(specs.molecularWeight);
      }

      // Suppliers bake purity into the product name as a percentage (e.g.
      // "… ≥99.8%") or a grade (e.g. "ACS"/"HPLC"); findPurity captures either.
      // Try the name first, then fall back to the descriptions.
      builder.setPurity(
        firstMap(findPurity, [item.name, item.description, item.short_description]),
      );

      const toParseForQuantity = [
        item.name,
        item.description,
        item.short_description,
        item.weight ?? '',
        item.formatted_weight ?? '',
        ...this.getAdditionalQuantityStrings(item),
      ];

      if ('variations' in item) {
        const variations = mapDefined(item.variations, (variation: Partial<Variant>) => {
          const variant: Partial<Variant> = {
            id: variation.id,
          };

          if (Array.isArray(variation.attributes)) {
            const size = variation.attributes.find((attribute) =>
              this.isSizeAttribute(attribute.name),
            );
            if (!size || typeof size !== 'object' || !size.value) {
              return;
            }

            toParseForQuantity.push(size.value);

            const variantQty = parseQuantity(size.value);

            if (!variantQty) {
              return;
            }
            variant.quantity = variantQty.quantity;
            variant.uom = variantQty.uom;
          }

          return variant;
        });

        if (variations.length > 0) {
          builder.addVariants(variations);
        }
      }

      const quantity = firstMap(parseQuantity, toParseForQuantity);
      if (quantity) {
        builder.setQuantity(quantity.quantity, quantity.uom);
      }

      this.logger.debug('Created product builder from product', { product: builder.dump() });

      return builder;
    });
  }

  /**
   * Returns the product builder unchanged. Every WooCommerce product's detail
   * data — basic fields from the search response plus fully-enriched variants
   * (see {@link enrichVariants}) — is resolved up front in
   * {@link queryProducts}, whose results are cached wholesale by
   * `queryProductsWithCache`. There is therefore no per-product detail fetch to
   * perform here. This override is still required because the base
   * `getProductData` default path self-recurses and must be replaced by every
   * supplier.
   * @param product - The product builder to finalize
   * @returns The same builder, with its variants already populated
   * @example
   * ```typescript
   * const [builder] = await supplier.queryProducts("sodium");
   * await supplier.getProductData(builder); // returns builder unchanged
   * ```
   * @source
   */
  protected async getProductData(
    product: ProductBuilder<Product>,
  ): Promise<ProductBuilder<Product> | void> {
    return product;
  }
}
