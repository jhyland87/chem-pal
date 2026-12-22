import { findCAS } from '@/helpers/cas';
import { parsePrice } from '@/helpers/currency';
import { parseQuantity } from '@/helpers/quantity';
import { firstMap } from '@/helpers/utils';
import { isQuantityObject } from '@/utils/typeGuards/common';

import { ProductBuilder } from '@/utils/ProductBuilder';
import { SupplierBase } from './SupplierBase';
import { getErrorMessage } from '@/helpers/exceptions';
import { HttpStatus } from '@/constants/httpStatus';
import * as v from 'valibot';

/**
 * Base interface for common properties shared across many objects in the Carolina system.
 * Contains core attributes like template type, metadata, content IDs, and execution details.
 */
export interface CarolinaBaseObject {
  /** The type of template being used */
  templateType: string;
  /** Optional metadata key-value pairs associated with the object */
  metadata?: Record<string, unknown>;
  /** Unique identifier for the content */
  contentId: string;
  /** Optional identifier for the parent container */
  containerContentId?: string;
  /** Additional attributes stored as key-value pairs */
  attributes: Record<string, unknown>;
  /** Timestamp when execution started */
  executionStartTime: number;
  /** Flag indicating if the content is in preview mode */
  previewMode: boolean;
}

/**
 * Represents a content folder structure in the Carolina system.
 * Contains folder path information and optional child rules for content organization.
 */
export interface ContentFolder extends CarolinaBaseObject {
  /** Path to the content folder */
  folderPath: string;
  /** Optional array of content rules that apply to this folder */
  childRules?: ContentRule[];
  /** Type identifier for content rule folders */
  '@type': 'ContentRuleFolder';
}

/**
 * Container for search results in the Carolina system.
 * Extends the content rule zone item to hold an array of search result items.
 */
export interface ResultsContainer extends ContentRuleZoneItem {
  /** Type identifier for results containers */
  '@type': 'ResultsContainer';
  /** Array of search result items */
  results: unknown[];
}

/**
 * Defines content rules for page organization and structure.
 * Contains rule identification and associated content zone items.
 */
export interface ContentRule extends CarolinaBaseObject {
  /** Title of the page associated with this rule */
  pageTitle: string;
  /** Type identifier for content rules */
  '@type': 'ContentRule';
  /** Unique identifier for the rule */
  ruleId: string;
  /** Array of content rule zone items */
  ContentRuleZone: ContentRuleZoneItem[];
}

/**
 * Represents items within a content rule zone.
 * Can contain various content types including folders, main content, and navigation menus.
 */
export interface ContentRuleZoneItem extends CarolinaBaseObject {
  /** Type identifier for the zone item */
  '@type': string;
  /** Optional content sections including folders and main content */
  contents?: {
    /** Array of content folders within this zone */
    ContentFolderZone?: ContentFolder[];
    /** Array of main content items */
    MainContent?: MainContentItem[];
  };
  /** Optional submenu items for navigation */
  subMenus?: MenuItem[];
  /** Optional top-level category menu items */
  topCategories?: MenuItem[];
  /** Optional most popular menu items */
  mostPopular?: MenuItem[];
}

/**
 * Defines main content items within the content structure.
 * Can contain nested content folders and other content-specific data.
 */
export interface MainContentItem extends CarolinaBaseObject {
  /** Type identifier for the main content item */
  '@type': string;
  /** Optional content sections */
  contents?: {
    /** Array of content folders within this main content item */
    ContentFolderZone?: ContentFolder[];
  };
}

/**
 * Represents a navigation menu item in the Carolina system.
 * Contains link information, display properties, and optional category identification.
 */
export interface MenuItem {
  /** URL for the menu item */
  link: string;
  /** Descriptive text for the menu item */
  description: string;
  /** Optional product category identifier */
  productCategoryId?: string;
  /** Name shown in the UI */
  displayName: string;
  /** URL for the menu item's associated image */
  imageUrl: string;
}

/**
 * Represents a single facet item used for filtering and navigation.
 * Contains facet metadata and URL information for filtering purposes.
 */
