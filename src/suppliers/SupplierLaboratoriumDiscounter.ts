import { AVAILABILITY, CACHE, type Availability } from '@/constants/common';
import { CURRENCY_SYMBOL_MAP } from '@/constants/currency';
import { parsePrice } from '@/helpers/currency';
import type { ProductLookup, ProductRef } from '@/helpers/productRef';
import { parseQuantity } from '@/helpers/quantity';
import { createDOM, urlencode } from '@/helpers/request';
import { formatFormula, parseChemicalSpecs, parsePurity } from '@/helpers/science';
import { firstMap, getUserLanguage, mapDefined } from '@/helpers/utils';
import { ProductBuilder } from '@/utils/ProductBuilder';
import { cstorage } from '@/utils/storage';
import { isFullURL, isPopulatedObject, isQuantityObject } from '@/utils/typeGuards/common';
import { SupplierBase } from './SupplierBase';
import * as v from 'valibot';

/**
 * @group Constants
 * @source
 */
export enum ProductCategory {
  /** chemicals/a-z */
  CHEMICALS_AZ = 9319959,
  /** TCI chemicals (chemicals/tci-chemicals) */
  TCI_CHEMICALS = 11521218,
  /** own-brand-products/chemicals */
  OWN_BRAND_PRODUCTS_CHEMICALS = 9781324,
  /** chemicals/food-grade-pharma/fine-chemicals */
  FOOD_GRADE_PHARMA_FINE_CHEMICALS = 11064117,
  /** Elements (chemicals/elements) */
  ELEMENTS = 9718743,
  /** Food grade / Pharma (chemicals/food-grade-pharma) */
  FOOD_GRADE_PHARMA = 11064112,
  /** Ultra Pure Grade Chemicals (chemicals/ultra-pure-grade-chemicals) */
  ULTRA_PURE_GRADE_CHEMICALS = 11720203,
}

/**
 * Represents price information for a product, including both inclusive and exclusive prices
 * as well as old prices for comparison.
 */
export interface PriceObject {
  /** The current price of the product */
  price: number;
  /** The current price including taxes */
  price_incl: number;
  /** The current price excluding taxes */
  price_excl: number;
  /** The previous price of the product */
  price_old: number;
  /** The previous price including taxes */
  price_old_incl: number;
  /** The previous price excluding taxes */
  price_old_excl: number;
}

/**
 * Represents a product in the Laboratorium Discounter system.
 * Contains all product details including pricing, availability, and metadata.
 */
export interface LaboratoriumDiscounterSearchResponseProduct {
  variants?: Partial<LaboratoriumDiscounterSearchResponseProduct>[];

  /** Unique identifier for the product */
  id: number;
  /** Variant identifier */
  vid: number;
  /** Image identifier */
  image: number;
  /** Whether the product has a brand */
  brand: boolean;
  /** Product code */
  code: string;
  /** European Article Number (EAN) */
  ean: string;
  /** Stock Keeping Unit */
  sku: string;
  /** Product score or rating */
  score: number;
  /** Price information for the product */
  price: PriceObject;
  /** Whether the product is currently available */
  available: boolean;
  /** Unit information */
  unit: boolean;
  /** URL to the product page */
  url: string;
  /** Short product title */
  title: string;
  /** Full product title including variant information */
  fulltitle: string;
  /** Product variant information */
  variant: string;
  /** Product description */
  description: string;
  /** Additional data field */
  data_01: string;
  /** Index signature for additional properties */
  [key: string]: unknown;
}

export interface VariantObject {
  /** Index signature for additional properties */
  id: number;
  position: number;
  price: PriceObject;
  sku: string;
  ean: string;
  code: string;
  title: string;
  active: boolean;
  stock: {
    available: boolean;
    on_stock: boolean;
    level: number;
    minimum: number;
    maximum: number;
    delivery?: {
      title: string;
    };
    allow_backorders: boolean;
  };
}

/**
 * Represents the complete response from the Laboratorium Discounter API.
 * Contains page information, request details, and product collection.
 */
export interface SearchResponse {
  /** Page-related information */
  page: {
    /** Search query string */
    search: string;
    /** Session identifier */
    session_id: string;
    /** API key */
    key: string;
    /** Page title */
    title: string;
    /** HTTP status code */
    status: number;
    /** Index signature for additional page properties */
    [key: string]: unknown;
  };
  /** Request information */
  request: {
    /** Request URL */
    url: string;
    /** HTTP method used */
    method: string;
    /** GET parameters */
    get: {
      /** Response format */
      format: string;
      /** Result limit */
      limit: string;
    };
    /** POST parameters */
    post: Record<string, unknown>[];
    /** Device information */
    device: {
      /** Platform information */
      platform: string;
      /** Device type */
      type: string;
      /** Whether the device is mobile */
      mobile: boolean;
    };
    /** Country code */
    country: string;
    /** Index signature for additional request properties */
    [key: string]: unknown;
  };
  /** Collection of products */
  collection: {
    count: number;
    limit: number;
    page: number;
    pages: number;
    total: string;
    /** Map of products indexed by their identifiers */
    products: {
      [key: string]: SearchResponseProduct;
    };
    /** Index signature for additional collection properties */
    [key: string]: unknown;
  };
  shop: {
    /** Lightspeed/webshopapp shop id, used to build CDN image/file URLs */
    id: number;
    /** Base currency */
    base_currency: string;
    status: string;
    currency: string;
    language: string;
    country: string;
    /** Index signature for additional shop properties */
    [key: string]: unknown;
  };
  /** Index signature for additional response properties */
  [key: string]: unknown;
}

