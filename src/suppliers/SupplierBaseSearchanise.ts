import { assertResponse, SupplierHttpError } from '@/helpers/supplierErrors';
import { CACHE } from '@/constants/common';
import { findCAS } from '@/helpers/cas';
import { getErrorMessage, isExpectedAbort } from '@/helpers/exceptions';
import type { ProductLookup, ProductRef } from '@/helpers/productRef';
import { parseQuantity } from '@/helpers/quantity';
import { findMolarity, findMolarMass, findPurity } from '@/helpers/science';
import { firstMap, mapDefined } from '@/helpers/utils';
import { ProductBuilder } from '@/utils/ProductBuilder';
import { cstorage } from '@/utils/storage';
import { SupplierBase } from './SupplierBase';
import * as v from 'valibot';

/**
 * Represents a category in the Searchanise store.
 * Categories are used to organize products into logical groups.
 *
 * @example
 * ```typescript
 * const category: ItemCategory = {
 *   category_id: "123",
 *   title: "Laboratory Chemicals",
 *   link: "/collections/lab-chemicals",
 *   image_link: "/images/lab-chemicals.jpg",
 *   description: "High purity chemicals for laboratory use"
 * };
 * ```
 */
export interface ItemCategory {
  /**
   * Unique identifier for the category.
   * Used to reference this category in collections and filtering.
   * @example "123456789"
   */
  category_id: string;

  /**
   * Display title of the category.
   * Used in navigation and category listings.
   * @example "Laboratory Chemicals"
   */
  title: string;

  /**
   * URL path to the category's listing page.
   * Can be relative to the store's base URL.
   * @example "/collections/lab-chemicals"
   */
  link: string;

  /**
   * URL to the category's featured image.
   * Used in category listings and navigation.
   * @example "/images/categories/lab-chemicals-banner.jpg"
   */
  image_link: string;

  /**
   * Detailed description of the category.
   * Used on category landing pages and SEO.
   * @example "Browse our selection of high-purity laboratory chemicals"
   */
  description: string;
}

/**
 * Represents a page in the Searchanise store.
 * Pages are static content like About Us, Contact, Terms of Service, etc.
 *
 * @example
 * ```typescript
 * const page: StorePage = {
 *   page_id: "about-us",
 *   title: "About Our Company",
 *   link: "/pages/about-us",
 *   image_link: "/images/about-banner.jpg",
 *   description: "Learn about our history and mission"
 * };
 * ```
 */
export interface StorePage {
  /**
   * Unique identifier for the page.
   * Used in URLs and internal references.
   * @example "about-us-123"
   */
  page_id: string;

  /**
   * Display title of the page.
   * Used in navigation and page header.
   * @example "About Our Company"
   */
  title: string;

  /**
   * URL path to the page.
   * Can be relative to the store's base URL.
   * @example "/pages/about-us"
   */
  link: string;

  /**
   * URL to the page's featured image.
   * Used in page headers and navigation.
   * @example "/images/pages/about-banner.jpg"
   */
  image_link: string;

  /**
   * Detailed description or content summary of the page.
   * Used for SEO and page previews.
   * @example "Learn about our company's history, mission, and commitment to quality"
   */
  description: string;
}

/**
 * Represents product options in Searchanise.
 * Options are customizable aspects of a product like size, color, etc.
 * Uses an index signature to allow any string key with various value types.
 *
 * @example
 * ```typescript
 * const option: ProductOption = {
 *   Size: "500g",
 *   Purity: "99.9%",
 *   Grade: "ACS",
 *   IsHazardous: true,
 *   OrderLimit: 5
 * };
 * ```
 */
export interface ProductOption {
  /**
   * Dynamic key-value pairs for product options.
   * Keys are option names and values can be strings, numbers, or booleans.
   * Undefined is allowed to represent unset options.
   */
  [key: string]: string | number | boolean | undefined;
}

/**
 * Represents a product variant in Searchanise.
 * Variants are specific combinations of product options that can be purchased.
 *
 * @example
 * ```typescript
 * const variant: SearchaniseProductVariant = {
 *   variant_id: "123456",
 *   sku: "CHEM-NACL-500G",
 *   barcode: "123456789012",
 *   price: 29.99,
 *   list_price: "34.99",
 *   taxable: "true",
 *   options: { Size: "500g", Purity: "99.9%" },
 *   available: "true",
 *   quantity_total: "100",
 *   link: "/products/sodium-chloride-500g"
 * };
 * ```
 */
export interface SearchaniseProductVariant {
  /**
   * Unique identifier for the variant.
   * Used in cart operations and variant selection.
   * @example "123456789"
   */
  variant_id: string;

  /**
   * Stock Keeping Unit for the variant.
   * Merchant-defined unique identifier.
   * @example "CHEM-NACL-500G"
   */
  sku: string;

  /**
   * Universal Product Code or similar barcode.
   * Used for inventory tracking.
   * @example "123456789012"
   */
  barcode: string;

  /**
   * Current selling price of the variant.
   * Numeric value without currency symbol.
   * @example 29.99
   */
  price: number;

  /**
   * Original or MSRP price before any discounts.
   * String value that may include currency symbol.
   * @example "34.99"
   */
  list_price: string;

  /**
   * Whether the variant is subject to tax calculations.
   * String representation of boolean.
   * @example "true"
   */
  taxable: string;

  /**
   * Set of options that define this variant.
   * Key-value pairs of option names and values.
   */
  options: ProductOption;

  /**
   * Whether the variant is currently available for purchase.
   * String representation of boolean.
   * @example "true"
   */
  available: string;

  /**
   * Array of variant metafields used for search functionality.
   * Contains additional variant data for search indexing.
   */
  search_variant_metafields_data: string[];

  /**
   * Array of variant metafields used for filtering.
   * Contains additional variant data for filter operations.
   */
  filter_variant_metafields_data: string[];

  /**
   * URL to the variant's primary image.
   * Used in product listings and detail pages.
   * @example "/images/products/sodium-chloride-500g.jpg"
   */
  image_link: string;

  /**
   * Alternative text for the variant's image.
   * Used for accessibility and SEO.
   * @example "500g bottle of Sodium Chloride, ACS Grade"
   */
  image_alt: string;