export interface FacetItem {
  /** Display name of the facet */
  name: string;
  /** Number of items with this facet value */
  count: number;
  /** Name of the field this facet represents */
  fieldName: string;
  /** URL-friendly name for the facet */
  facetUrlName: string | number;
  /** Value of the facet field */
  fieldValue: string;
  /** Complete URL for filtering by this facet */
  url: string;
}

/**
 * Container for managing faceted navigation and filtering.
 * Includes facet collections, sorting information, and selected filter crumbs.
 */
export interface FacetsContainer extends CarolinaBaseObject {
  /** Collection of facets grouped by field name */
  facets: Array<Record<string, FacetItem[]>>;
  /** Mapping of facet names to their sort types */
  facetSortMap: Record<string, string>;
  /** Mapping of facet names to their sort order arrays */
  facetSortOrderMap: Record<string, string[]>;
  /** Array of currently selected facet filters */
  selectedCrumb: Array<{
    /** Name of the faceted field */
    fieldName: string;
    /** Display label for the filter */
    label: string;
    /** Navigation state for the filter */
    navigationState: string;
    /** Value of the faceted field */
    fieldValue: string;
    /** Name shown in the UI */
    displayName: string;
  }>;
}

/**
 * Represents a single search result item with product details.
 * Contains product information including images, descriptions, and pricing.
 */
export interface CarolinaSearchResult extends Record<string, unknown> {
  /** URL of the product thumbnail image */
  'product.thumbnailImg': string;
  /** Name of the product */
  'product.productName': string;
  /** Unique identifier for the product */
  'product.productId': string;
  /** Brief description of the product */
  'product.shortDescription': string;
  /** Price of the item */
  itemPrice: string;
  /** SEO-friendly name for the product */
  'product.seoName': string;
  /** URL to the product page */
  productUrl: string;
  /** Display name of the product */
  productName: string;
  /** Indicates if quantity-based discounts are available */
  qtyDiscountAvailable: boolean;
  /** Sequence number for product ordering */
  productSquence: number;
}

/**
 * Main response structure for search operations.
 * Contains search results, page information, and associated content data.
 */
export interface CarolinaSearchResponse extends CarolinaBaseObject {
  /** Search recommendations page object */
  ssRecsInfoPageObj: {
    /** Page information */
    page: {
      /** Type of page */
      type: string;
      /** Search query string */
      searchString: string;
    };
  };
  /** Type identifier for the response */
  '@type': string;
  /** Title of the page */
  pageTitle: string;
  /** Setting for image loading behavior */
  enableLoadImageAsLink: string;
  /** HTTP response status code */
  responseStatusCode: number;
  /** Content sections */
  contents: {
    /** Array of content folders */
    ContentFolderZone: ContentFolder[];
  };
  /** Data layer object for analytics */
  dataLayer_obj3: Record<string, unknown>;
  /** List of image URLs used on the page */
  pageImagesList: string[];
}

/**
 * Parameters used for constructing search queries.
 * Defines the structure for search requests to the Carolina Biological Supply Company website.
 */
export interface CarolinaSearchParams {
  /** Active tab for the search */
  tab: string;
  /** Product type filter */
  'product.type': string;
  /** Product types filter */
  'product.productTypes': string;
  /** Fields to use for faceted search */
  facetFields: string;
  /** Response format */
  format: string;
  /** Whether this is an AJAX request */
  ajax: boolean;
  /** Number of results to return per page */
  viewSize: number;
  /** Search query string */
  q: string;
  /** Index signature for additional properties */
  [key: string]: string | number | boolean | undefined;
}

/**
 * Response structure for ATG (Art Technology Group) product requests.
 * Contains detailed product information including descriptions, display data, and metadata.
 */