export interface LaboratoriumDiscounterProductObject
  extends LaboratoriumDiscounterSearchResponseProduct {
  product: LaboratoriumDiscounterSearchResponseProduct & {
    variants?: boolean | { [key: string]: VariantObject };
  };
  shop: {
    currencies: {
      [key: string]: {
        symbol: string;
        code: string;
      };
    };
    currency: string;
    country: string;
    language: string;
    status: string;
    base_currency: string;
  };
}

/**
 * Type for product index objects that can contain any string-keyed properties.
 */
export interface ProductIndexObject {
  /** Index signature for any string-keyed properties */
  [key: string]: unknown;
}

/**
 * Search parameters for Laboratorium Discounter API
 */
export interface LaboratoriumDiscounterSearchParams {
  limit: string;
  format: string;
  /** Index signature for additional properties */
  [key: string]: string | number | boolean | undefined;
}

/**
 * Type alias for SearchResponseProduct to maintain backward compatibility
 */
export type SearchResponseProduct = LaboratoriumDiscounterSearchResponseProduct;

const searchResponseOkSchema = v.object({
  page: v.object({
    search: v.string(),
    session_id: v.string(),
    key: v.string(),
    title: v.string(),
    status: v.number(),
  }),
  request: v.object({
    url: v.string(),
    method: v.string(),
    get: v.record(v.string(), v.unknown()),
    device: v.record(v.string(), v.unknown()),
  }),
  collection: v.object({
    products: v.record(v.string(), v.unknown()),
  }),
});

/**
 * Type guard to validate if a response from the Laboratorium Discounter search API is valid.
 * Checks for the presence and correct types of all required properties including page info,
 * request details, and a valid collection of products.
 *
 * @category Typeguards
 * @param response - Response object to validate
 * @returns Type predicate indicating if response is a valid SearchResponse
 * @example
 * ```typescript
 * // Valid search response
 * const validResponse = {
 *   page: {
 *     search: "sodium chloride",
 *     session_id: "abc123",
 *     key: "search_key",
 *     title: "Search Results",
 *     status: 200
 *   },
 *   request: {
 *     url: "/en/search/sodium-chloride",
 *     method: "GET",
 *     get: { q: "sodium chloride" },
 *     device: { platform: "osx", type: "webkit", mobile: false }
 *   },
 *   collection: {
 *     products: {
 *       "12345": {
 *         id: 12345,
 *         vid: 67890,
 *         image: 1,
 *         brand: false,
 *         code: "CHEM-001",
 *         ean: "1234567890123",
 *         sku: "SKU-001",
 *         score: 1.0,
 *         available: true,
 *         unit: true,
 *         url: "/products/chemical-1",
 *         title: "Sodium Chloride",
 *         fulltitle: "Sodium Chloride 500g",
 *         variant: "500g",
 *         description: "High purity sodium chloride",
 *         data_01: "Additional info",
 *         price: {
 *           price: 29.99,
 *           price_incl: 29.99,
 *           price_excl: 24.79,
 *           price_old: 39.99,
 *           price_old_incl: 39.99,
 *           price_old_excl: 33.05
 *         }
 *       }
 *     }
 *   }
 * };
 *
 * if (isSearchResponseOk(validResponse)) {
 *   console.log("Valid search response");
 *   console.log("Number of products:", Object.keys(validResponse.collection.products).length);
 *   console.log("Search query:", validResponse.page.search);
 * } else {
 *   console.error("Invalid response structure");
 * }
 *
 * // Invalid search response (missing required properties)
 * const invalidResponse = {
 *   page: { search: "sodium chloride" },
 *   collection: { products: {} }
 *   // Missing request object
 * };
 * if (!isSearchResponseOk(invalidResponse)) {
 *   console.error("Invalid response - missing required properties");
 * }
 *
 * // Invalid search response (wrong types)
 * const wrongTypes = {
 *   page: "not an object",
 *   request: "not an object",
 *   collection: "not an object"
 * };
 * if (!isSearchResponseOk(wrongTypes)) {
 *   console.error("Invalid response - wrong property types");
 * }
 * ```
 * @source
 */
export function isSearchResponseOk(response: unknown): response is SearchResponse {
  const parsed = v.safeParse(searchResponseOkSchema, response);
  if (!parsed.success) {
    return false;
  }
  return Object.values(parsed.output.collection.products).every((product) =>
    isSearchResponseProduct(product),
  );
}

const priceObjectSchema = v.object({
  price: v.number(),
  price_incl: v.number(),
  price_excl: v.number(),
  price_old: v.number(),
  price_old_incl: v.number(),
  price_old_excl: v.number(),
});

/**
 * Type guard to validate if an object has the correct structure for a Laboratorium Discounter price object.
 * Checks for the presence and correct types of all required price properties including
 * regular prices and old prices (for items on sale).
 *
 * @category Typeguards
 * @param price - Object to validate as PriceObject
 * @returns Type predicate indicating if price is a valid PriceObject
 * @example
 * ```typescript
 * // Valid price object (regular price)
 * const regularPrice = {
 *   price: 29.99,
 *   price_incl: 29.99,
 *   price_excl: 24.79,
 *   price_old: 29.99,
 *   price_old_incl: 29.99,
 *   price_old_excl: 24.79
 * };
 *
 * if (isPriceObject(regularPrice)) {
 *   console.log("Valid regular price:", regularPrice.price);
 * }
 *
 * // Valid price object (sale price)
 * const salePrice = {
 *   price: 29.99,
 *   price_incl: 29.99,
 *   price_excl: 24.79,
 *   price_old: 39.99,
 *   price_old_incl: 39.99,
 *   price_old_excl: 33.05
 * };
 *
 * if (isPriceObject(salePrice)) {
 *   console.log("Valid sale price:", salePrice.price);
 *   console.log("Original price:", salePrice.price_old);
 * }
 *
 * // Invalid price object (missing properties)
 * const missingProps = {
 *   price: 29.99,
 *   price_incl: 29.99
 *   // Missing other required properties
 * };
 * if (!isPriceObject(missingProps)) {
 *   console.error("Invalid price - missing required properties");
 * }
 *
 * // Invalid price object (wrong types)
 * const wrongTypes = {
 *   price: "29.99", // Should be number
 *   price_incl: "29.99", // Should be number
 *   price_excl: "24.79", // Should be number
 *   price_old: "39.99", // Should be number
 *   price_old_incl: "39.99", // Should be number
 *   price_old_excl: "33.05" // Should be number
 * };
 * if (!isPriceObject(wrongTypes)) {
 *   console.error("Invalid price - wrong property types");
 * }
 * ```
 * @source
 */