  /**
   * Total quantity available in inventory.
   * String representation of numeric value.
   * @example "100"
   */
  quantity_total: string;

  /**
   * URL path to the variant's detail page.
   * Can be relative to the store's base URL.
   * @example "/products/sodium-chloride?variant=123456789"
   */
  link: string;
}

/**
 * Represents a product item in Searchanise.
 * Contains all the information needed to display and sell a product.
 *
 * @example
 * ```typescript
 * const product: ItemListing = {
 *   product_id: "123456",
 *   title: "Sodium Chloride",
 *   description: "High purity NaCl",
 *   price: "29.99",
 *   vendor: "ChemSupplier",
 *   shopify_variants: [{
 *     sku: "CHEM-NACL-500G",
 *     price: 29.99,
 *     quantity_total: "100"
 *   }]
 * };
 * ```
 */
export interface ItemListing {
  /**
   * Unique identifier for the product in Searchanise.
   * Used for product operations and URLs.
   * @example "123456789"
   */
  product_id: string;

  /**
   * Original product identifier from external system.
   * Used for synchronization with other platforms.
   * @example "EXT-123456"
   */
  original_product_id: string;

  /**
   * Display title of the product.
   * Used in product listings and detail pages.
   * @example "Sodium Chloride, ACS Grade"
   */
  title: string;

  /**
   * Detailed description of the product.
   * Used on product detail pages and for SEO.
   * @example "High purity sodium chloride suitable for laboratory use"
   */
  description: string;

  /**
   * URL path to the product's detail page.
   * Can be relative to the store's base URL.
   * @example "/products/sodium-chloride-acs"
   */
  link: string;

  /**
   * Current selling price of the product.
   * String value that may include currency symbol.
   * @example "29.99"
   */
  price: string;

  /**
   * Original or MSRP price before any discounts.
   * String value that may include currency symbol.
   * @example "34.99"
   */
  list_price: string;

  /**
   * Available quantity of the product.
   * String representation of numeric value.
   * @example "100"
   */
  quantity: string;

  /**
   * Product code or SKU.
   * Merchant-defined unique identifier.
   * @example "CHEM-NACL-500G"
   */
  product_code: string;

  /**
   * URL to the product's main image.
   * Used in listings and detail pages.
   * @example "/images/products/sodium-chloride.jpg"
   */
  image_link: string;

  /**
   * Name of the product vendor or manufacturer.
   * Used for filtering and display. Absent on some storefronts.
   * @example "ChemSupplier Inc."
   */
  vendor?: string;

  /**
   * Discount information for the product.
   * String representation of discount details.
   * @example "Save 15%"
   */
  discount: string;

  /**
   * ID used for adding the product to cart.
   * Used in cart operations.
   * @example "add-123456789"
   */
  add_to_cart_id: string;

  /**
   * Total number of reviews for the product.
   * String representation of numeric value.
   * @example "42"
   */
  total_reviews: string;

  /**
   * Average review score for the product.
   * String representation of numeric value.
   * @example "4.5"
   */
  reviews_average_score: string;

  /**
   * Array of product variants.
   * Contains detailed variant information.
   */
  shopify_variants?: SearchaniseProductVariant[];

  /**
   * Array of product image URLs.
   * Used for product galleries.
   */
  shopify_images: string[];

  /**
   * Optional array of alt text for product images.
   * Used for accessibility and SEO.
   */
  shopify_images_alt?: string[];

  /**
   * Product tags for categorization and filtering.
   * Comma-separated string of tags.
   * @example "chemicals,laboratory,ACS grade"
   */
  tags: string;
}

/**
 * Represents the response from a Searchanise search query.
 * Contains paginated results for products, categories, and pages.
 *
 * @example
 * ```typescript
 * const response: SearchResponse = {
 *   totalItems: 100,
 *   startIndex: 0,
 *   itemsPerPage: 20,
 *   currentItemCount: 20,
 *   items: [], // product items
 *   categories: [], // category items
 *   pages: [] // page items
 * };
 * ```
 */
export interface SearchResponse {
  /**
   * Total number of items matching the search criteria.
   * Used for pagination calculations.
   * @example 100
   */
  totalItems: number;

  /**
   * Starting index of the current result set.
   * Zero-based index for pagination.
   * @example 20
   */
  startIndex: number;

  /**
   * Number of items per page.
   * Controls result set size.
   * @example 20
   */
  itemsPerPage: number;

  /**
   * Starting index for pages in the result set.
   * Zero-based index for page pagination.
   * @example 0
   */
  pageStartIndex: number;

  /**
   * Total number of pages matching the search.
   * Used for page pagination calculations.
   * @example 3
   */
  totalPages: number;

  /**
   * Array of product item listings returned by the search.
   * May contain null entries that need to be filtered out.
   */
  items?: (ItemListing | null)[];
}

/**
 * Represents the query parameters for a Searchanise search request.
 * Controls search behavior and result formatting.
 *
 * @example
 * ```typescript
 * const params: QueryParams = {
 *   api_key: "shop_api_key_123",
 *   q: "sodium chloride",
 *   maxResults: 20,
 *   items: true,
 *   pages: false,
 *   output: "json"
 * };
 * ```
 */
export interface QueryParams extends RequestParams {
  /**
   * API key for authentication.
   * Required for accessing the Searchanise API.
   * @example "shop_api_key_123"
   */
  api_key: string;

  /**
   * Search query string.
   * Terms to search for in products, categories, and pages.
   * @example "sodium chloride"
   */
  q: string;

  /**
   * Maximum number of results to return.
   * Limits total result set size.
   * @example 20
   */
  maxResults?: number;

  /**
   * Starting index for results.
   * Zero-based index for pagination.
   * @example 0
   */
  startIndex?: number;

  /**
   * Whether to include items in results.
   * Controls product inclusion in response.
   * @example true
   */
  items?: boolean;

  /**
   * Whether to include pages in results.
   * Controls static page inclusion in response.
   * @example false
   */
  pages?: boolean;

  /**
   * Whether to include facets in results.
   * Controls faceted navigation data in response.
   * @example true
   */
  facets?: boolean;