export interface ATGResponse {
  /** Status of the ATG request result */
  result: string;
  /** Container for the main response data */
  response: {
    /** Schema data for breadcrumb navigation including JSON structure and data layer information */
    breadCrumbSchemaJson: {
      /** JSON string containing the structured breadcrumb schema data */
      breadCrumbSchemaJson: string;
      /** Analytics data layer object specific to breadcrumb navigation */
      dataLayer_obj: Record<string, string>;
    };
    /** Standard result object containing core product information */
    standardResult: {
      /** Name of the product */
      productName: string;
      /** Unique identifier for the product */
      productId: string;
      /** Order-related data for the product display page */
      pdpOrderResult: Record<string, unknown>;
      /** Specifications for the product */
      tabsResult: {
        /** List of specifications */
        pdpspecifications: {
          /** List of specification items */
          specificationList: SpecificationItem[];
        };
      };
    };
    /** Detailed description of the product */
    longDescription: string;
    /** Product data in string format */
    product: string;
    /** Analytics and tracking data container */
    dataLayer: {
      /** Detailed product information for analytics */
      productDetail: {
        /** URL of the product's primary image */
        productImageUrl: string;
        /** Unique identifier for the product */
        productId: string;
        /** URL to the product's detail page */
        productUrl: string;
        /** Type of page being displayed */
        page_type: string;
        /** Name of the product */
        productName: string;
      };
      /** Array of product price information */
      productPrice: string[];
      /** Container for data layer information */
      dataLayerObject: {
        /** JSON object containing analytics data layer information */
        dataLayerJson: Record<string, string>;
      };
    };
    /** Canonical URL for the product page */
    canonicalUrl: string;
    /** Indicates if the product is a digital learning product */
    isDLProduct: boolean;
    /** Display name shown for the product */
    displayName: string;
    /** Indicates if the product has been discontinued */
    isDiscontinuedItem: boolean;
    /** Indicates if this is a product grouping */
    isproductGrouping: boolean;
    /** Brief description of the product */
    shortDescription: string;
    /** Type or category of the product */
    prodType: string;
    /** Details about product variants within the same family */
    familyVariyantProductDetails: {
      productId: string;
      variantUrl: string;
      schemaJson: {
        schemaJson: {
          offers: {
            image?: string;
            priceCurrency?: string;
            price: number;
            name: string;
            description?: string;
            availability: string;
            sku: string;
            url: string;
            itemCondition?: string;
          }[];
        };
      };
    };
    /** Display name for the product family variant */
    familyVariyantDisplayName: string;
    /** Details about the organization */
    organizationDetails: Record<string, unknown>;
  };
  /** Status of the response */
  status: string;
}

/**
 * Represents a specification item in the product details.
 * Contains display name, value, and size information for product specifications.
 */
export interface SpecificationItem {
  /** Display name of the specification */
  specificationDisplayName: string;
  /** Value of the specification */
  stringValue: string;
  /** Size of the specification */
  size: number;
}

/**
 * Response structure for product detail requests.
 * Contains main content, response status, and template information.
 */
export interface CarolinaProductResponse {
  /** Content sections */
  contents: {
    /** Main content array */
    MainContent: Array<{
      /** ATG response data */
      atgResponse: {
        response: ATGResponse;
      };
      /** Type of template used */
      templateType: string;
      /** Unique content identifier */
      contentId: string;
      /** Preview mode flag */
      previewMode: boolean;
    }>;
  };
  /** HTTP response status code */
  responseStatusCode: number;
  /** Type of template used */
  templateType: string;
  /** Unique content identifier */
  contentId: string;
  /** Preview mode flag */
  previewMode: boolean;
}

const responseOkSchema = v.object({
  responseStatusCode: v.literal(HttpStatus.OK),
  '@type': v.string(),
  contents: v.record(v.string(), v.unknown()),
});

/**
 * Type guard to validate if a response has a valid basic structure for a Carolina search response.
 * Checks for the presence of required properties and correct response status code.
 * This is a basic validation that should be followed by more detailed validation.
 *
 * @category Typeguards
 * @param response - Response object to validate
 * @returns Type predicate indicating if response has valid basic structure
 * @example
 * ```typescript
 * // Valid basic response structure
 * const validResponse = {
 *   responseStatusCode: 200,
 *   "@type": "SearchResponse",
 *   contents: {
 *     ContentFolderZone: [
 *       {
 *         childRules: [
 *           {
 *             // Search result items would be here
 *           }
 *         ]
 *       }
 *     ]
 *   }
 * };
 *
 * if (isResponseOk(validResponse)) {
 *   console.log("Valid basic response structure");
 *   console.log("Status code:", validResponse.responseStatusCode);
 * } else {
 *   console.error("Invalid basic response structure");
 * }
 *
 * // Invalid response (wrong status code)
 * const wrongStatus = {
 *   responseStatusCode: 404,
 *   "@type": "SearchResponse",
 *   contents: {}
 * };
 * if (!isResponseOk(wrongStatus)) {
 *   console.error("Invalid response - wrong status code");
 * }
 *
 * // Invalid response (missing required properties)
 * const missingProps = {
 *   responseStatusCode: 200
 *   // Missing @type and contents
 * };
 * if (!isResponseOk(missingProps)) {
 *   console.error("Invalid response - missing required properties");
 * }
 * ```
 * @source
 */