export function isPriceObject(price: unknown): price is PriceObject {
  return v.safeParse(priceObjectSchema, price).success;
}

const searchResponseProductSchema = v.object({
  id: v.number(),
  vid: v.number(),
  image: v.number(),
  brand: v.boolean(),
  code: v.string(),
  ean: v.string(),
  sku: v.string(),
  score: v.number(),
  available: v.boolean(),
  unit: v.boolean(),
  url: v.string(),
  title: v.string(),
  fulltitle: v.string(),
  variant: v.string(),
  description: v.string(),
  data_01: v.string(),
  price: priceObjectSchema,
});

/**
 * Type guard to validate if an object has the correct structure for a Laboratorium Discounter search response product.
 * Checks for the presence and correct types of all required product properties including
 * basic info, availability, and a valid price object.
 *
 * @category Typeguards
 * @param product - Object to validate as SearchResponseProduct
 * @returns Type predicate indicating if product is a valid SearchResponseProduct
 * @example
 * ```typescript
 * // Valid search response product
 * const validProduct = {
 *   id: 12345,
 *   vid: 67890,
 *   image: 1,
 *   brand: false,
 *   code: "CHEM-001",
 *   ean: "1234567890123",
 *   sku: "SKU-001",
 *   score: 1.0,
 *   available: true,
 *   unit: true,
 *   url: "/products/chemical-1",
 *   title: "Sodium Chloride",
 *   fulltitle: "Sodium Chloride 500g",
 *   variant: "500g",
 *   description: "High purity sodium chloride",
 *   data_01: "Additional info",
 *   price: {
 *     price: 29.99,
 *     price_incl: 29.99,
 *     price_excl: 24.79,
 *     price_old: 39.99,
 *     price_old_incl: 39.99,
 *     price_old_excl: 33.05
 *   }
 * };
 *
 * if (isSearchResponseProduct(validProduct)) {
 *   console.log("Valid product:", validProduct.title);
 *   console.log("Price:", validProduct.price.price);
 *   console.log("Available:", validProduct.available);
 * }
 * ```
 * @source
 */
export function isSearchResponseProduct(product: unknown): product is SearchResponseProduct {
  return v.safeParse(searchResponseProductSchema, product).success;
}

const productObjectSchema = v.object({
  product: v.pipe(
    v.record(v.string(), v.unknown()),
    v.check(
      (val) => 'variants' in val && (typeof val.variants === 'object' || val.variants === false),
    ),
  ),
  shop: v.object({
    currencies: v.record(v.string(), v.unknown()),
    currency: v.string(),
  }),
});

/**
 * Type guard to validate if an object has the correct structure for a Laboratorium Discounter product object.
 * Checks for the presence of a product object with a variants property that is either
 * an object containing variant information or false.
 *
 * @category Typeguards
 * @param data - Object to validate as ProductObject
 * @returns Type predicate indicating if product is a valid ProductObject
 * @example
 * ```typescript
 * // Valid product object with variants
 * const validProduct = {
 *   product: {
 *     variants: {
 *       "1": { id: 1, title: "500g", price: 29.99 },
 *       "2": { id: 2, title: "1kg", price: 49.99 }
 *     }
 *   },
 *   shop: { currencies: { EUR: {} }, currency: "EUR" }
 * };
 *
 * if (isProductObject(validProduct)) {
 *   console.log("Valid product object with variants");
 *   console.log("Number of variants:", Object.keys(validProduct.product.variants).length);
 * }
 *
 * // Valid product object without variants
 * const noVariants = {
 *   product: { variants: false },
 *   shop: { currencies: { EUR: {} }, currency: "EUR" }
 * };
 *
 * if (isProductObject(noVariants)) {
 *   console.log("Valid product object without variants");
 * }
 * ```
 * @source
 */
export function isProductObject(data: unknown): data is LaboratoriumDiscounterProductObject {
  return v.safeParse(productObjectSchema, data).success;
}

const validSearchParamsSchema = v.object({
  limit: v.string(),
  format: v.string(),
});

/**
 * Type guard to validate if an object has the correct structure for Laboratorium Discounter search parameters.
 * Checks for the presence and correct types of required parameters including
 * limit (must be a valid number string) and format (must be "json").
 *
 * @category Typeguards
 * @param params - Parameters to validate
 * @returns Type predicate indicating if params are valid SearchParams
 * @example
 * ```typescript
 * // Valid search parameters
 * const validParams = {
 *   limit: "10",
 *   format: "json"
 * };
 *
 * if (isValidSearchParams(validParams)) {
 *   console.log("Valid search parameters");
 *   console.log("Limit:", validParams.limit);
 * }
 *
 * // Invalid search parameters (wrong types)
 * const wrongTypes = {
 *   limit: 10, // Should be string
 *   format: 123 // Should be "json"
 * };
 * if (!isValidSearchParams(wrongTypes)) {
 *   console.error("Invalid parameters - wrong property types");
 * }
 * ```
 * @source
 */