  /**
   * Whether to include categories in results.
   * Controls category inclusion in response.
   * @example true
   */
  categories?: boolean;

  /**
   * Whether to include suggestions in results.
   * Controls search suggestions in response.
   * @example true
   */
  suggestions?: boolean;

  /**
   * Whether to include vendors in results.
   * Controls vendor facet inclusion in response.
   * @example true
   */
  vendors?: boolean;

  /**
   * Whether to include tags in results.
   * Controls tag facet inclusion in response.
   * @example true
   */
  tags?: boolean;

  /**
   * Starting index for pages.
   * Zero-based index for page pagination.
   * @example 0
   */
  pageStartIndex?: number;

  /**
   * Maximum number of pages to return.
   * Limits page result set size.
   * @example 5
   */
  pagesMaxResults?: number;

  /**
   * Starting index for categories.
   * Zero-based index for category pagination.
   * @example 0
   */
  categoryStartIndex?: number;

  /**
   * Maximum number of categories to return.
   * Limits category result set size.
   * @example 10
   */
  categoriesMaxResults?: number;

  /**
   * Maximum number of suggestions to return.
   * Limits suggestion result set size.
   * @example 5
   */
  suggestionsMaxResults?: number;

  /**
   * Maximum number of vendors to return.
   * Limits vendor facet result set size.
   * @example 20
   */
  vendorsMaxResults?: number;

  /**
   * Maximum number of tags to return.
   * Limits tag facet result set size.
   * @example 50
   */
  tagsMaxResults?: number;

  /**
   * Output format for the response.
   * Controls response serialization format.
   * @example "json"
   */
  output?: string;

  /**
   * Timestamp for cache busting.
   * Unix timestamp in milliseconds.
   * @example 1625097600000
   */
  _: number;
}

/**
 * Represents a Searchanise product variant
 */
export interface SearchaniseVariant {
  /**
   * Stock Keeping Unit (SKU) for the variant.
   * A unique identifier assigned by the merchant.
   * @example "CHEM-NACL-500G"
   */
  sku: string;

  /**
   * Price of the variant in the store's currency.
   * Numeric value without currency symbol.
   * @example 29.99
   */
  price: number;

  /**
   * URL path to the variant's detail page.
   * Can be relative to the store's base URL.
   * @example "/products/sodium-chloride-500g"
   */
  link: string;

  /**
   * Unique identifier for the variant in Searchanise's system.
   * Used for cart operations and variant selection.
   * @example "39485736284"
   */
  variant_id: string;

  /**
   * Total quantity available for this variant.
   * Optional string representing stock level.
   * @example "100"
   */
  quantity_total?: string;

  /**
   * Additional options specific to this variant.
   * Can include size, color, model number, etc.
   * @example
   * ```typescript
   * {
   *   Model: "ABC123",
   *   Size: "500g",
   *   Purity: "99.9%"
   * }
   * ```
   */
  options?: {
    /** Model number or identifier for this variant */
    Model?: string;
    /** Additional dynamic option key-value pairs */
    [key: string]: unknown;
  };
}

/** A Searchanise engine API key: 10 alphanumeric characters (e.g. `4p4M0R6q0N`). */
export type SearchaniseApiKey = string;

/**
 * The subset of a storefront's `window.Searchanise` object that ChemPal reads.
 * - `host` - The Searchanise API origin the storefront uses (e.g. `https://searchserverapi1.com`).
 * - `api_key` - The storefront's engine API key.
 */
export interface SearchaniseApiObject {
  host: string;
  api_key: SearchaniseApiKey;
}

/**
 * The Searchanise credentials ChemPal caches per supplier.
 * - `apiKey` - The storefront's engine API key.
 * - `host` - The API hostname (no scheme) requests are sent to; always an allow-listed host.
 */
export interface SearchaniseCredentials {
  apiKey: SearchaniseApiKey;
  host: string;
}

const validSearchResponseSchema = v.object({
  totalItems: v.number(),
  startIndex: v.number(),
  itemsPerPage: v.number(),
  currentItemCount: v.number(),
  items: v.array(v.unknown()),
});

/**
 * Type guard to validate if a response from the Searchanise search API is a valid SearchResponse object.
 * Checks for the presence and correct types of all required properties including pagination info,
 * suggestions, and a valid array of item listings.
 *
 * @category Typeguards
 * @param response - The response object to validate
 * @returns Type predicate indicating if the response is a valid SearchResponse
 * @example
 * ```typescript
 * // Valid search response
 * const validResponse = {
 *   totalItems: 100,
 *   startIndex: 0,
 *   itemsPerPage: 20,
 *   currentItemCount: 20,
 *   items: [
 *     {
 *       title: "Sodium Chloride",
 *       price: "29.99",
 *       link: "/products/nacl",
 *       product_id: "12345",
 *       product_code: "CHEM-001",
 *       quantity: "500g",
 *       vendor: "Chemical Supplier",
 *       original_product_id: "12345",
 *       list_price: "39.99",
 *       shopify_variants: []
 *     }
 *   ]
 * };
 *
 * if (isValidSearchResponse(validResponse)) {
 *   console.log(`Found ${validResponse.items.length} items`);
 * } else {
 *   console.error("Invalid search response structure");
 * }
 * ```
 * @source
 */
export function isValidSearchResponse(response: unknown): response is SearchResponse {
  const parsed = v.safeParse(validSearchResponseSchema, response);
  if (!parsed.success) {
    return false;
  }
  return parsed.output.items.every((item) => isItemListing(item));
}

const searchaniseVariantSchema = v.object({
  sku: v.string(),
  price: v.string(),
  link: v.string(),
  variant_id: v.string(),
  quantity_total: v.union([v.string(), v.number()]),
  options: v.record(v.string(), v.unknown()),
});