export function isResponseOk(response: unknown): response is CarolinaSearchResponse {
  return v.safeParse(responseOkSchema, response).success;
}

const validSearchResponseSchema = v.object({
  responseStatusCode: v.literal(HttpStatus.OK),
  '@type': v.string(),
  contents: v.object({
    ContentFolderZone: v.pipe(
      v.array(
        v.object({
          childRules: v.pipe(v.array(v.record(v.string(), v.unknown())), v.minLength(1)),
        }),
      ),
      v.minLength(1),
    ),
  }),
});

/**
 * Type guard to validate if a response has the complete structure of a Carolina search response.
 * Performs deep validation of the response object including contents, content folder zones,
 * and child rules. This is a more thorough validation than isResponseOk.
 *
 * @category Typeguards
 * @param response - Response object to validate
 * @returns Type predicate indicating if response is a valid SearchResponse
 * @example
 * ```typescript
 * // Valid search response
 * const validResponse = {
 *   responseStatusCode: HttpStatus.OK,
 *   "@type": "SearchResponse",
 *   contents: {
 *     ContentFolderZone: [
 *       {
 *         childRules: [
 *           {
 *             "product.productId": "12345",
 *             "product.productName": "Sodium Chloride",
 *             "product.shortDescription": "High purity NaCl",
 *             itemPrice: "29.99",
 *             "product.seoName": "sodium-chloride",
 *             productUrl: "/products/sodium-chloride",
 *             productName: "Sodium Chloride 500g",
 *             qtyDiscountAvailable: false
 *           }
 *         ]
 *       }
 *     ]
 *   }
 * };
 *
 * if (isValidSearchResponse(validResponse)) {
 *   console.log("Valid search response");
 *   const firstItem = validResponse.contents.ContentFolderZone[0].childRules[0];
 *   console.log("First item:", firstItem["product.productName"]);
 * } else {
 *   console.error("Invalid search response structure");
 * }
 *
 * // Invalid search response (empty content folder)
 * const emptyFolder = {
 *   responseStatusCode: 200,
 *   "@type": "SearchResponse",
 *   contents: {
 *     ContentFolderZone: [] // Empty folder
 *   }
 * };
 * if (!isValidSearchResponse(emptyFolder)) {
 *   console.error("Invalid response - empty content folder");
 * }
 *
 * // Invalid search response (missing child rules)
 * const noChildRules = {
 *   responseStatusCode: 200,
 *   "@type": "SearchResponse",
 *   contents: {
 *     ContentFolderZone: [
 *       {
 *         // Missing childRules
 *       }
 *     ]
 *   }
 * };
 * if (!isValidSearchResponse(noChildRules)) {
 *   console.error("Invalid response - missing child rules");
 * }
 * ```
 * @source
 */
export function isValidSearchResponse(response: unknown): response is CarolinaSearchResponse {
  return v.safeParse(validSearchResponseSchema, response).success;
}

const searchResultItemSchema = v.object({
  'product.productId': v.string(),
  'product.productName': v.string(),
  'product.shortDescription': v.string(),
  itemPrice: v.string(),
  'product.seoName': v.string(),
  productUrl: v.string(),
  productName: v.string(),
  qtyDiscountAvailable: v.boolean(),
});