export function isValidSearchParams(params: unknown): params is LaboratoriumDiscounterSearchParams {
  return v.safeParse(validSearchParamsSchema, params).success;
}

/**
 * Class for retrieving search results and iterating over Laboratorium Discounter online
 * web store.
 *
 * @remarks
 * Laboratorium Discounters seems to use Lightspeed eCom (webshopapp) as their ecommerce platform, as
 * can be determined by loking at the shop.domains.main value of a search response, or
 * looking at where some of their assets are pulled from (cdn.webshopapp.com).
 *
 * Laboratorium Discounters API is pretty easy to use, and the search results are in JSON format.
 * It looks like any page (including home page) can be displayed in JSON format if you append
 * `?format=json` to the URL.
 * - {@link https://www.laboratoriumdiscounter.nl/en/search/acid?format=json | Search Results for "acid" (JSON)}
 *   - With the search results being found at `collection.products` and some other useful data at
 *    `gtag.events.view_item_list.items[]`.
 *
 * But to get the variants or other product specific data, you need to fetch the product details page.
 * - {@link https://www.laboratoriumdiscounter.nl/en/nitric-acid-5.html?format=json | Nitric acid (JSON)}
 *   - With all the product specific data found at `product` and variants at `product.variants`.
 *
 * Links:
 * - {@link https://www.laboratoriumdiscounter.nl | Laboratorium Discounters Home Page}
 * - {@link https://www.laboratoriumdiscounter.nl/en/sitemap/?format=json | Sitemap (JSON)}
 * - {@link https://www.laboratoriumdiscounter.nl/en/search/acid | Search Results for "acid"}
 * - {@link https://www.laboratoriumdiscounter.nl/en/search/acid?format=json | Search Results for "acid" (JSON)}
 * - {@link https://ecom-support.lightspeedhq.com/hc/en-us/articles/115002509593-3-g-AJAX-and-JSON | Lightspeed eCom Support - AJAX and JSON}
 *
 * \> [!IMPORTANT]
 * \>  Be careful that your scripts do not produce too many XHR calls. A few (2-3) calls per page or making
 * \> calls based on user input could be acceptable, but letting users do multiple calls in a short period of time
 * \> could see them BANNED from shops. Please only use these methods as workarounds in specific instances.
 *
 * @category Suppliers
 * @example
 * ```typescript
 * const supplier = new SupplierLaboratoriumDiscounter();
 * await supplier.execute((product) => {
 *   console.log(product);
 * });
 * ```
 * @source
 */