/**
 * Type guard to validate if an object is a valid Searchanise product variant.
 * Checks for the presence and correct types of all required variant properties
 * including SKU, price, link, variant ID, quantity, and options.
 *
 * @category Typeguards
 * @param variant - The variant object to validate
 * @returns Type predicate indicating if the object is a valid SearchaniseVariant
 * @example
 * ```typescript
 * // Valid Searchanise variant
 * const validVariant = {
 *   sku: "CHEM-001-500G",
 *   price: "29.99",
 *   link: "/products/nacl?variant=1",
 *   variant_id: "1",
 *   quantity_total: "100",
 *   options: { Model: "500g" }
 * };
 *
 * if (isSearchaniseVariant(validVariant)) {
 *   console.log("Valid variant:", validVariant.sku);
 *   console.log("Price:", validVariant.price);
 * }
 * ```
 * @source
 */
export function isSearchaniseVariant(variant: unknown): variant is SearchaniseVariant {
  return v.safeParse(searchaniseVariantSchema, variant).success;
}

const itemListingSchema = v.object({
  title: v.string(),
  price: v.union([v.string(), v.number()]),
  link: v.string(),
  product_id: v.string(),
  product_code: v.string(),
  quantity: v.string(),
  // Absent on non-Shopify storefronts (e.g. Laballey's Magento catalog).
  shopify_variants: v.optional(v.array(searchaniseVariantSchema)),
  vendor: v.optional(v.string()),
  original_product_id: v.string(),
  list_price: v.string(),
});

/**
 * Type guard to validate if an object is a valid Searchanise item listing.
 * Checks for the presence and correct types of all required properties including
 * product details, pricing, and an array of valid Searchanise variants.
 *
 * @category Typeguards
 * @param item - The item object to validate
 * @returns Type predicate indicating if the object is a valid ItemListing
 * @example
 * ```typescript
 * // Valid item listing
 * const validItem = {
 *   title: "Sodium Chloride",
 *   price: "29.99",
 *   link: "/products/nacl",
 *   product_id: "12345",
 *   product_code: "CHEM-001",
 *   quantity: "500g",
 *   vendor: "Chemical Supplier",
 *   original_product_id: "12345",
 *   list_price: "39.99",
 *   shopify_variants: [
 *     {
 *       sku: "CHEM-001-500G",
 *       price: "29.99",
 *       link: "/products/nacl?variant=1",
 *       variant_id: "1",
 *       quantity_total: "100",
 *       options: { Model: "500g" }
 *     }
 *   ]
 * };
 *
 * if (isItemListing(validItem)) {
 *   console.log("Valid item listing:", validItem.title);
 *   console.log("Vendor:", validItem.vendor);
 * }
 * ```
 * @source
 */
export function isItemListing(item: unknown): item is ItemListing {
  return v.safeParse(itemListingSchema, item).success;
}

const searchaniseApiObjectSchema = v.object({
  host: v.pipe(v.string(), v.minLength(1)),
  api_key: v.pipe(v.string(), v.regex(/^[A-Za-z0-9]{10}$/)),
});

/**
 * Type guard for the `window.Searchanise` object that Searchanise-powered storefronts embed in
 * their pages. Requires a non-empty `host` string and a 10-character alphanumeric `api_key`;
 * other fields are ignored.
 * @category Typeguards
 * @group Suppliers
 * @param data - The value to validate (typically parsed from the storefront's homepage)
 * @returns Type predicate indicating whether the value carries a usable `host` and `api_key`
 * @example
 * ```typescript
 * isValidSearchaniseApiObject({ host: 'https://searchserverapi1.com', api_key: '4p4M0R6q0N' });
 * // true
 * isValidSearchaniseApiObject({ host: 'https://searchserverapi1.com', api_key: 'short' });
 * // false
 * ```
 * @source
 */
export function isValidSearchaniseApiObject(data: unknown): data is SearchaniseApiObject {
  return v.safeParse(searchaniseApiObjectSchema, data).success;
}

const searchaniseCredentialsSchema = v.object({
  apiKey: v.pipe(v.string(), v.regex(/^[A-Za-z0-9]{10}$/)),
  host: v.pipe(v.string(), v.minLength(1)),
});

/**
 * Type guard for cached Searchanise credentials. Requires a 10-character alphanumeric `apiKey`
 * and a non-empty `host` string. It checks shape only; the supplier separately checks the host
 * against its allow-list before using it.
 * @category Typeguards
 * @group Suppliers
 * @param data - The value to validate (typically read back from extension storage)
 * @returns Type predicate indicating whether the value is usable credentials
 * @example
 * ```typescript
 * isSearchaniseCredentials({ apiKey: '4p4M0R6q0N', host: 'searchserverapi1.com' }); // true
 * isSearchaniseCredentials({ apiKey: 'short', host: 'searchserverapi1.com' });       // false
 * ```
 * @source
 */
export function isSearchaniseCredentials(data: unknown): data is SearchaniseCredentials {
  return v.safeParse(searchaniseCredentialsSchema, data).success;
}

/**
 * Searchanise API hosts a storefront may point at. A scraped or stored host is only used if it is
 * listed here (and in `host_permissions`), since it comes from a third-party page.
 * @source
 */
export const SEARCHANISE_API_HOSTS: readonly string[] = [
  'searchserverapi.com',
  'searchserverapi1.com',
];

/**
 * Searchanise API host used until (or unless) a storefront names an allow-listed one.
 * @source
 */
export const SEARCHANISE_DEFAULT_API_HOST = 'searchserverapi.com';

/** Plain-text bodies Searchanise returns when it no longer accepts an api key. */
const REJECTED_KEY_RESPONSES: readonly string[] = ['ENGINE_REMOVED', 'INVALID_API_KEY'];

/**
 * Outcome of one `/getresults` request.
 * - `ok` - The request succeeded; `json` is the parsed (unvalidated) body.
 * - `expired` - Searchanise rejected the api key (`ENGINE_REMOVED` / `INVALID_API_KEY`).
 * - `failed` - Any other failure (already logged).
 */
type ResultsOutcome = { kind: 'ok'; json: unknown } | { kind: 'expired' } | { kind: 'failed' };