/**
 * Type guard to validate if an object is a valid Carolina search result item.
 * Checks for the presence and correct types of all required product properties
 * including product ID, name, description, price, and URL.
 *
 * @category Typeguards
 * @param result - Object to validate as SearchResult
 * @returns Type predicate indicating if result is a valid SearchResult
 * @example
 * ```typescript
 * // Valid search result item
 * const validResult = {
 *   "product.productId": "12345",
 *   "product.productName": "Sodium Chloride",
 *   "product.shortDescription": "High purity NaCl",
 *   itemPrice: "29.99",
 *   "product.seoName": "sodium-chloride",
 *   productUrl: "/products/sodium-chloride",
 *   productName: "Sodium Chloride 500g",
 *   qtyDiscountAvailable: false
 * };
 *
 * if (isSearchResultItem(validResult)) {
 *   console.log("Valid search result:", validResult["product.productName"]);
 *   console.log("Price:", validResult.itemPrice);
 *   console.log("URL:", validResult.productUrl);
 * }
 *
 * // Invalid search result (missing required properties)
 * const missingProps = {
 *   "product.productId": "12345",
 *   "product.productName": "Sodium Chloride"
 *   // Missing other required properties
 * };
 * if (!isSearchResultItem(missingProps)) {
 *   console.error("Invalid result - missing required properties");
 * }
 *
 * // Invalid search result (wrong types)
 * const wrongTypes = {
 *   "product.productId": 12345, // Should be string
 *   "product.productName": 123, // Should be string
 *   "product.shortDescription": 123, // Should be string
 *   itemPrice: 29.99, // Should be string
 *   "product.seoName": 123, // Should be string
 *   productUrl: 123, // Should be string
 *   productName: 123, // Should be string
 *   qtyDiscountAvailable: "false" // Should be boolean
 * };
 * if (!isSearchResultItem(wrongTypes)) {
 *   console.error("Invalid result - wrong property types");
 * }
 * ```
 * @source
 */
export function isSearchResultItem(result: unknown): result is CarolinaSearchResult {
  return v.safeParse(searchResultItemSchema, result).success;
}

const validProductResponseSchema = v.object({
  contents: v.object({
    MainContent: v.pipe(
      v.array(
        v.object({
          atgResponse: v.record(v.string(), v.unknown()),
        }),
      ),
      v.minLength(1),
    ),
  }),
});

/**
 * Validates that a response matches the ProductResponse interface structure.
 *
 * @category Typeguards
 * @param obj - Response object to validate
 * @returns Type predicate indicating if object is a valid ProductResponse
 * @example
 * ```typescript
 * const response = await this.httpGetJson({
 *   path: `/api/rest/cb/product/product-details/${productId}`
 * });
 * if (isValidProductResponse(response)) {
 *   // Process valid product response
 *   console.log(response.product.name);
 * }
 * ```
 * @source
 */
export function isValidProductResponse(obj: unknown): obj is CarolinaProductResponse {
  return v.safeParse(validProductResponseSchema, obj).success;
}

const atgResponseSchema = v.object({
  result: v.literal('success'),
  response: v.object({
    response: v.object({
      displayName: v.string(),
      longDescription: v.string(),
      shortDescription: v.string(),
      product: v.string(),
      dataLayer: v.record(v.string(), v.unknown()),
      canonicalUrl: v.string(),
    }),
  }),
});

/**
 * Validates that a response matches the ATGResponse interface structure.
 *
 * @category Typeguards
 * @param obj - Response object to validate
 * @returns Type predicate indicating if object is a valid ATGResponse
 * @example
 * ```typescript
 * const response = await this.httpGetJson({
 *   path: `/api/rest/cb/product/product-quick-view/${productId}`
 * });
 * if (isATGResponse(response)) {
 *   // Process valid ATG response
 *   console.log(response.response.response.products[0]);
 * }
 * ```
 * @source
 */
export function isATGResponse(obj: unknown): obj is ATGResponse {
  return v.safeParse(atgResponseSchema, obj).success;
}

/**
 * Implementation of the Carolina Biological Supply Company supplier.
 * Provides product search and data extraction functionality for Carolina.com.
 *
 * @remarks
 * Carolina.com uses Oracle ATG Commerce as their ecommerce platform which has a predictable
 * output format, though very bulky. But very parseable.
 *
 * Product search uses the following endpoints:
 * - Product Search: `/browse/product-search-results?tab=p&q=acid`
 * - Product Search JSON: `/browse/product-search-results?tab=p&format=json&ajax=true&q=acid`
 * - Product Details: `/:category/:productName/:productId.pr`
 * - Product Details JSON: `/:category/:productName/:productId.pr?format=json&ajax=true`
 *
 * API Documentation:
 * - Swagger UI: `https://www.carolina.com/swagger-ui/`
 * - OpenAPI Spec: `https://www.carolina.com/api/rest/openapi.json`
 * - WADL: `https://www.carolina.com/api/rest/application.wadl`
 *
 * Common API Endpoints:
 * - Product Quick View: `/api/rest/cb/product/product-quick-view/:id`
 * - Product Details: `/api/rest/cb/product/product-details/:id`
 * - Search Suggestions: `/api/rest/cb/static/fetch-suggestions-for-global-search/:term`
 *
 * JSON Format:
 * Append `&format=json&ajax=true` to any URL to get JSON response
 *
 * @category Suppliers
 * @source
 */
