import {
  assertResponseFormat,
  SupplierChallengeError,
  type SupplierError,
  SupplierHttpError,
  SupplierResponseFormatError,
  SupplierUnavailableError,
} from '@/helpers/supplierErrors';
import { httpErrorOptions } from '@/helpers/toSupplierError';
import { AVAILABILITY, SUPPLIER_ERROR_CODE, UOM } from '@/constants/common';
import { CURRENCY_SYMBOL_MAP } from '@/constants/currency';
import { findCAS } from '@/helpers/cas';
import { parsePrice } from '@/helpers/currency';
import type { ProductLookup, ProductRef } from '@/helpers/productRef';
import { parseQuantity, standardizeUom, toMetricQuantity } from '@/helpers/quantity';
import { findMolarity, parseChemicalSpecs } from '@/helpers/science';
import { firstMap, htmlToAscii, mapDefined } from '@/helpers/utils';
import searchProductsQuery from '@/queries/shopify-product-query.gql';
import productsByIdQuery from '@/queries/shopify-products-by-id.gql';
import { ProductBuilder } from '@/utils/ProductBuilder';
import { translateAstToShopifyQuery } from '@/utils/search-query/translators/translateAstToShopifyQuery';
import { isQuantityObject } from '@/utils/typeGuards/common';
import { print, type DocumentNode } from 'graphql';
import { SupplierBase } from './SupplierBase';
import * as v from 'valibot';
import { Logger } from '@/utils/Logger';

/**
 * Variables accepted by the `Catalog` Shopify GraphQL query
 * (`@/queries/shopify-product-query.gql`).
 *
 * @example
 * ```typescript
 * const variables: ShopifyQueryVariables = { q: "sodium OR potassium", n: 200, cursor: null };
 * ```
 */
export interface ShopifyQueryVariables {
  /** Storefront search query (supports AND/OR/NOT and field filters like `title:*gold*`) */
  q: string;
  /** Maximum number of products to return in this page */
  n: number;
  /** Relay pagination cursor (`after`); null for the first page */
  cursor: string | null;
}

/** A Shopify money value: a decimal amount string plus its ISO currency code. */
export interface ShopifyMoney {
  /** Numeric value as a string (e.g. "14.99") */
  amount: string;
  /** ISO currency code (e.g. "USD") */
  currencyCode?: string;
}

/**
 * A media node from the product's `media` connection. Only `MediaImage` nodes
 * carry an `image`; other media types (video, model3d) leave it undefined.
 */
export interface ShopifyMediaNode {
  id: string;
  /** Media type discriminator, e.g. "IMAGE", "VIDEO" */
  mediaContentType: string;
  /** Alt text (present on MediaImage nodes) */
  alt?: string | null;
  /** The image payload (present on MediaImage nodes) */
  image?: {
    url: string;
    width?: number | null;
    height?: number | null;
  } | null;
}

/**
 * Represents a product variant node from the Shopify GraphQL Storefront API.
 *
 * @example
 * ```typescript
 * const variant: ShopifyVariantNode = {
 *   id: "gid://shopify/ProductVariant/36127200805031",
 *   title: "Default Title",
 *   sku: "CHEM-001-500G",
 *   availableForSale: true,
 *   weight: 3.0,
 *   weightUnit: "OUNCES",
 *   price: { amount: "29.99", currencyCode: "USD" },
 *   compareAtPrice: null,
 *   selectedOptions: [{ name: "Title", value: "Default Title" }],
 * };
 * ```
 */
export interface ShopifyVariantNode {
  /** Globally unique variant id, e.g. "gid://shopify/ProductVariant/36127200805031" */
  id: string;
  /** Display title of the variant (e.g. "Default Title", "500g Bottle") */
  title: string;
  /** Stock Keeping Unit identifier */
  sku: string | null;
  /** Whether the variant is currently available for purchase */
  availableForSale: boolean;
  /** Numeric weight value */
  weight: number;
  /** Unit of weight measurement */
  weightUnit: 'POUNDS' | 'OUNCES' | 'GRAMS' | 'KILOGRAMS';
  /** Selling price */
  price: ShopifyMoney;
  /** Compare-at (list) price, or null when not on sale */
  compareAtPrice: ShopifyMoney | null;
  /** The option values selected for this variant */
  selectedOptions: Array<{ name: string; value: string }>;
  /** Whether the variant is currently in stock */
  currentlyNotInStock: boolean;
}