/**
 * Base class for Searchanise-based suppliers that provides common functionality for
 * interacting with Searchanise API endpoints.
 *
 * @remarks
 * I'm pretty sure that there's a different API tht could be used, but I noticed that when I started
 * searching for a product in the search bar, all of the Searchanise sites were making a call to a
 * `/getresults` endpoint hosted at `searchserverapi.com`. That domain belongs to
 * {@link https://searchanise.io/ | Searchanise}, who provides tracking data and autocomplete
 * functionality for the search feature on the website. There are quite a few query parameters for
 * that page, but the ones we care about most are:
 * - `api_key` - The API key for the search server, this is unique for each supplier.
 * - `q` - The query to search for.
 * - `maxResults` - The maximum number of results to return.
 *
 * - {@link https://searchserverapi.com/getresults?api_key=8B7o0X1o7c&q=acid&maxResults=3 | Query three "Acid" products from LabAlley}
 *
 *
 * The suppliers using this endpoint need literally no custom code at all. The `api_key` is not
 * hardcoded: Searchanise rotates or removes engines, which breaks a fixed key. Instead it is scraped
 * from the `window.Searchanise` object on the storefront homepage ({@link retrieveCredentials}),
 * cached per supplier in extension storage with no expiry, and only fetched again when it is missing
 * or Searchanise answers `ENGINE_REMOVED` / `INVALID_API_KEY` (see {@link isApiKeyRejected}). A
 * rejected key is dropped and re-scraped once per search.
 * Another possible solution would be the graphql api endpoint, which can be found at
 * `/api/2024-10/graphql.json`. I can use this to query data about specific products, but I don't
 * see that its an more useful than just the searchserveapi results.
 *
 * @category Suppliers
 * @example
 * ```typescript
 * // Crate a new class using the SupplierBaseSearchanise class
 * export default class SupplierFoobar
 *   extends SupplierBaseSearchanise
 *   implements AsyncIterable<Product>
 * {
 *   // Name of supplier (for display purposes)
 *   public static readonly supplierName: string = "Foobar";
 *
 *   // Base URL for HTTP(s) requests. The api key is discovered at runtime.
 *   public static readonly baseURL: string = "https://www.foobar.com";
 * }
 * ```
 * @source
 */