export class SupplierLaboratoriumDiscounter
  extends SupplierBase<LaboratoriumDiscounterProductObject, Product>
  implements ISupplier
{
  // Name of supplier (for display purposes)
  public static readonly supplierName: string = 'Laboratorium Discounter';

  // Base URL for HTTP(s) requests
  public static readonly baseURL: string = 'https://www.laboratoriumdiscounter.nl';

  // Shipping scope for Laboratorium Discounter
  public static readonly shipping: ShippingRange = 'domestic';

  // The country code of the supplier.
  public static readonly country: CountryCode = 'NL';

  // The payment methods accepted by the supplier.
  public static readonly paymentMethods: PaymentMethod[] = ['mastercard', 'visa', 'paypal', 'ach'];

  // Specific products can be refetched by id, so they can be watched for price drops.
  public static readonly supportsPriceAlerts: boolean = true;

  // Override the type of queryResults to use our specific type
  protected queryResults: Array<LaboratoriumDiscounterProductObject> = [];

  // Lightspeed/webshopapp shop id, captured from the search response so product
  // images can be built from `collection.products[id].image` in the search phase
  // (the image then survives even if the per-product detail fetch fails).
  protected shopId?: number;

  // Resolved once per search: the user's two-letter language code for SDS selection.
  private userLanguageCode?: string;

  // Used to keep track of how many requests have been made to the supplier.
  protected httpRequstCount: number = 0;

  // HTTP headers used as a basis for all queries.
  protected headers: HeadersInit = {
    accept: [
      'text/html',
      'application/xhtml+xml',
      'application/xml;q=0.9',
      'image/avif',
      'image/webp',
      'image/apng',
      '*/*;q=0.8',
    ].join(','),
    'accept-language': 'en-US,en;q=0.6',
    'cache-control': 'no-cache',
    pragma: 'no-cache',
    'x-requested-with': 'XMLHttpRequest',
  };

  /**
   * Derives the unique product key from a Laboratorium Discounter product
   * object: its `id` (the same value passed to `.setID`), stable across the
   * query→detail transition.
   * @param data - The raw Laboratorium Discounter search-response product
   * @returns The product's id
   * @example
   * ```typescript
   * this.getUniqueProductKey(product); // "8901234"
   * ```
   * @source
   */
  protected getUniqueProductKey(data: LaboratoriumDiscounterSearchResponseProduct): string {
    return String(data.id);
  }

  /**
   * Category IDs to include in the search (and including any that aren't in these
   * categories or their sub-categories).
   * @source
   */
  protected readonly categoryIds: number[] = [
    // The "root" category for most of  the below is category 9319956 ("chemicals"),
    // but that also includes categories like ion-exchangers, natural oils, etc. So
    // well keep it to the sub-categories that were certain only store reagents (or
    // any source or quality).)
    9319959, // chemicals/a-z
    11521218, // TCI chemicals (chemicals/tci-chemicals)
    9781324, // own-brand-products/chemicals
    11064117, // chemicals/food-grade-pharma/fine-chemicals
    9718743, // Elements (chemicals/elements)
    11064112, // Food grade / Pharma (chemicals/food-grade-pharma)
    11720203, // Ultra Pure Grade Chemicals (chemicals/ultra-pure-grade-chemicals)
  ];

  /**
   * Constructs the query parameters for a product search request
   * @param limit - The maximum number of results to query for
   * @returns Object containing all required search parameters
   * @example
   * ```typescript
   * const params = this.makeQueryParams(20);
   * // Returns: { limit: "20", format: "json" }
   *
   * // Use in search request
   * const response = await this.httpGetJson({
   *   path: "/search/chemical",
   *   params: this.makeQueryParams(20)
   * });
   * ```
   * @source
   */
  protected makeQueryParams(limit?: number): LaboratoriumDiscounterSearchParams {
    return {
      format: 'json',
      limit: String(limit ?? 100),
    };
  }

  /**
   * Executes a product search query and returns matching products
   * @param query - Search term to look for
   * @param limit - The maximum number of results to query for
   * @returns Promise resolving to array of product objects or void if search fails
   * @example
   * ```typescript
   * // Search for sodium chloride with a limit of 10 results
   * const products = await this.queryProducts("sodium chloride", 10);
   * if (products) {
   *   console.log(`Found ${products.length} products`);
   *   for (const product of products) {
   *     const builtProduct = await product.build();
   *     console.log(builtProduct.title, builtProduct.price);
   *   }
   * } else {
   *   console.log("No products found or search failed");
   * }
   * ```
   * @source
   */
  protected async queryProducts(
    query: string,
    limit: number = this.limit,
  ): Promise<ProductBuilder<Product>[] | void> {
    const params = this.makeQueryParams();
    if (!isValidSearchParams(params)) {
      this.logger.warn('Invalid search parameters', { params });
      return;
    }

    const searchRequest: unknown = await this.httpGetJson({
      path: `/en/search/${urlencode(query)}/`, // Leave trailing slash, otherwise will 301
      params,
    });

    if (!isSearchResponseOk(searchRequest)) {
      this.logger.warn('Bad search response', { searchRequest });
      return;
    }

    // Capture the shop id so product images can be constructed in the search phase.
    if (typeof searchRequest.shop.id === 'number') {
      this.shopId = searchRequest.shop.id;
    }

    const rawSearchResults = Object.values(searchRequest.collection.products);

    const fuzzFiltered = this.fuzzyFilterAst<SearchResponseProduct>(rawSearchResults);
    this.logger.debug('Applied fuzzy filter to search results', {
      query,
      searchRequest,
      rawSearchResults,
      fuzzFiltered,
    });
    const grouped = this.groupVariants<SearchResponseProduct>(fuzzFiltered);
    this.logger.debug('Grouped fuzzy-filtered results by variant', {
      query,
      searchRequest,
      rawSearchResults,
      fuzzFiltered,
      grouped,
    });
    return this.initProductBuilders(grouped.slice(0, limit));
  }

  /**
   * Selects the title of a product from the search response
   * @param data - Product object from search response
   * @returns Title of the product
   * @source
   */
  protected titleSelector(data: SearchResponseProduct): string {
    return data.title;
  }

  /**
   * Initialize product builders from Laboratorium Discounter search response data.
   * Transforms product listings into ProductBuilder instances, handling:
   * - Basic product information (title, URL, supplier)
   * - Product descriptions and content
   * - Product IDs and SKUs
   * - Availability status
   * - CAS number extraction from product content
   * - Quantity parsing from variant information
   * - Product codes and EANs
   *
   * @param data - Array of product listings from search results
   * @returns Array of ProductBuilder instances initialized with product data
   * @example
   * ```typescript
   * const results = await this.queryProducts("sodium chloride");
   * if (results) {
   *   const builders = this.initProductBuilders(results);
   *   // Each builder contains parsed product data
   *   for (const builder of builders) {
   *     const product = await builder.build();
   *     console.log({
   *       title: product.title,
   *       price: product.price,
   *       quantity: product.quantity,
   *       uom: product.uom,
   *       cas: product.cas
   *     });
   *   }
   * }
   * ```
   * @source
   */
  protected initProductBuilders(
    data: LaboratoriumDiscounterSearchResponseProduct[],
  ): ProductBuilder<Product>[] {
    //this.logger.debug("initProductBuilders data:", { data });
    return mapDefined(data, (product) => {
      //this.logger.debug("initProductBuilders product:", { product });
      const productBuilder = new ProductBuilder(this.baseURL);

      const quantity = firstMap(parseQuantity, [
        product.title,
        product.description,
        product.variant,
      ]);

      if (isQuantityObject(quantity)) {
        productBuilder.setQuantity(quantity.quantity, quantity.uom);
      }

      productBuilder
        .setBasicInfo(product.title, product.url, this.supplierName)
        .setMatchPercentage(this.matchScoreOf(product))
        .setDescription(product.description)
        .setID(product.id)
        .setCacheKey(this.getUniqueProductKey(product))
        .setAvailability(product.available)
        .setSku(product.sku)
        .setUUID(product.code)
        //.setPricing(product.price.price, product?.currency as string, CURRENCY_SYMBOL_MAP.EUR)
        //.setQuantity(product.variant)
        // The search `variant` field embeds the CAS (e.g. "Variant,500 g,CAS,1762-95-4");
        // setCAS extracts the number from the free text itself.
        .setCAS(product.variant)
        // The purity is usually baked into the title (e.g. "Sodium bicarbonate 99% foodgrade").
        .setPurity(parsePurity(product.title));

      // Build the product image from the shop id + image id in the search response so it is
      // populated even when the per-product detail fetch later fails.
      if (this.shopId !== undefined && typeof product.image === 'number' && product.image > 0) {
        productBuilder
          .setImage(
            `https://cdn.webshopapp.com/shops/${this.shopId}/files/${product.image}/image.jpeg`,
          )
          .setThumbnail(
            `https://cdn.webshopapp.com/shops/${this.shopId}/files/${product.image}/120x120x2/image.jpeg`,
          );
      }
      return productBuilder;
    });
  }

  private metaAvailabilityToAvailability(availability: string): Availability {
    switch (availability) {
      case 'http://schema.org/InStock':
        return AVAILABILITY.IN_STOCK;
      case 'http://schema.org/OutOfStock':
        return AVAILABILITY.OUT_OF_STOCK;
      case 'http://schema.org/LimitedAvailability':
        return AVAILABILITY.LIMITED_STOCK;
      case 'http://schema.org/PreOrder':
        return AVAILABILITY.PRE_ORDER;
      case 'http://schema.org/BackOrder':
        return AVAILABILITY.BACKORDER;
      case 'http://schema.org/Discontinued':
        return AVAILABILITY.DISCONTINUED;
      default:
        this.logger.warn('Unknown availability - Defaulting to UNKNOWN', { availability });
        return AVAILABILITY.UNKNOWN;
    }
  }

  /**
   * Fetches the product detail HTML page and parses pricing, metadata and variants
   * out of the rendered markup. Used as a fallback when the JSON endpoint does not
   * return a valid product object.
   * @param builder - The ProductBuilder to populate with parsed data
   * @returns Promise resolving to the populated builder, or void if the fetch failed
   * @source
   */
  private async getProductDataFromHTML(
    builder: ProductBuilder<Product>,
  ): Promise<ProductBuilder<Product> | void> {
    // The builder stores absolute URLs, so extract just the pathname
    // before applying the locale prefix.
    let urlPath = builder.get('url');
    if (isFullURL(urlPath)) {
      urlPath = new URL(urlPath).pathname.replace(/^\//, '');
    }
    const path = urlPath.startsWith('en/') ? urlPath : `en/${urlPath}`;
    const url = new URL(path, this.baseURL);
    const productResponse = await this.httpGetHtml({
      path: String(url),
    });
    if (!productResponse) {
      this.logger.warn('No product response', { url });
      return;
    }
    const parsedHTML = createDOM(productResponse);
    // Apply each meta tag straight to the builder via its validating setter, rather than
    // accumulating a plain object and handing it to setData.
    for (const meta of Array.from(parsedHTML.querySelectorAll('div[itemscope] > meta'))) {
      const property = meta.getAttribute('itemprop');
      if (!property) continue;
      const content = meta.getAttribute('content') ?? '';
      switch (property) {
        case 'url':
          builder.setURL(content);
          break;
        case 'sku':
          builder.setSku(content);
          break;
        case 'name':
          builder.setTitle(content);
          break;
        case 'description':
          builder.setDescription(content);
          // The description is a comma-separated spec list. Its first chunk is a cleaner title
          // than the `name` meta (so it intentionally overrides it); later chunks carry the CAS
          // and a "min. NN%" concentration. setCAS extracts the number from its chunk itself.
          content.split(', ').forEach((val, idx) => {
            if (idx === 0) builder.setTitle(val);
            else if (val.includes('CAS-No')) builder.setCAS(val);
            else if (val.includes('min.') && val.includes('%'))
              builder.setConcentration(`${val.split(' ')[1]}%`);
          });
          break;
        case 'price':
          builder.setPrice(content);
          break;
        case 'priceCurrency':
          builder.setCurrencyCode(content).setCurrencySymbol(CURRENCY_SYMBOL_MAP[content]);
          break;
        case 'availability':
          builder.setAvailability(this.metaAvailabilityToAvailability(content));
          break;
      }
    }

    const variants =
      mapDefined(
        Array.from(parsedHTML.querySelectorAll('#bulkProduct > .customOptions')),
        (e) =>
          ({
            price:
              parsePrice(
                e
                  .querySelector(
                    '.variant-costPrice > div > .productPrice > .product-price.incl > span',
                  )
                  ?.textContent?.trim() ?? '',
              )?.price ?? 0,
            quantity:
              parseQuantity(e.querySelector('.variant-title > span')?.textContent?.trim() ?? '')
                ?.quantity ?? 0,
            uom:
              parseQuantity(e.querySelector('.variant-title > span')?.textContent?.trim() ?? '')
                ?.uom ?? '',
            sku:
              Array.from(e.querySelectorAll('table td'))
                ?.find((td) => td.textContent?.trim() === 'SKU')
                ?.nextElementSibling?.textContent?.trim() ?? '',
          }) satisfies Variant,
      ) ?? [];

    // Hoist the first variant onto the top-level product — its price/sku/quantity/uom take
    // precedence over the meta values — and keep the rest as the variant list.
    const primary = variants.shift();
    if (primary) {
      builder.setPrice(primary.price).setSku(primary.sku);
      if (primary.quantity && primary.uom) {
        builder.setQuantity(primary.quantity, primary.uom);
      }
    }
    builder.setVariants(variants);

    this.logger.debug('Parsing product data from HTML', { builder });
    return builder;
  }

  /**
   * Builds the language-prefixed path of a product's page, which also serves its JSON.
   * @param builder - The product's builder
   * @returns The path, without a leading slash
   * @example
   * ```typescript
   * this.getProductPagePath(builder); // "en/nitric-acid-5.html"
   * ```
   * @source
   */
  private getProductPagePath(builder: ProductBuilder<Product>): string {
    // The builder stores absolute URLs, so extract just the pathname
    // before applying the locale prefix.
    let urlPath = builder.get('url');
    if (isFullURL(urlPath)) {
      urlPath = new URL(urlPath).pathname.replace(/^\//, '');
    }
    return urlPath.startsWith('en/') ? urlPath : `en/${urlPath}`;
  }

  /**
   * Fetches product data from the JSON product endpoint and populates the builder
   * with pricing and variants. Returns void if the response is missing or fails the
   * product typeguard, signaling the caller to fall back to HTML scraping.
   * @param builder - The ProductBuilder to populate with parsed data
   * @returns Promise resolving to the populated builder, or void on failure
   * @example
   * ```typescript
   * const populated = await this.getProductDataFromJSON(builder);
   * ```
   * @source
   */
  private async getProductDataFromJSON(
    builder: ProductBuilder<Product>,
  ): Promise<ProductBuilder<Product> | void> {
    const path = this.getProductPagePath(builder);
    const productResponse = await this.httpGetJson({
      path,
      params: { format: 'json' },
    });
    return this.applyProductJSON(builder, productResponse, path);
  }

  /**
   * Refetches a product from the JSON product endpoint for a price check. Unlike
   * `getProductDataFromJSON` it surfaces HTTP errors, so a product the shop no longer has
   * (404) is told apart from a failed request, and it has no HTML fallback.
   * @param builder - A builder seeded from the product's ref
   * @returns Promise resolving to the populated builder, or void when the response is unusable
   * @throws SupplierHttpError when the request fails, e.g. 404 for a removed product
   * @example
   * ```typescript
   * const populated = await this.refetchProductJSON(builder);
   * ```
   * @source
   */
  private async refetchProductJSON(
    builder: ProductBuilder<Product>,
  ): Promise<ProductBuilder<Product> | void> {
    const path = this.getProductPagePath(builder);
    const response = await this.httpGet({
      path,
      params: { format: 'json' },
      headers: { accept: 'application/json,text/plain,*/*' },
    });
    const productResponse: unknown = await response?.json();
    return this.applyProductJSON(builder, productResponse, path);
  }

  /**
   * Applies a JSON product response to the builder: its price, variants and content specs.
   * @param builder - The ProductBuilder to populate with parsed data
   * @param productResponse - The parsed JSON response
   * @param path - The path it came from, for logging
   * @returns Promise resolving to the populated builder, or void when the response isn't a product
   * @example
   * ```typescript
   * await this.applyProductJSON(builder, response, 'en/nitric-acid-5.html');
   * ```
   * @source
   */
  private async applyProductJSON(
    builder: ProductBuilder<Product>,
    productResponse: unknown,
    path: string,
  ): Promise<ProductBuilder<Product> | void> {
    if (!productResponse || !isProductObject(productResponse)) {
      this.logger.warn('Invalid JSON product data - did not pass typeguard', {
        path,
        productResponse,
      });
      return;
    }

    const productData = productResponse.product;
    const currency = productResponse.shop.currencies[productResponse.shop.currency];
    builder.setPricing(productData.price.price, currency.code, currency.symbol);
    if (isPopulatedObject(productData.variants)) {
      for (const variant of Object.values(productData.variants)) {
        if (variant.active === false) continue;
        const quantity = parseQuantity(variant.title);
        if (!isQuantityObject(quantity)) {
          this.logger.warn('Invalid quantity - skipping', {
            parsedValue: variant.title,
            variant,
            builder,
            productResponse,
          });
          continue;
        }

        if (quantity.quantity === builder.get('quantity')) {
          this.logger.debug('Quantity already exists - skipping', {
            quantity: quantity.quantity,
            builder,
            productResponse,
          });
          continue;
        }

        builder.addVariant({
          id: variant.id,
          uuid: variant.code,
          sku: variant.sku,
          title: variant.title,
          price: variant.price.price,
          quantity: quantity.quantity,
          uom: quantity.uom,
          availability: variant.stock
            ? typeof variant.stock === 'object'
              ? ((stock) => {
                  if (stock.available) return AVAILABILITY.IN_STOCK;
                  if (stock.on_stock) return AVAILABILITY.IN_STOCK;
                  if (stock.allow_backorders) return AVAILABILITY.BACKORDER;
                  this.logger.warn('Unknown availability stock - Defaulting to UNKNOWN', {
                    path,
                    stock: variant.stock,
                    variant,
                  });
                  return AVAILABILITY.UNKNOWN;
                })(variant.stock)
              : undefined
            : undefined,
        });
      }
    }

    // The product description HTML (`content`) carries the chemical specs (formula, molar mass,
    // CAS) and the SDS document links — parse what's there onto the builder.
    if (typeof productData.content === 'string' && productData.content.length > 0) {
      await this.applyContentSpecs(builder, productData.content);
    }

    return builder;
  }

  /**
   * Parses the product `content` HTML for chemical specs and SDS documents and applies them to the
   * builder: the empirical formula, the molar mass (as molecular weight), the CAS number, and the
   * SDS document in the user's preferred language (falling back to English).
   *
   * @param builder - The ProductBuilder to populate.
   * @param content - The product `content` HTML string from the detail response.
   * @returns A promise that resolves once the specs have been applied.
   * @example
   * ```typescript
   * await this.applyContentSpecs(builder, productData.content);
   * // builder now has formula "NaOH", moleweight 40, CAS "1310-73-2", and an SDS URL
   * ```
   * @source
   */
  private async applyContentSpecs(
    builder: ProductBuilder<Product>,
    content: string,
  ): Promise<void> {
    // parseChemicalSpecs recognizes this catalog's "Molar mass (M) 149,19 g/mol" label (including
    // the European comma decimal) via findMolarMass, so the formula and molar mass come from it.
    const specs = parseChemicalSpecs(content);
    if (specs.formula) {
      // parseChemicalSpecs strips <sub> markup, so the formula arrives as plain ASCII (e.g.
      // "C6H15NO3.H3PO4"); format it with subscripts and adduct dots. If a formula ever comes
      // through still tagged, defer to setFormula's existing HTML handling.
      const formula = specs.formula.includes('<sub>')
        ? specs.formula
        : formatFormula(specs.formula);
      builder.setFormula(formula);
    }
    if (specs.molecularWeight !== undefined) {
      builder.setMoleweight(specs.molecularWeight);
    }

    // setCAS extracts the number from free text (e.g. "CAS No. [1310-73-2]").
    builder.setCAS(content);

    const sdsUrl = this.pickSdsUrl(content, await this.getUserLanguageCode());
    if (sdsUrl) {
      builder.setSDSUrl(sdsUrl);
    }
  }

  /**
   * Picks the best SDS document URL from the product content HTML for the given language. SDS links
   * are tagged with a language both in their visible text (e.g. "… Pure (EN)") and their filename
   * (e.g. "sdb-9356-gb-en.pdf"). Returns the match for `language`, else the English document, else
   * the first SDS found; `undefined` when the content has no SDS links.
   *
   * @param content - The product `content` HTML string.
   * @param language - The two-letter language code to prefer (e.g. "nl", "en").
   * @returns The chosen SDS URL, or `undefined` when none are present.
   * @example
   * ```typescript
   * this.pickSdsUrl(content, "fr"); // "https://cdn.webshopapp.com/.../sdb-9356-fr-fr.pdf"
   * this.pickSdsUrl(content, "ja"); // falls back to the English SDS
   * ```
   * @source
   */
  private pickSdsUrl(content: string, language: string): string | undefined {
    const byLanguage = new Map<string, string>();
    for (const match of content.matchAll(/<a[^>]+href="([^"]+\.pdf)"[^>]*>([^<]*)<\/a>/gi)) {
      const [, href, text] = match;
      // Only safety-data-sheet links (text says "SDS"/"MSDS", filename uses "sdb"/"sds").
      if (!/\b(?:m?sds)\b/i.test(text) && !/sd[bs]/i.test(href)) {
        continue;
      }
      // Language comes from the trailing "(XX)" tag, or the second code in the filename
      // (e.g. "gb-en" -> "en", "nl-nl" -> "nl").
      const lang = (
        text.match(/\(([A-Za-z]{2})\)\s*$/)?.[1] ??
        href.match(/-[a-z]{2}-([a-z]{2})\.pdf$/i)?.[1] ??
        ''
      ).toLowerCase();
      if (lang && !byLanguage.has(lang)) {
        byLanguage.set(lang, href);
      }
    }

    if (byLanguage.size === 0) {
      return undefined;
    }
    return byLanguage.get(language) ?? byLanguage.get('en') ?? [...byLanguage.values()][0];
  }

  /**
   * Resolves the user's two-letter language code from their saved settings, falling back to the
   * browser UI language. Mirrors the approach used by other suppliers that select language-specific
   * documents.
   *
   * @returns A promise resolving to the lowercase two-letter language code (e.g. "en", "nl").
   * @example
   * ```typescript
   * await this.getUserLanguageCode(); // "en"
   * ```
   * @source
   */
  private async getUserLanguageCode(): Promise<string> {
    if (this.userLanguageCode !== undefined) {
      return this.userLanguageCode;
    }
    let language = getUserLanguage();
    try {
      const stored = await cstorage.local.get([CACHE.USER_SETTINGS]);
      const settings = (stored?.[CACHE.USER_SETTINGS] ?? {}) as Partial<UserSettings>;
      language = settings.language ?? language;
    } catch (error) {
      this.logger.debug('Failed to read user language setting, falling back', { error });
    }
    this.userLanguageCode = language.split(/[-_]/)[0].toLowerCase();
    return this.userLanguageCode;
  }

  /**
   * Fetches product data for a given product builder. Tries the JSON endpoint
   * first, then falls back to scraping the HTML product page.
   * @param product - Product builder to fetch data for
   * @returns Promise resolving to product builder or void if data fetch fails
   * @source
   */
  protected async getProductData(
    product: ProductBuilder<Product>,
  ): Promise<ProductBuilder<Product> | void> {
    return this.getProductDataWithCache(product, async (builder) => {
      const jsonResponse = await this.getProductDataFromJSON(builder);
      if (jsonResponse) return jsonResponse;
      this.logger.debug('getProductDataFromJSON failed - falling back to HTML scraping', {
        builder,
      });
      const htmlResponse = await this.getProductDataFromHTML(builder);
      this.logger.debug('Parsed product data from HTML', { htmlResponse });
      return htmlResponse;
    });
  }

  /**
   * Refetches watched products from their JSON pages, one request each. It skips the HTML
   * fallback, so a product whose JSON is unusable fails rather than being scraped.
   * @param refs - The watched products
   * @returns The builders found, and the `cacheKey`s whose request failed
   * @example
   * ```typescript
   * const { builders } = await this.queryProductsById(refs);
   * ```
   * @source
   */
  protected override async queryProductsById(
    refs: readonly ProductRef[],
  ): Promise<ProductLookup<Product>> {
    return this.refreshViaDetail(refs, (builder) => this.refetchProductJSON(builder));
  }
}