export class SupplierCarolina
  extends SupplierBase<CarolinaSearchResult, Product>
  implements ISupplier
{
  /** Display name of the supplier */
  public static readonly supplierName: string = 'Carolina';

  /** Base URL for all API requests */
  public static readonly baseURL: string = 'https://www.carolina.com';

  // Shipping scope for Carolina
  public static readonly shipping: ShippingRange = 'domestic';

  // The country code of the supplier.
  public static readonly country: CountryCode = 'US';

  // The payment methods accepted by the supplier.
  public static readonly paymentMethods: PaymentMethod[] = ['mastercard', 'visa'];

  /** Cached search results from the last query */
  protected queryResults: Array<CarolinaSearchResult> = [];

  /** Maximum number of HTTP requests allowed per query */
  protected httpRequestHardLimit: number = 50;

  /** Counter for HTTP requests made during current query */
  protected httpRequstCount: number = 0;

  /** Number of requests to process in parallel */
  protected maxConcurrentRequests: number = 5;

  /** Default headers sent with every request */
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
    'sec-ch-ua': '"Brave";v="135\', "Not-A.Brand";v="8\', "Chromium";v="135"',
    'sec-ch-ua-arch': '"arm"',
    'sec-ch-ua-full-version-list':
      '"Brave";v="135.0.0.0\', "Not-A.Brand";v="8.0.0.0\', "Chromium";v="135.0.0.0"',
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-model': '""',
    'sec-ch-ua-platform': '"macOS"',
    'sec-fetch-dest': 'empty',
    'sec-fetch-mode': 'cors',
    'sec-fetch-site': 'same-origin',
    'sec-gpc': '1',
    'x-requested-with': 'XMLHttpRequest',
  };

  /**
   * Constructs the query parameters for a product search request
   * @param query - Search term to look for
   * @returns Object containing all required search parameters
   * @source
   */
  protected makeQueryParams(query: string): CarolinaSearchParams {
    return {
      tab: 'p',
      'product.type': 'Product',
      'product.productTypes': 'chemicals',
      facetFields: 'product.productTypes',
      format: 'json',
      ajax: true,
      viewSize: 300,
      q: query,
    } satisfies CarolinaSearchParams;
  }

  /**
   * Executes a product search query and stores results
   * Fetches products matching the current search query and updates internal results cache
   * @source
   */
  protected async queryProducts(
    query: string,
    limit: number = this.limit,
  ): Promise<ProductBuilder<Product>[] | void> {
    const params = this.makeQueryParams(query);

    const searchRequest: unknown = await this.httpGetJson({
      path: '/browse/product-search-results',
      params,
    });

    if (!isResponseOk(searchRequest)) {
      this.logger.warn('Search response was not OK', { searchRequest });
      return;
    }

    const results = await this.extractSearchResults(searchRequest);

    const fuzzResults = this.fuzzyFilterAst<CarolinaSearchResult>(results);
    this.logger.debug('Applied fuzzy filter to search results', {
      query,
      searchRequest,
      results,
      fuzzResults,
    });

    return this.initProductBuilders(fuzzResults.slice(0, limit));
  }

  /**
   * Initialize product builders from Carolina search response data.
   * Transforms product listings into ProductBuilder instances, handling:
   * - Basic product information (title, URL, supplier)
   * - Product descriptions and specifications
   * - Product IDs and SKUs
   * - Pricing information with currency details
   * - CAS number extraction from product text
   * - Quantity parsing from product names and descriptions
   * - Grade/purity level extraction
   * - Product categories and classifications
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
   *     console.log(product.title, product.price, product.grade);
   *   }
   * }
   * ```
   * @source
   */
  protected initProductBuilders(data: CarolinaSearchResult[]): ProductBuilder<Product>[] {
    return data.map((result) => {
      const builder = new ProductBuilder(this.baseURL).setBasicInfo(
        result.productName,
        result.productUrl,
        this.supplierName,
      );
      const parsedPrice = parsePrice(result.itemPrice);
      if (parsedPrice) builder.setPricing(parsedPrice);
      builder.setCAS(findCAS(result['product.shortDescription']));
      // Carolina's search response carries a stable per-row id (product.productId,
      // e.g. "FAM_889460") — capture it and freeze it as the cache/exclusion key.
      builder.setID(result['product.productId']);
      builder.setCacheKey(this.getUniqueProductKey(result));
      builder.setMatchPercentage(this.matchScoreOf(result));
      return builder;
      //.setQuantity(result.qtyDiscountAvailable, "1")
      //.setDescription(result.shortDescription)
      //.setCAS(result.casNumber)
    });
  }

  /**
   * Derives the unique product key from a Carolina search result: its
   * `product.productId` (e.g. `"FAM_889460"`), which is unique per result row
   * and present at query time — unlike the product URL's SKU, which differs.
   * @param data - The raw Carolina search result
   * @returns The product's `product.productId`
   * @example
   * ```typescript
   * this.getUniqueProductKey(result); // "FAM_889460"
   * ```
   * @source
   */
  protected getUniqueProductKey(data: CarolinaSearchResult): string {
    return String(data['product.productId']);
  }

  /**
   * Extracts product search results from a response object
   * Navigates through nested response structure to find product listings
   * @param response - Raw response object from search request
   * @returns Array of validated search result items
   * @source
   */
  protected extractSearchResults(response: unknown): CarolinaSearchResult[] {
    try {
      if (!isValidSearchResponse(response)) {
        this.logger.warn('Invalid response structure');
        return [];
      }

      const contentFolder = response.contents.ContentFolderZone[0];
      if (!contentFolder?.childRules?.[0]?.ContentRuleZone) {
        this.logger.warn('No content rules found');
        return [];
      }

      const pageContent = contentFolder.childRules[0].ContentRuleZone[0];
      if (!pageContent?.contents?.MainContent) {
        this.logger.warn('No MainContent found');
        return [];
      }

      const mainContentItems = pageContent.contents.MainContent;
      const pluginSlotContainer = mainContentItems.find((item: MainContentItem) =>
        item.contents?.ContentFolderZone?.some(
          (folder: ContentFolder) => folder.folderPath === 'Products - Search',
        ),
      );

      if (!pluginSlotContainer?.contents?.ContentFolderZone) {
        this.logger.warn('No Products - Search folder found');
        return [];
      }

      const productsFolder = pluginSlotContainer.contents.ContentFolderZone.find(
        (folder: ContentFolder) => folder.folderPath === 'Products - Search',
      );

      if (!productsFolder?.childRules?.[0]?.ContentRuleZone) {
        this.logger.warn('No content rules in Products folder');
        return [];
      }

      const resultsContainer = productsFolder.childRules[0].ContentRuleZone.find(
        (zone: ContentRuleZoneItem): zone is ResultsContainer => {
          return (
            zone['@type'] === 'ResultsContainer' && 'results' in zone && Array.isArray(zone.results)
          );
        },
      );

      if (!resultsContainer) {
        this.logger.warn('No results container found');
        return [];
      }

      return resultsContainer.results.filter(isSearchResultItem);
    } catch (error) {
      this.logger.error(`Error extracting search results: ${getErrorMessage(error)}`, { error });
      return [];
    }
  }

  /**
   * Extracts the relevant product data from an ATG response object
   * Navigates through the nested response structure to find product information
   * @param productResponse - Raw ATG response object
   * @returns Product data from response or null if invalid/not found
   * @example
   * ```typescript
   * const response = await this.httpGetJson({
   *   path: `/api/rest/cb/product/product-quick-view/${productId}`
   * });
   * const productData = this.extractATGResponse(response);
   * if (productData) {
   *   console.log(productData.products[0]);
   * }
   * ```
   * @source
   */
  protected extractATGResponse(productResponse: unknown): ATGResponse['response'] | null {
    if (!isValidProductResponse(productResponse)) {
      return null;
    }

    try {
      const atgResponse = productResponse.contents.MainContent[0].atgResponse;

      if (!isATGResponse(atgResponse)) {
        return null;
      }

      return atgResponse.response.response;
    } catch (error) {
      this.logger.warn(`Error extracting ATG response: ${getErrorMessage(error)}`, { error });
      return null;
    }
  }

  /**
   * Transforms a Carolina search result into the common Product type
   * Makes additional API calls if needed to get complete product details
   * @param product - Carolina search result to transform
   * @returns Promise resolving to a partial Product object or void if invalid
   * @todo Look to see if the response header is 302 and if its sending us to
   * https://www.carolina.com/CB_500, if so, stop sending requests to them
   * for this search.
   * @example
   * ```typescript
   * const searchResults = await this.queryProducts("acid");
   * if (searchResults) {
   *   const product = await this.getProductData(searchResults[0]);
   *   if (product) {
   *     console.log(product.title, product.price);
   *   }
   * }
   * ```
   * @source
   */
  protected async getProductData(
    product: ProductBuilder<Product>,
  ): Promise<ProductBuilder<Product> | void> {
    const params = { format: 'json', ajax: 'true' };
    return this.getProductDataWithCache(product, async (builder) => {
      if (builder instanceof ProductBuilder === false) {
        this.logger.warn('Invalid product object - Expected ProductBuilder instance', {
          builder,
          product,
        });
        return;
      }

      const productResponse = await this.httpGetJson({
        path: builder.get('url'),
        params,
      });

      if (!isResponseOk(productResponse)) {
        this.logger.warn('Product Response status NOT OK', {
          productResponse,
          builder,
          product,
        });
        return;
      }

      const atgResponse = this.extractATGResponse(productResponse);

      if (!atgResponse) {
        this.logger.warn('No ATG response found', {
          productResponse,
          atgResponse,
          builder,
          product,
        });
        return;
      }
      this.logger.debug('Received ATG product response', {
        atgResponse,
        productResponse,
        builder,
        product,
      });

      const productId = atgResponse.dataLayer.productDetail.productId;
      if (!productId) {
        this.logger.warn('No product ID found', {
          atgResponse,
          productResponse,
          builder,
          product,
        });
        return;
      }
      builder.setID(productId);

      let productPrice;

      if (atgResponse?.dataLayer?.productPrice?.[0]) {
        productPrice = parsePrice(atgResponse.dataLayer.productPrice?.[0]);
      } else if (
        atgResponse?.familyVariyantProductDetails?.schemaJson?.schemaJson?.offers?.length > 0
      ) {
        const productVariantEntry =
          atgResponse.familyVariyantProductDetails.schemaJson.schemaJson.offers.find(
            (offer) => offer.sku === productId,
          );
        if (productVariantEntry) {
          productPrice = {
            currencyCode: productVariantEntry.priceCurrency,
            price: productVariantEntry.price,
            currencySymbol: '$',
          };
        }
      } else {
        this.logger.warn(
          'Unable to find the product price in the main product or any variants. contents.MainContent[0].atgResponse.response.response contents',
          { atgResponse, productResponse, builder, product },
        );
        return;
      }

      if (!productPrice) {
        this.logger.warn('No product price found', {
          atgResponse,
          product,
          builder,
        });
        return;
      }

      builder.setPricing(productPrice);

      const quantity = firstMap(parseQuantity, [
        atgResponse.displayName,
        atgResponse.shortDescription,
      ]);

      if (!isQuantityObject(quantity)) {
        this.logger.warn('No quantity object found', {
          quantity,
          builder,
          product,
          parsedValues: [atgResponse.displayName, atgResponse.shortDescription],
          atgResponse,
        });
        return;
      }

      builder.setQuantity(quantity);

      builder.setCAS(
        firstMap(findCAS, [
          atgResponse.displayName,
          atgResponse.shortDescription,
          atgResponse.longDescription,
        ]),
      );

      builder.setDescription(atgResponse.shortDescription);

      return builder;
    });
  }

  /**
   * Selects the title of a product from the search response
   * @param data - Product object from search response
   * @returns - The title of the product
   * @source
   */
  protected titleSelector(data: CarolinaSearchResult): string {
    return data.productName;
  }
}