export abstract class SupplierBaseSearchanise
  extends SupplierBase<ItemListing, Product>
  implements ISupplier
{
  // Scraped from the storefront and cached in storage; empty until ensureCredentials() runs.
  protected apiKey: string = '';

  // Below httpRequestHardLimit: a product with no stored id needs a request of its own.
  protected refreshBatchSize: number = 40;

  // Hostname requests are sent to; one of SEARCHANISE_API_HOSTS.
  protected apiHost: string = SEARCHANISE_DEFAULT_API_HOST;

  protected static readonly apiURL: string = SEARCHANISE_DEFAULT_API_HOST;

  /**
   * Every Searchanise API host the supplier may be pointed at, on top of the storefront itself, so
   * the permission check covers whichever host the storefront names.
   * @returns Origin patterns for the storefront and each allow-listed Searchanise API host
   * @example
   * ```typescript
   * SupplierLaballey.requiredHosts;
   * // ['https://www.laballey.com/*', 'https://searchserverapi.com/*', 'https://searchserverapi1.com/*']
   * ```
   * @source
   */
  public static get requiredHosts(): string[] {
    const apiHosts = SEARCHANISE_API_HOSTS.map((host) => `https://${host}/*`);
    return [...new Set([...super.requiredHosts, ...apiHosts])];
  }

  /**
   * Derives the unique product key from a Searchanise item listing: its
   * `product_code` (the SKU set via `.setSku`), stable across query and detail.
   * @param data - The raw Searchanise item listing
   * @returns The product's product_code
   * @example
   * ```typescript
   * this.getUniqueProductKey(item); // "S770339"
   * ```
   * @source
   */
  protected getUniqueProductKey(data: ItemListing): string {
    return String(data.product_code);
  }

  /**
   * Query products from the Searchanise API
   *
   * @param query - The query to search for
   * @param limit - The limit of products to return
   * @returns A promise that resolves when the products are queried
   * @example
   * ```typescript
   * // Search for sodium chloride with a limit of 10 results
   * const products = await this.queryProducts("sodium chloride", 10);
   * if (products) {
   *   console.log(`Found ${products.length} products`);
   *   for (const product of products) {
   *     const builtProduct = await product.build();
   *     console.log({
   *       title: builtProduct.title,
   *       price: builtProduct.price,
   *       quantity: builtProduct.quantity,
   *       uom: builtProduct.uom
   *     });
   *   }
   * }
   * ```
   * @source
   */
  protected async queryProducts(
    query: string,
    limit: number = this.limit,
  ): Promise<ProductBuilder<Product>[] | void> {
    const items = await this.fetchItems({ queryBy: { title: query } });
    if (!items) return;

    if (items.length === 0) {
      this.logger.error('Search response items is empty', { items });
      return;
    }

    const validItems = this.inStockItems(items);
    const fuzzResults = this.fuzzyFilterAst<ItemListing>(validItems);
    this.logger.debug('Applied fuzzy filter to search results', { fuzzResults });

    return this.initProductBuilders(fuzzResults.slice(0, limit));
  }

  /**
   * Runs one `/getresults` query and returns its items. A rejected api key is re-scraped once.
   * @param query - The parameters that select the items
   * @returns The items found, or undefined when the request failed (already logged)
   * @example
   * ```typescript
   * await this.fetchItems({ queryBy: { title: 'acetone' } }); // [{ product_code: 'C1234', … }]
   * ```
   * @source
   */
  private async fetchItems(query: RequestParams): Promise<ItemListing[] | undefined> {
    // curl -s --get https://searchserverapi.com/getresults \
    //   --data-urlencode "api_key=<api_key>" \
    //   --data-urlencode "q=sulf" \
    //   --data-urlencode "maxResults=6" \
    //   --data-urlencode "items=true" | jq
    if (!(await this.ensureCredentials())) {
      this.logger.error('No Searchanise api key available, so the search cannot run');
      return;
    }

    let outcome = await this.fetchResults(this.buildResultsParams(query));

    // The key is only re-scraped when Searchanise rejects it, and only once per search.
    if (outcome.kind === 'expired') {
      this.logger.warn('Searchanise api key was rejected; retrieving a new one');
      await this.resetCredentials();
      if (!(await this.ensureCredentials())) {
        this.logger.error('Failed to retrieve a new Searchanise api key');
        return;
      }
      outcome = await this.fetchResults(this.buildResultsParams(query));
    }

    if (outcome.kind === 'expired') {
      this.logger.error('Searchanise rejected the newly retrieved api key');
      return;
    }

    if (outcome.kind === 'failed') {
      return;
    }

    if (!isValidSearchResponse(outcome.json)) {
      this.logger.error('Invalid search response', { response: outcome.json });
      return;
    }
    return outcome.json.items?.filter((item) => item !== null);
  }

  /**
   * Keeps the items that are in stock.
   * @param items - The items to filter
   * @returns The items with a positive quantity
   * @example
   * ```typescript
   * this.inStockItems([{ quantity: '2', … }, { quantity: '0', … }]); // [{ quantity: '2', … }]
   * ```
   * @source
   */
  private inStockItems(items: ItemListing[]): ItemListing[] {
    return items.filter((item) => 'quantity' in item && Number(item.quantity) > 0);
  }

  /**
   * Fetches specific products in one request by their product ids. Products cached before the id
   * was stored are looked up one at a time by product code, which the API can't filter on.
   *
   * @param refs - The products to fetch
   * @returns Builders for the products found, and the refs whose request failed
   * @throws SupplierError when the batched request fails
   * @example
   * ```typescript
   * const { builders } = await this.queryProductsById(refs);
   * ```
   * @source
   */
  protected override async queryProductsById(
    refs: readonly ProductRef[],
  ): Promise<ProductLookup<Product>> {
    const items: ItemListing[] = [];
    const failed = new Set<string>();

    const ids = mapDefined([...refs], (ref) => ref.id);
    if (ids.length > 0) {
      const found = await this.fetchItems({ restrictBy: { product_id: ids.join('|') } });
      assertResponse(found, 'Searchanise products request failed');
      items.push(...found);
    }

    for (const ref of refs.filter(({ id }) => id === undefined)) {
      const found = await this.fetchItems({ q: ref.cacheKey });
      if (!found) {
        failed.add(ref.cacheKey);
        continue;
      }
      items.push(...found.filter((item) => this.getUniqueProductKey(item) === ref.cacheKey));
    }

    return { builders: this.initProductBuilders(this.inStockItems(items)), failed };
  }

  /**
   * Initialize product builders from Searchanise search response data.
   * Transforms Searchanise product listings into ProductBuilder instances, handling:
   * - Basic product information (title, link, supplier)
   * - Pricing information in USD
   * - Product descriptions
   * - SKU/product codes
   * - Vendor information
   * - Quantity parsing from multiple fields
   * - Searchanise-specific variants with their attributes
   *
   * @param results - Array of Searchanise item listings from search results
   * @returns Array of ProductBuilder instances initialized with Searchanise product data
   * @example
   * ```typescript
   * const results = await this.queryProducts("sodium chloride");
   * if (results) {
   *   const builders = this.initProductBuilders(results);
   *   // Each builder contains parsed product data from Searchanise
   *   for (const builder of builders) {
   *     const product = await builder.build();
   *     console.log({
   *       title: product.title,
   *       price: product.price,
   *       quantity: product.quantity,
   *       uom: product.uom,
   *       variants: product.variants
   *     });
   *   }
   * }
   * ```
   * @source
   */
  protected initProductBuilders(results: ItemListing[]): ProductBuilder<Product>[] {
    return results
      .map((item) => {
        const builder = new ProductBuilder(this.baseURL);
        // Searchanise only returns the search-listing fields, so the chemical
        // details (CAS, molar mass, purity, molarity) are parsed out of the
        // title and description here. firstMap tries the title first, then the
        // description, keeping the first value found.
        builder
          .setBasicInfo(item.title, item.link, this.supplierName)
          .setMatchPercentage(this.matchScoreOf(item))
          .setData(this.productDefaults)
          .setPricing(
            Number(item.price),
            this.productDefaults.currencyCode,
            this.productDefaults.currencySymbol,
          )
          .setDescription(item.description)
          .setSku(item.product_code)
          .setID(item.product_id)
          .setVendor(item.vendor)
          .setImage(item.image_link)
          .setCAS(firstMap(findCAS, [item.title, item.description]))
          .setMoleweight(firstMap(findMolarMass, [item.title, item.description]))
          .setPurity(firstMap(findPurity, [item.title, item.description]))
          .setConcentration(firstMap(findMolarity, [item.title, item.description]))
          .setCacheKey(this.getUniqueProductKey(item));

        const quantity = firstMap(parseQuantity, [
          item.product_code,
          item.quantity,
          item.title,
          item.description,
        ]);

        if (!quantity) {
          this.logger.warn('Failed to get quantity from retrieved product data', {
            item,
            parsedValues: [item.product_code, item.quantity, item.title, item.description],
            builder,
          });
          return;
        }

        builder.setQuantity(quantity.quantity, quantity.uom);

        this.logger.debug('Found Shopify variants for item', { item });
        if ('shopify_variants' in item && Array.isArray(item.shopify_variants)) {
          item.shopify_variants.forEach((variant) => {
            if (!isSearchaniseVariant(variant)) return;

            const variantQuantity = firstMap(parseQuantity, [
              String(variant?.options?.Model ?? ''),
              String(variant?.options?.Size ?? ''),
              variant.sku,
            ]);

            this.logger.debug('Parsed variant quantity', { variantQuantity, item });

            builder.addVariant({
              id: variant.variant_id,
              sku: variant.sku,
              //title: variant.title,
              price: variant.price,
              title: String(variant?.options?.Model ?? ''),
              url: variant.link,
              ...variantQuantity,
            });
          });
        }

        return builder;
      })
      .filter((builder): builder is ProductBuilder<Product> => builder !== undefined);
  }

  /**
   * Transforms a Searchanise product listing into the common Product type.
   * @param product - The Searchanise product listing to transform
   * @returns Promise resolving to a partial Product object or void if invalid
   * @example
   * ```typescript
   * const products = await this.queryProducts("sodium chloride");
   * if (products) {
   *   const product = await this.getProductData(products[0]);
   *   if (product) {
   *     const builtProduct = await product.build();
   *     console.log({
   *       title: builtProduct.title,
   *       price: builtProduct.price,
   *       quantity: builtProduct.quantity,
   *       uom: builtProduct.uom,
   *       variants: builtProduct.variants
   *     });
   *   }
   * }
   * ```
   * @source
   */
  protected async getProductData(
    product: ProductBuilder<Product>,
  ): Promise<ProductBuilder<Product> | void> {
    return this.getProductDataWithCache(product, async (builder) => builder);
  }

  /**
   * Selects the title of a product from the search response
   * @param data - Product object from search response
   * @returns - The title of the product
   * @source
   */
  protected titleSelector(data: ItemListing): string {
    return data.title;
  }

  /**
   * Builds the `/getresults` query string parameters.
   * @param query - The parameters that select the items
   * @returns Request params using the current {@link apiKey}
   * @example
   * ```typescript
   * this.buildResultsParams({ queryBy: { title: 'acetone' } });
   * // { api_key: '4p4M0R6q0N', maxResults: 200, queryBy: { title: 'acetone' }, ... }
   * ```
   * @source
   */
  private buildResultsParams(query: RequestParams): RequestParams {
    return {
      // The limit applies to the products returned from the supplier, not to this request.
      api_key: this.apiKey,
      maxResults: 200,
      startIndex: 0,
      sortBy: 'relevance',
      items: true,
      pageStartIndex: 0,
      ...query,
      pagesMaxResults: 1,
      vendorsMaxResults: 200,
      output: 'json',
      _: new Date().getTime(),
      ...this.baseSearchParams,
    };
  }

  /**
   * Performs one `/getresults` request and classifies the result.
   *
   * Searchanise reports a dead key as plain text (`ENGINE_REMOVED` with a `200`, or
   * `INVALID_API_KEY` with a `400`), so the body is read as text before it is parsed as JSON.
   * @param params - The query parameters from {@link buildResultsParams}
   * @returns `ok` with the parsed body, `expired` when the key was rejected, or `failed`
   * @example
   * ```typescript
   * await this.fetchResults(this.buildResultsParams({ queryBy: { title: 'acetone' } }));
   * // { kind: 'ok', json: { totalItems: 12, items: [...] } }
   * // { kind: 'expired' }   (api key was rejected)
   * // { kind: 'failed' }    (network error, abort, or a body that is not JSON)
   * ```
   * @source
   */
  private async fetchResults(params: RequestParams): Promise<ResultsOutcome> {
    let response: Maybe<Response>;
    try {
      response = await this.httpGet({
        path: '/getresults',
        host: this.apiHost,
        params,
        headers: { accept: ['application/json', 'text/plain', '*/*'].join(',') },
      });
    } catch (error) {
      // A rejected key is recoverable (the caller fetches a fresh one); anything else is a failure.
      if (error instanceof SupplierHttpError && this.isApiKeyRejected(error.body)) {
        return { kind: 'expired' };
      }
      return { kind: 'failed' };
    }

    if (!response) {
      return { kind: 'failed' };
    }

    const body = await response.text();
    if (this.isApiKeyRejected(body)) {
      return { kind: 'expired' };
    }

    try {
      return { kind: 'ok', json: JSON.parse(body) };
    } catch (error) {
      this.logger.error(`Search response was not valid JSON: ${getErrorMessage(error)}`, {
        error,
        status: response.status,
        bodyPreview: body.slice(0, 200),
      });
      return { kind: 'failed' };
    }
  }

  /**
   * Whether a `/getresults` body means Searchanise no longer accepts the api key.
   *
   * The error replies are a single code followed by a line return, so the body is trimmed and
   * compared exactly; a results payload that merely mentions a code is not mistaken for one.
   * @param body - The response body text (or an `HttpError` body)
   * @returns `true` when the trimmed body is `ENGINE_REMOVED` or `INVALID_API_KEY`
   * @example
   * ```typescript
   * this.isApiKeyRejected('ENGINE_REMOVED\n');      // true
   * this.isApiKeyRejected('INVALID_API_KEY');       // true
   * this.isApiKeyRejected('{"totalItems":12}');     // false
   * this.isApiKeyRejected(undefined);               // false
   * ```
   * @source
   */
  protected isApiKeyRejected(body: unknown): boolean {
    return typeof body === 'string' && REJECTED_KEY_RESPONSES.includes(body.trim());
  }

  /**
   * Extracts the object literal assigned to a global in inline page script, e.g. the
   * `window.Searchanise = {...}` a Searchanise storefront embeds in its HTML.
   *
   * Braces are balanced while skipping over string contents, so `}` characters inside strings
   * don't end the object early.
   * @param text - The page HTML (or script) to search
   * @param name - The assigned variable, defaults to `window.Searchanise`
   * @returns The parsed object, or `undefined` when there is no assignment or it isn't valid JSON
   * @example
   * ```typescript
   * this.extractAssignedJson('<script>window.Searchanise = {"api_key":"4p4M0R6q0N"};</script>');
   * // { api_key: '4p4M0R6q0N' }
   * this.extractAssignedJson('<p>nothing here</p>'); // undefined
   * ```
   * @source
   */
  protected extractAssignedJson(
    text: string,
    name: string = 'window.Searchanise',
  ): Record<string, unknown> | undefined {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = new RegExp(`${escaped}\\s*=\\s*\\{`).exec(text);
    if (!m) return undefined;

    const open = m.index + m[0].length - 1;
    let depth = 0;
    let inString = false;
    let escape = false;

    for (let i = open; i < text.length; i++) {
      const c = text[i];
      if (inString) {
        if (escape) escape = false;
        else if (c === '\\') escape = true;
        else if (c === '"') inString = false;
        continue;
      }
      if (c === '"') inString = true;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) {
        try {
          return JSON.parse(text.slice(open, i + 1));
        } catch {
          return undefined;
        }
      }
    }
    return undefined;
  }

  /**
   * Scrapes the Searchanise api key and API host from the storefront homepage.
   *
   * The host the page names is only used if it is on the {@link SEARCHANISE_API_HOSTS}
   * allow-list; otherwise the default host is used.
   * @returns The credentials, or `undefined` if the page couldn't be fetched or has no valid key
   * @throws Re-throws a search abort so the caller can stop
   * @example
   * ```typescript
   * await this.retrieveCredentials();
   * // { apiKey: '4p4M0R6q0N', host: 'searchserverapi1.com' }
   * ```
   * @source
   */
  protected async retrieveCredentials(): Promise<SearchaniseCredentials | undefined> {
    let html: Maybe<string>;
    try {
      html = await this.httpGetHtml({ path: '/' });
    } catch (error) {
      if (isExpectedAbort(error)) {
        throw error;
      }
      this.logger.error(
        `Failed to fetch homepage when looking for api key: ${getErrorMessage(error)}`,
        {
          error,
        },
      );
      return undefined;
    }

    if (!html) {
      this.logger.error('Homepage was empty when looking for api key');
      return undefined;
    }

    const apiObject = this.extractAssignedJson(html, 'window.Searchanise');
    if (!isValidSearchaniseApiObject(apiObject)) {
      this.logger.error('Failed to find a valid Searchanise api object on the homepage', {
        htmlLength: html.length,
        foundObject: apiObject !== undefined,
      });
      return undefined;
    }

    return { apiKey: apiObject.api_key, host: this.resolveApiHost(apiObject.host) };
  }

  /**
   * Maps the `host` a storefront advertises to an allow-listed Searchanise API hostname.
   * @param host - The scraped host, as a URL (`https://searchserverapi1.com`) or bare hostname
   * @returns The hostname if allow-listed, otherwise {@link SEARCHANISE_DEFAULT_API_HOST}
   * @example
   * ```typescript
   * this.resolveApiHost('https://searchserverapi1.com'); // 'searchserverapi1.com'
   * this.resolveApiHost('https://evil.example.com');     // 'searchserverapi.com'
   * ```
   * @source
   */
  private resolveApiHost(host: string): string {
    let hostname = host.toLowerCase();
    try {
      hostname = new URL(host).hostname;
    } catch {
      // Not a URL; treat it as a bare hostname.
    }

    if (SEARCHANISE_API_HOSTS.includes(hostname)) {
      return hostname;
    }

    this.logger.warn(
      'Storefront named a Searchanise host that is not allow-listed; using default',
      {
        host,
      },
    );
    return SEARCHANISE_DEFAULT_API_HOST;
  }

  /**
   * Makes sure {@link apiKey} and {@link apiHost} are set: in memory first, then from storage, and
   * only scraping the storefront when neither has them. Freshly scraped credentials are cached.
   * @returns `true` when a usable api key is available
   * @example
   * ```typescript
   * if (!(await this.ensureCredentials())) return; // no key, can't search
   * ```
   * @source
   */
  protected async ensureCredentials(): Promise<boolean> {
    if (this.apiKey) {
      return true;
    }

    const stored = await this.loadStoredCredentials();
    if (stored) {
      this.apiKey = stored.apiKey;
      this.apiHost = stored.host;
      return true;
    }

    const retrieved = await this.retrieveCredentials();
    if (!retrieved) {
      return false;
    }

    this.apiKey = retrieved.apiKey;
    this.apiHost = retrieved.host;
    await this.storeCredentials(retrieved);
    return true;
  }

  /**
   * Forgets the current credentials, in memory and in storage, so the next
   * {@link ensureCredentials} scrapes a fresh key.
   * @returns Promise resolving once the stored credentials are removed
   * @example
   * ```typescript
   * await this.resetCredentials();
   * await this.ensureCredentials(); // scrapes the storefront again
   * ```
   * @source
   */
  private async resetCredentials(): Promise<void> {
    this.apiKey = '';
    this.apiHost = SEARCHANISE_DEFAULT_API_HOST;
    await this.clearStoredCredentials();
  }

  /**
   * Storage key for this supplier's cached credentials.
   * @returns `searchanise_credentials:<supplierName>`
   * @example
   * ```typescript
   * this.credentialsStorageKey(); // 'searchanise_credentials:Laballey'
   * ```
   * @source
   */
  private credentialsStorageKey(): string {
    return `${CACHE.SEARCHANISE_CREDENTIALS}:${this.supplierName}`;
  }

  /**
   * Reads this supplier's cached credentials from storage.
   * @returns The credentials, or `undefined` if none are stored, they're malformed, or storage failed
   * @example
   * ```typescript
   * await this.loadStoredCredentials(); // { apiKey: '4p4M0R6q0N', host: 'searchserverapi1.com' }
   * ```
   * @source
   */
  private async loadStoredCredentials(): Promise<SearchaniseCredentials | undefined> {
    const storageKey = this.credentialsStorageKey();
    try {
      const stored = await cstorage.local.get([storageKey]);
      const credentials: unknown = stored[storageKey];
      if (!isSearchaniseCredentials(credentials)) {
        return undefined;
      }
      // A stored host must still be allow-listed, in case the list shrank or the record was altered.
      return SEARCHANISE_API_HOSTS.includes(credentials.host) ? credentials : undefined;
    } catch (error) {
      this.logger.warn(`Failed to read stored api key: ${getErrorMessage(error)}`, { error });
      return undefined;
    }
  }

  /**
   * Caches this supplier's credentials so later searches skip the homepage scrape.
   * @param credentials - The validated api key and host to store
   * @returns Promise resolving once the credentials are written
   * @example
   * ```typescript
   * await this.storeCredentials({ apiKey: '4p4M0R6q0N', host: 'searchserverapi1.com' });
   * ```
   * @source
   */
  private async storeCredentials(credentials: SearchaniseCredentials): Promise<void> {
    try {
      await cstorage.local.set({ [this.credentialsStorageKey()]: credentials });
    } catch (error) {
      this.logger.warn(`Failed to persist api key: ${getErrorMessage(error)}`, { error });
    }
  }

  /**
   * Removes this supplier's cached credentials after Searchanise rejected them.
   * @returns Promise resolving once the credentials are removed
   * @example
   * ```typescript
   * await this.clearStoredCredentials();
   * ```
   * @source
   */
  private async clearStoredCredentials(): Promise<void> {
    try {
      await cstorage.local.remove(this.credentialsStorageKey());
    } catch (error) {
      this.logger.warn(`Failed to remove stored api key: ${getErrorMessage(error)}`, { error });
    }
  }
}