/**
 * Represents a product node from the Shopify GraphQL Storefront API.
 *
 * @example
 * ```typescript
 * const product: ShopifyProductNode = {
 *   id: "gid://shopify/Product/6047654445205",
 *   title: "Gold Testing Kit",
 *   handle: "gold-test-kit",
 *   descriptionHtml: "<p>Professional gold testing kit</p>",
 *   onlineStoreUrl: "https://www.example.com/products/gold-test-kit",
 *   variants: { edges: [{ node: { title: "Default Title", sku: "GTK-001" } }] },
 * };
 * ```
 */
export interface ShopifyProductNode {
  /** Shopify global ID (e.g. "gid://shopify/Product/6047654445205") */
  id: string;
  /** Display title of the product */
  title: string;
  /** URL-friendly slug for the product */
  handle: string;
  /** Manufacturer / brand */
  vendor?: string;
  /** Product type / category */
  productType?: string;
  /** Storefront tags */
  tags?: string[];
  /** Full product description as HTML */
  descriptionHtml: string;
  /** Whether any variant is available for sale */
  availableForSale?: boolean;
  /** Full URL to the product on the online store (null for unpublished products) */
  onlineStoreUrl: string | null;
  /** Min/max variant price range */
  priceRange?: {
    minVariantPrice: ShopifyMoney;
    maxVariantPrice: ShopifyMoney;
  };
  /**
   * The product's featured (primary) image, returned already transformed to a
   * thumbnail size by the query's `url(transform: ...)` argument.
   */
  featuredImage?: {
    url: string;
    altText?: string | null;
  } | null;
  /** Product media (images etc.) in relay-style edges/node format */
  media?: {
    edges: Array<{ node: ShopifyMediaNode }>;
  };
  /** Product variants in Shopify's relay-style edges/node format */
  variants: {
    edges: Array<{ node: ShopifyVariantNode }>;
  };
}

/**
 * Represents the full response from a Shopify GraphQL product search query.
 * May contain partial errors (e.g. permission-denied fields) alongside valid data.
 */
export interface ShopifySearchResponse {
  /** Array of GraphQL errors (e.g. permission denied for specific fields) */
  errors?: Array<{
    /** Human-readable error message */
    message: string;
    /** Source locations in the query where the error occurred */
    locations?: Array<{ line: number; column: number }>;
    /** Path to the field that caused the error */
    path?: (string | number)[];
    /** Additional error metadata */
    extensions?: {
      /** Error code (e.g. "ACCESS_DENIED") */
      code: string;
      /** Link to relevant documentation */
      documentation: string;
      /** Description of required access scope */
      requiredAccess: string;
    };
  }>;
  /** The query result data */
  data: {
    /** Product search results in relay-style edges/node format */
    products: {
      /** Relay pagination info */
      pageInfo?: {
        hasNextPage: boolean;
        endCursor: string | null;
      };
      /** Array of product edge objects */
      edges: Array<{
        /** The product node data */
        node: ShopifyProductNode;
      }>;
    };
  };
  /** Query cost and performance metadata */
  extensions?: {
    /** API cost information */
    cost?: {
      /** The computed cost of the query */
      requestedQueryCost: number;
    };
  };
}

const logger = new Logger('typeGuards.shopify');

const shopifyVariantNodeSchema = v.object({
  id: v.string(),
  title: v.string(),
  sku: v.nullable(v.string()),
  availableForSale: v.boolean(),
  currentlyNotInStock: v.boolean(),
  weight: v.number(),
  weightUnit: v.picklist(['POUNDS', 'OUNCES', 'GRAMS', 'KILOGRAMS']),
  price: v.object({
    amount: v.string(),
  }),
});

/**
 * Type guard to validate if an object is a valid Shopify variant node.
 * Checks for the presence and correct types of all required variant properties
 * including title, SKU, price, weight, and availability fields.
 *
 * @category Typeguards
 * @param variant - The object to validate
 * @returns Type predicate indicating if the object is a valid ShopifyVariantNode
 * @example
 * ```typescript
 * const variant = {
 *   id: "gid://shopify/ProductVariant/123",
 *   title: "Default Title",
 *   sku: "GTK-001",
 *   availableForSale: true,
 *   weight: 3.0,
 *   weightUnit: "OUNCES",
 *   price: { amount: "14.99" }
 * };
 *
 * if (isShopifyVariantNode(variant)) {
 *   console.log("Valid variant:", variant.sku);
 * }
 * ```
 * @source
 */
export function isShopifyVariantNode(variant: unknown): variant is ShopifyVariantNode {
  return v.safeParse(shopifyVariantNodeSchema, variant).success;
}

const shopifyProductNodeSchema = v.object({
  id: v.string(),
  title: v.string(),
  handle: v.string(),
  descriptionHtml: v.string(),
  // Null for products not published to the online store; initProductBuilders
  // falls back to `${baseURL}/products/${handle}`.
  onlineStoreUrl: v.nullable(v.string()),
  variants: v.object({
    edges: v.array(
      v.object({
        node: shopifyVariantNodeSchema,
      }),
    ),
  }),
});

/**
 * Type guard to validate if an object is a valid Shopify product node.
 * Checks for the presence and correct types of all required product properties
 * and validates that all nested variant nodes are also valid.
 *
 * @category Typeguards
 * @param product - The object to validate
 * @returns Type predicate indicating if the object is a valid ShopifyProductNode
 * @example
 * ```typescript
 * const product = {
 *   id: "gid://shopify/Product/123",
 *   title: "Gold Test Kit",
 *   handle: "gold-test-kit",
 *   descriptionHtml: "<p>A gold testing kit</p>",
 *   onlineStoreUrl: "https://example.com/products/gold-test-kit",
 *   variants: { edges: [{ node: validVariant }] }
 * };
 *
 * if (isShopifyProductNode(product)) {
 *   console.log("Valid product:", product.title);
 * }
 * ```
 * @source
 */
export function isShopifyProductNode(product: unknown): product is ShopifyProductNode {
  return v.safeParse(shopifyProductNodeSchema, product).success;
}

const shopifyNodesResponseSchema = v.object({
  data: v.object({ nodes: v.array(v.unknown()) }),
});

/**
 * Type guard for a Storefront API `nodes(ids:)` response. The nodes themselves are not checked:
 * a missing product is `null` there.
 *
 * @category Typeguards
 * @param response - The response to validate
 * @returns Whether the response carries a list of nodes
 * @example
 * ```typescript
 * isShopifyNodesResponse({ data: { nodes: [null] } }); // true
 * isShopifyNodesResponse({ errors: [] }); // false
 * ```
 * @source
 */
export function isShopifyNodesResponse(
  response: unknown,
): response is { data: { nodes: unknown[] } } {
  return v.is(shopifyNodesResponseSchema, response);
}

const shopifySearchResponseSchema = v.object({
  data: v.object({
    products: v.object({
      edges: v.array(
        v.object({
          node: shopifyProductNodeSchema,
        }),
      ),
    }),
  }),
  extensions: v.optional(
    v.object({
      cost: v.object({
        requestedQueryCost: v.number(),
      }),
    }),
  ),
});

/**
 * Type guard to validate if a response from the Shopify GraphQL API is a valid
 * ShopifySearchResponse. Checks for the nested data.products.edges structure and
 * validates all product nodes within.
 *
 * @category Typeguards
 * @param response - The response object to validate
 * @returns Type predicate indicating if the response is a valid ShopifySearchResponse
 * @example
 * ```typescript
 * const response = await fetch(shopifyGraphQLUrl, { method: "POST", body: query });
 * const json = await response.json();
 *
 * if (isValidShopifySearchResponse(json)) {
 *   const products = json.data.products.edges.map(e => e.node);
 *   console.log(`Found ${products.length} products`);
 * }
 * ```
 * @source
 */
export function isValidShopifySearchResponse(response: unknown): response is ShopifySearchResponse {
  const parsed = v.safeParse(shopifySearchResponseSchema, response);
  if (!parsed.success) {
    logger.warn('isValidShopifySearchResponse: response is not a valid ShopifySearchResponse', {
      response,
      parsed,
      issues: parsed.issues,
    });
  }
  return parsed.success;
}

/** Width (px) requested from the Shopify CDN for derived image thumbnails. */
const SHOPIFY_THUMBNAIL_WIDTH = 200;

/**
 * Status codes Shopify uses in its own way: one it invented (`430`, `540`) or a standard one it
 * gives a store-wide meaning (`402`, `423`).
 * @see https://shopify.dev/docs/api/usage/response-codes
 */
const SHOPIFY_STATUS = {
  /** The shop is frozen until its owner pays the outstanding balance. */
  SHOP_FROZEN: 402,
  /** The shop is locked, for exceeding API limits or an account issue. */
  SHOP_LOCKED: 423,
  /** Shopify rejected the request as possibly malicious. */
  SECURITY_REJECTION: 430,
  /** The endpoint is temporarily disabled and will be back shortly. */
  TEMPORARILY_DISABLED: 540,
} as const;

/**
 * Base class for Shopify-based suppliers that provides common functionality for
 * interacting with the Shopify GraphQL Storefront API.
 *
 * @remarks
 * This base class queries the Shopify GraphQL API at `{apiURL}/api/{apiVersion}/graphql.json`
 * using a POST request with a product search query. The API is unauthenticated and uses the
 * public Storefront API endpoint available on `myshopify.com` domains.
 *
 * Subclasses only need to provide the `apiURL` (the myshopify.com domain) along with the
 * standard supplier properties (supplierName, baseURL, shipping, country, paymentMethods).
 *
 * @category Suppliers
 * @example
 * ```typescript
 * // Create a new class using the SupplierBaseShopify class
 * export default class SupplierMyStore
 *   extends SupplierBaseShopify
 *   implements ISupplier
 * {
 *   public static readonly supplierName: string = "My Store";
 *   public static readonly baseURL: string = "https://www.mystore.com";
 *   public static readonly shipping: ShippingRange = "domestic";
 *   public static readonly country: CountryCode = "US";
 *   public static readonly paymentMethods: PaymentMethod[] = ["mastercard", "visa"];
 *   protected apiURL: string = "my-store.myshopify.com";
 * }
 * ```
 * @source
 */
export abstract class SupplierBaseShopify
  extends SupplierBase<ShopifyProductNode, Product>
  implements ISupplier
{
  /** Shopify GraphQL API version */
  protected apiVersion: string = '2026-04';

  // Shopify's search DSL supports AND/OR/NOT, so advanced queries are translated
  // server-side instead of using the keyword-only fallback.
  protected readonly supportsNativeAdvancedSearch: boolean = true;

  // One request fetches the whole batch.
  protected refreshBatchSize: number = 100;

  /**
   * Gives Shopify's own status codes their meaning: a `430` security rejection is a bot check,
   * and a frozen (`402`), locked (`423`) or temporarily disabled (`540`) shop is unavailable.
   * Cloudflare's codes, which Shopify stores also return, are already handled for every supplier.
   * @param error - The error as the shared normalizer classified it
   * @returns A more specific error for one of Shopify's codes, else the error unchanged
   * @example
   * ```typescript
   * this.refineError(new SupplierHttpError('HTTP Error: 430', { status: 430 }));
   * // => SupplierChallengeError: Shopify 430: request rejected as possibly malicious
   * this.refineError(new SupplierHttpError('HTTP Error: 540', { status: 540 }));
   * // => SupplierUnavailableError: Shopify 540: endpoint temporarily disabled
   * this.refineError(new SupplierHttpError('HTTP Error: 500', { status: 500 })); // unchanged
   * ```
   * @source
   */
  protected override refineError(error: SupplierError): SupplierError {
    // Only a plain HTTP error; anything narrower has been classified already.
    if (!(error instanceof SupplierHttpError) || error.code !== SUPPLIER_ERROR_CODE.HTTP) {
      return error;
    }
    const options = httpErrorOptions(error);
    switch (error.status) {
      case SHOPIFY_STATUS.SECURITY_REJECTION:
        return new SupplierChallengeError(
          'Shopify 430: request rejected as possibly malicious',
          options,
        );
      case SHOPIFY_STATUS.TEMPORARILY_DISABLED:
        return new SupplierUnavailableError('Shopify 540: endpoint temporarily disabled', options);
      case SHOPIFY_STATUS.SHOP_FROZEN:
        return new SupplierUnavailableError('Shopify 402: the shop is frozen', {
          ...options,
          retryable: false,
        });
      case SHOPIFY_STATUS.SHOP_LOCKED:
        return new SupplierUnavailableError('Shopify 423: the shop is locked', {
          ...options,
          retryable: false,
        });
      default:
        return error;
    }
  }

  /**
   * Derives the unique product key from a Shopify product node: its globally
   * unique GraphQL id (e.g. `gid://shopify/Product/5710116421799`). Stable
   * regardless of `onlineStoreUrl` (which can be null for unpublished products).
   * @param data - The raw Shopify product node
   * @returns The product's gid
   * @example
   * ```typescript
   * this.getUniqueProductKey(node); // "gid://shopify/Product/5710116421799"
   * ```
   * @source
   */
  protected getUniqueProductKey(data: ShopifyProductNode): string {
    return String(data.id);
  }

  /**
   * Builds the GraphQL variables for the `Catalog` query. The query text itself lives in
   * `@/queries/shopify-product-query.gql`; only the search string and page size vary. An advanced
   * (boolean) query is translated to Shopify's search DSL (AND/OR/NOT); a plain query is matched as
   * a title wildcard.
   *
   * @param query - The search term to match
   * @param limit - Maximum number of products to return
   * @returns The GraphQL variables for the products query
   * @example
   * ```typescript
   * const variables = this.getGraphQLVariables("gold", 200);
   * // Returns { q: "title:*gold*", n: 200, cursor: null }
   * ```
   * @source
   */
  protected getGraphQLVariables(query: string, limit: number): ShopifyQueryVariables {
    const parsed = this.getAst();
    const queryString = parsed.isAdvanced
      ? translateAstToShopifyQuery(parsed.ast)
      : `title:*${query}*`;
    return { q: queryString, n: limit, cursor: null };
  }

  /**
   * Query products from the Shopify GraphQL Storefront API.
   *
   * @param query - The search term to query for
   * @param limit - The maximum number of products to return
   * @returns A promise that resolves to an array of ProductBuilder instances or void
   * @example
   * ```typescript
   * const products = await this.queryProducts("gold test kit", 10);
   * if (products) {
   *   for (const product of products) {
   *     const built = await product.build();
   *     console.log(built.title, built.price);
   *   }
   * }
   * ```
   * @source
   */
  protected async queryProducts(
    query: string,
    limit: number = this.limit,
  ): Promise<ProductBuilder<Product>[] | void> {
    this.logger.info('Starting product search', { query, limit });
    // The `first` over-fetch (200) gives the fuzzy filter a wide candidate pool before slicing back
    // down to `limit`.
    const searchRequest = await this.postGraphQL(
      searchProductsQuery,
      this.getGraphQLVariables(query, 200),
    );
    if (!isValidShopifySearchResponse(searchRequest)) {
      this.logger.error('Invalid Shopify search response', { response: searchRequest });
      throw new SupplierResponseFormatError('Invalid Shopify search response', {
        cause: { searchRequest },
      });
      //return;
    }

    const products = searchRequest.data.products.edges.map((edge) => edge.node);

    if (products.length === 0) {
      this.logger.debug('Shopify search returned no products', { query });
      return;
    }

    this.logger.debug(`Query returned ${products.length} products`, { products });

    const fuzzResults = this.fuzzyFilterAst<ShopifyProductNode>(products);
    const filteredResults = this.filterProducts(fuzzResults);
    this.logger.debug('Applied fuzzy filter to search results', {
      query,
      searchRequest,
      products,
      fuzzResults,
      filteredResults,
    });

    return this.initProductBuilders(filteredResults.slice(0, limit));
  }

  /**
   * Posts a query to the Storefront API.
   *
   * @param document - The parsed query
   * @param variables - Its variables
   * @returns The unvalidated response
   * @example
   * ```typescript
   * await this.postGraphQL(productsByIdQuery, { ids: ['gid://shopify/Product/1'] });
   * // { data: { nodes: [{ id: 'gid://shopify/Product/1', … }] } }
   * ```
   * @source
   */
  private async postGraphQL(document: DocumentNode, variables: object): Promise<unknown> {
    // The .gql import is a parsed DocumentNode (vite-plugin-graphql-loader); the Shopify endpoint
    // wants the raw query text, so print it and pass the variables alongside.
    const query = print(document);
    this.logger.debug('Sending Shopify GraphQL query', {
      query,
      variables,
      apiURL: this.apiURL,
      apiVersion: this.apiVersion,
    });

    const response = await this.httpPostJson({
      path: `/api/${this.apiVersion}/graphql.json`,
      host: this.apiURL,
      body: { query, variables },
      headers: {
        'Content-Type': 'application/json',
      },
    });

    this.logger.debug('Received Shopify GraphQL response', { response });
    return response;
  }

  /**
   * Fetches specific products in one request by their GIDs (their {@link getUniqueProductKey}).
   * {@link filterProducts} is skipped, since it only decides what a search surfaces.
   *
   * @param refs - The products to fetch
   * @returns Builders for the products found; one the store no longer sells comes back as `null`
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
    const response = await this.postGraphQL(productsByIdQuery, {
      ids: refs.map((ref) => ref.cacheKey),
    });
    assertResponseFormat(isShopifyNodesResponse(response), 'Invalid Shopify products response', {
      cause: { response },
    });

    // Nodes come back in request order.
    const nodes: ShopifyProductNode[] = [];
    const failed = new Set<string>();
    response.data.nodes.forEach((node, index) => {
      if (isShopifyProductNode(node)) {
        nodes.push(node);
      } else if (node !== null && refs[index]) {
        failed.add(refs[index].cacheKey);
      }
    });
    return { builders: this.initProductBuilders(nodes), failed };
  }

  /**
   * Hook for excluding product nodes after fuzzy matching but before they are
   * turned into builders. The base implementation is a pass-through; subclasses
   * override it to drop nodes that shouldn't surface in results (for example,
   * filtering out non-chemical equipment by its storefront tags).
   * @param products - The fuzzy-matched Shopify product nodes
   * @returns The nodes that should be built into products
   * @example
   * ```typescript
   * this.filterProducts(nodes); // Base: returns `nodes` unchanged
   * ```
   * @source
   */
  protected filterProducts(products: ShopifyProductNode[]): ShopifyProductNode[] {
    return products;
  }

  /**
   * Builds a {@link QuantityObject} directly from a variant's structured
   * `weight`/`weightUnit` pair, bypassing the string quantity parser. The parser
   * requires the leading digit of a quantity to be non-zero, so a sub-1 weight
   * such as `0.3` would be misread as `3`; using the numeric value avoids that.
   * The unit is standardized (Shopify reports `POUNDS`/`GRAMS`/etc.), and a
   * missing, non-finite, or non-positive weight yields undefined.
   * @param weight - The variant's numeric weight
   * @param weightUnit - The variant's weight unit (e.g. `"POUNDS"`)
   * @returns The quantity object, or undefined when it can't be derived
   * @example
   * ```typescript
   * this.weightQuantity(0.3, "POUNDS") // Returns { quantity: 0.3, uom: "lb" }
   * this.weightQuantity(0, "GRAMS")    // Returns undefined
   * ```
   * @source
   */
  protected weightQuantity(weight: number, weightUnit: string): QuantityObject | undefined {
    if (!Number.isFinite(weight) || weight <= 0) return undefined;
    const uom = standardizeUom(weightUnit);
    if (!uom) return undefined;
    return { quantity: weight, uom };
  }

  /**
   * Initialize product builders from Shopify GraphQL search response data.
   * Transforms Shopify product nodes into ProductBuilder instances, handling:
   * - Extracting the "Default Title" variant as the primary product data (price, SKU, quantity),
   *   falling back to the first variant if no "Default Title" variant exists
   * - Excluding the "Default Title" variant from the variants list
   * - Basic product information (title, URL, supplier)
   * - Pricing via parsePrice for proper currency detection
   * - Product descriptions
   * - SKU and product IDs
   * - Quantity parsing from SKU, title, and description fields
   * - Variant mapping with price and weight information
   *
   * @param results - Array of Shopify product nodes from search results
   * @returns Array of ProductBuilder instances initialized with Shopify product data
   * @source
   */
  protected initProductBuilders(results: ShopifyProductNode[]): ProductBuilder<Product>[] {
    return mapDefined(results, (product) => {
      const defaultVariantIndex = product.variants.edges.findIndex(
        (edge) => edge.node.title === 'Default Title',
      );
      const primaryVariant =
        defaultVariantIndex !== -1
          ? product.variants.edges[defaultVariantIndex].node
          : product.variants.edges[0]?.node;

      if (!primaryVariant) return;
      this.logger.debug('Selected primary variant', { primaryVariant });

      const parsedPrice = parsePrice(`$${primaryVariant.price.amount}`);
      if (!parsedPrice) return;
      // Stores price in their own currency (AsesChem is INR), which the `$` above doesn't know.
      const currencyCode = primaryVariant.price.currencyCode ?? parsedPrice.currencyCode;

      // onlineStoreUrl is null for products not published to the online store;
      // fall back to the canonical product path built from the handle.
      const url = product.onlineStoreUrl ?? `${this.baseURL}/products/${product.handle}`;
      // Description is HTML; keep a plain-text copy for display and for the
      // chemical-identifier parsing below (the parsers strip markup themselves,
      // but plain text also feeds findCAS/findMolarity).
      const descriptionText = htmlToAscii(product.descriptionHtml);

      const builder = new ProductBuilder<Product>(this.baseURL);

      builder
        .setBasicInfo(product.title, url, this.supplierName)
        .setMatchPercentage(this.matchScoreOf(product))
        .setPricing(
          parsedPrice.price,
          currencyCode,
          CURRENCY_SYMBOL_MAP[currencyCode] ?? currencyCode,
        )
        .setAvailability(
          primaryVariant.currentlyNotInStock ? AVAILABILITY.OUT_OF_STOCK : AVAILABILITY.IN_STOCK,
        )
        .setDescription(descriptionText)
        .setSku(primaryVariant.sku)
        .setID(product.id)
        .addImages(this.productImages(product))
        .setCacheKey(this.getUniqueProductKey(product));

      // Parse the chemical identifiers out of the title + description. CAS is
      // handled by findCAS; parseChemicalSpecs pulls formula, molecular weight,
      // purity, and SMILES from the (HTML) description; molarity → concentration.
      const identifierText = `${product.title}\n${descriptionText}`;
      builder.setCAS(findCAS(identifierText));
      const specs = parseChemicalSpecs(product.descriptionHtml);
      builder
        .setFormula(specs.formula)
        .setMoleweight(specs.molecularWeight)
        .setPurity(specs.purity)
        .setSmiles(specs.smiles)
        .setConcentration(firstMap(findMolarity, [product.title, descriptionText]));

      // Prefer the listed pack size (title, then sku/description), which reflects
      // the product amount. The variant weight includes packaging and runs high,
      // so it's only a fallback — and it's read from the structured weight fields
      // rather than a parsed string to preserve sub-1 values (e.g. 0.3 lb).
      const parseableQuantityStrings = [product.title, primaryVariant.sku ?? '', descriptionText];
      this.logger.debug('Collected strings to parse for quantity', { parseableQuantityStrings });
      const quantity =
        firstMap(parseQuantity, parseableQuantityStrings) ??
        this.weightQuantity(primaryVariant.weight, primaryVariant.weightUnit);

      if (isQuantityObject(quantity)) {
        // Standardize imperial units (e.g. lb/oz) to metric before storing.
        const standard = toMetricQuantity(quantity);
        builder.setQuantity(standard.quantity, standard.uom);
      } else {
        this.logger.warn('Failed to parse quantity from primary variant, defaulting to 1 EA', {
          parseableQuantityStrings,
          quantity,
          builder,
          product,
        });

        builder.setQuantity(1, UOM.EA);
      }

      const remainingVariants = product.variants.edges.filter(
        (_edge, index) => index !== defaultVariantIndex,
      );

      for (const variantEdge of remainingVariants) {
        const variant = variantEdge.node;
        if (!variant.price.amount) continue;
        const variantPrice = parsePrice(`$${variant.price.amount}`);

        const parsedQuantity =
          firstMap(parseQuantity, [this.variantSizeText(variant), variant.sku ?? '']) ??
          this.weightQuantity(variant.weight, variant.weightUnit);
        const quantity = isQuantityObject(parsedQuantity)
          ? toMetricQuantity(parsedQuantity)
          : undefined;

        builder.addVariant({
          id: variant.id,
          title: variant.title,
          sku: variant.sku ?? undefined,
          price: variantPrice?.price,
          status: variant.currentlyNotInStock ? AVAILABILITY.OUT_OF_STOCK : AVAILABILITY.IN_STOCK,
          ...(quantity ?? { quantity: 1, uom: UOM.EA }),
        });
      }

      this.enrichBuilder(builder, product);

      return builder;
    });
  }

  /**
   * Hook for attaching supplier-specific fields to a freshly built product from
   * its raw Shopify node, which carries data not stored on the builder (e.g.
   * `tags`). The base implementation is a no-op; subclasses override it, for
   * example to derive a purity grade from storefront tags.
   * @param builder - The product builder being populated
   * @param product - The raw Shopify product node it was built from
   * @returns Nothing; the builder is mutated in place
   * @example
   * ```typescript
   * this.enrichBuilder(builder, product); // Base: no-op
   * ```
   * @source
   */
  protected enrichBuilder(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    builder: ProductBuilder<Product>,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    product: ShopifyProductNode,
  ): void {
    // No-op by default; suppliers override to attach fields derived from the node.
  }

  /**
   * Hook for the text a variant's pack size is parsed from. The base returns the variant title;
   * subclasses override it when the store writes sizes in a form the quantity parser can't read
   * (e.g. `5# Bag` for five pounds).
   * @param variant - The raw Shopify variant node
   * @returns The text to parse for the variant's pack size
   * @example
   * ```typescript
   * this.variantSizeText(variant); // Base: "500 g"
   * ```
   * @source
   */
  protected variantSizeText(variant: ShopifyVariantNode): string {
    return variant.title;
  }

  /**
   * Sets the product's quantity from its first variant's pack size, converted to metric. For
   * stores whose titles carry no size and whose variant weight is a shipping weight, the variant
   * title is the only reliable source. Call it from {@link enrichBuilder}.
   * @param builder - The product builder to update
   * @param product - The raw Shopify product node
   * @returns True when a pack size was read and set
   * @example
   * ```typescript
   * this.setQuantityFromFirstVariant(builder, product); // first variant "5 lbs"
   * // builder.get("quantity") === 2.27, builder.get("uom") === "kg"
   * ```
   * @source
   */
  protected setQuantityFromFirstVariant(
    builder: ProductBuilder<Product>,
    product: ShopifyProductNode,
  ): boolean {
    const firstVariant = product.variants.edges[0]?.node;
    if (!firstVariant) return false;
    const packSize = parseQuantity(this.variantSizeText(firstVariant));
    if (!packSize) return false;
    const metric = toMetricQuantity(packSize);
    builder.setQuantity(metric.quantity, metric.uom);
    return true;
  }

  /**
   * Maps the product's images to a flat list of {@link ProductImage} entries: one full-size `image`
   * entry per `IMAGE` node in the `media` connection (in response order), each followed by its
   * `thumbnail` entry. The primary image's thumbnail is the query's `featuredImage` — Shopify's
   * pre-transformed thumbnail of that same image — while the rest use a CDN width-derived thumbnail.
   * Non-image media (video, model3d) and images without a URL are skipped.
   * @param product - The Shopify product node
   * @returns The product's image/thumbnail entries in order, or an empty array when it has none
   * @example
   * ```typescript
   * this.productImages(product);
   * // => [{ href: "https://cdn.shopify.com/s/files/.../x.jpg?v=1", type: "image", altText: "Sodium Chloride" },
   * //     { href: "https://cdn.shopify.com/s/files/.../x_150x150_crop_center.jpg?v=1", type: "thumbnail" }]
   * ```
   * @source
   */
  protected productImages(product: ShopifyProductNode): ProductImage[] {
    const featured = product.featuredImage?.url;
    const images: ProductImage[] = [];

    for (const { node } of product.media?.edges ?? []) {
      const url = node.image?.url;
      if (node.mediaContentType !== 'IMAGE' || !url) continue;

      const image: ProductImage = { href: url, type: 'image' };
      if (node.alt) image.altText = node.alt;
      images.push(image);

      // The primary image's thumbnail is Shopify's pre-transformed featuredImage;
      // the rest fall back to a CDN width-derived thumbnail.
      const thumbnail = images.length === 1 && featured ? featured : this.thumbnailUrl(url);
      if (thumbnail) images.push({ href: thumbnail, type: 'thumbnail' });
    }
    return images;
  }

  /**
   * Derives a thumbnail-sized URL for a Shopify CDN image by setting its `width`
   * query parameter, which the CDN honours to serve a resized image. Returns
   * undefined for non-Shopify-CDN or unparseable URLs so the caller falls back to
   * the full image.
   * @param url - The full-size image URL
   * @param width - The target thumbnail width in pixels
   * @returns The resized image URL, or undefined when it can't be derived
   * @example
   * ```typescript
   * this.thumbnailUrl("https://cdn.shopify.com/s/files/1/x.jpg?v=1");
   * // => "https://cdn.shopify.com/s/files/1/x.jpg?v=1&width=200"
   * ```
   * @source
   */
  protected thumbnailUrl(url: string, width: number = SHOPIFY_THUMBNAIL_WIDTH): string | undefined {
    if (!URL.canParse(url)) return undefined;
    const parsed = new URL(url);
    if (!parsed.hostname.includes('cdn.shopify')) return undefined;
    parsed.searchParams.set('width', String(width));
    return String(parsed);
  }

  /**
   * Returns the product builder as-is since all product data is available from the search response.
   * Wrapped in getProductDataWithCache for caching support.
   *
   * @param product - The product builder to return
   * @returns Promise resolving to the product builder or void
   * @source
   */
  protected async getProductData(
    product: ProductBuilder<Product>,
  ): Promise<ProductBuilder<Product> | void> {
    return this.getProductDataWithCache(product, async (builder) => builder);
  }

  /**
   * Selects the title of a product from the Shopify search response for fuzzy matching.
   *
   * @param data - Shopify product node from search response
   * @returns The title of the product
   * @source
   */
  protected titleSelector(data: ShopifyProductNode): string {
    return data.title;
  }
}
