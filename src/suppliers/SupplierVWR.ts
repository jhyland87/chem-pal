import {
  assertExpected,
  assertResponseFormat,
  ProductUnavailableError,
  SearchAbortedError,
  SupplierAuthError,
  SupplierHttpError,
} from '@/helpers/supplierErrors';
import { AVAILABILITY } from '@/constants/common';
import type { ProductLookup, ProductRef } from '@/helpers/productRef';
import { parseQuantity } from '@/helpers/quantity';
import { ProductBuilder } from '@/utils/ProductBuilder';
import { detectTermType } from '@/utils/search-query/detectTermType';
import { SupplierBase } from './SupplierBase';
import { getErrorMessage } from '@/helpers/exceptions';
import * as v from 'valibot';

/**
 * OAuth token response from the VWR (Avantor) authorization server.
 * Returned by `POST /authorizationserver/oauth/token`.
 *
 * @example
 * ```typescript
 * const token: VWRTokenResponse = {
 *   access_token: "PBPYm7hlpLqjKwN4s9H3HRLBNNU",
 *   token_type: "bearer",
 *   expires_in: 39047,
 *   scope: "openid",
 * };
 * ```
 */
export interface VWRTokenResponse {
  /** Bearer access token used in the `Authorization` header of subsequent calls. */
  access_token: string;
  /** Token type, always `"bearer"` for this API. */
  token_type: string;
  /** Lifetime of the token in seconds. */
  expires_in: number;
  /** OAuth scope granted to the token. */
  scope?: string;
}

/** A product image reference returned inline on a VWR search product. */
export interface VWRImage {
  /** Absolute URL to the rendered image asset. */
  url: string;
  /** Image role, e.g. `"PRIMARY"`. */
  imageType?: string;
  /** Image format, e.g. `"original"`. */
  format?: string;
  /** Alt text for the image. */
  altText?: string;
}

/** A per-unit-of-measure price entry on a VWR search product. */
export interface VWRUomSpecificPrice {
  /** Numeric price value. */
  value: number;
  /** ISO currency code, e.g. `"USD"`. */
  currencyIso?: string;
  /** Pre-formatted display price, e.g. `"$335.55"`. */
  formattedValue?: string;
  /** Human-readable unit description, e.g. `"Each (2,500ml)"`. */
  uomDescription?: string;
}

/** Base-product stock summary embedded in a VWR search product. */
export interface VWRSearchStock {
  /** Stock status, e.g. `"inStock"`. */
  stockLevelStatus?: string;
}

/**
 * A single product entry in a VWR search response (`products[]`).
 * The `baseProduct` id is used to fetch detail, asset, and substance data.
 */
export interface VWRSearchProduct {
  /** Product/variant code, e.g. `"NA3626344"`. Matches an ordertable `productRows[].code`. */
  code: string;
  /** Base product id used for detail/asset/substance lookups, e.g. `"11805968"`. */
  baseProduct: string;
  /** Preferred display title. */
  displayName?: string;
  /** Fallback name when `displayName` is absent. */
  name?: string;
  /** Long description. */
  description?: string;
  /** Per-UOM price entries; the first is used as the representative price. */
  uomSpecificPrices?: VWRUomSpecificPrice[];
  /** Inline image references. */
  images?: VWRImage[];
  /** Base-product stock summary. */
  stock?: VWRSearchStock;
  /** VWR catalog number, e.g. `"80722-392"`. */
  vwrCatalogNumber?: string;
  /** Whether certificates (COA) are available. */
  certificatesAvailable?: boolean;
  /** Whether an SDS/MSDS is available. */
  msdsAvailable?: boolean;
  /** Whether the product is discontinued. */
  discontinued?: boolean;
  /** Whether the product is restricted (e.g. requires a license); excluded from results. */
  restricted?: boolean;
}

/** Pagination metadata on a VWR search response. */
export interface VWRSearchPagination {
  /** Zero-based index of the current page. */
  currentPage?: number;
  /** Page size (the API caps this at 10 regardless of the requested value). */
  pageSize?: number;
  /** Total number of pages available for the query. */
  totalPages?: number;
  /** Total number of matching results across all pages. */
  totalResults?: number;
}

/** Response envelope for `POST /products/search`. */
export interface VWRSearchResponse {
  /** Matching products for the current page. */
  products: VWRSearchProduct[];
  /** Pagination metadata used to walk subsequent pages. */
  pagination?: VWRSearchPagination;
}

/** A price entry on a VWR ordertable product row. */
export interface VWROrdertablePrice {
  /** Numeric list price. */
  listPrice: number;
  /** Pre-formatted display price. */
  formattedValue?: string;
  /** ISO currency code, e.g. `"USD"`. */
  currencyCode?: string;
  /** Unit of measure code, e.g. `"EA"`. */
  skuUOM?: string;
  /** Human-readable unit description. */
  uomDescription?: string;
}

/** A key/value cell in an ordertable row's `colCellMap.entry`. */
export interface VWRColCellEntry {
  /** Column key, e.g. `"o_size"` or `"o_pack_type"`. */
  key: string;
  /** Column value, e.g. `"2.5 L"`. */
  value: string;
}

/** A purchasable variant row in a VWR ordertable response. */
export interface VWRProductRow {
  /** Variant code, e.g. `"NA2226459"`. */
  code: string;
  /** Catalog number used for stock-availability lookups, e.g. `"CA71008-946"`. */
  catalogNumber: string;
  /** Variant name. */
  name?: string;
  /** Column cells carrying pack type and size. */
  colCellMap?: { entry: VWRColCellEntry[] };
  /** Price entries for the variant. */
  prices?: VWROrdertablePrice[];
  /** Direct SDS download link for the variant. */
  downloadSDSLink?: string;
  /** Whether an SDS/MSDS is available for the variant. */
  msdsAvailable?: boolean;
  /** Whether the variant is discontinued. */
  discontinued?: boolean;
}

/** Response envelope for `GET /api/product/ordertable`. */
export interface VWROrdertableResponse {
  /** Variant rows for the base product. */
  productRows: VWRProductRow[];
  /** Base-product SDS download link. */
  downloadSDSLink?: string;
}

/** A document/certificate asset reference for a VWR base product. */
export interface VWRAssetReference {
  /** Asset category. */
  assetType?: 'MSDS' | 'CERTIFICATE_OF_ANALYSIS' | 'CERTIFICATE_OF_QUALITY';
  /** Absolute URL to the downloadable asset. */
  url: string;
  /** Languages the asset is available in, e.g. `["en_US", "en_CA"]`. */
  languageLists?: string[];
  /** Batch number for certificate-of-analysis assets. */
  batchNumber?: string;
  /** Product display name. */
  productName?: string;
  /** Base product number. */
  productNumber?: string;
}

/** Response envelope for `GET /products/{baseProduct}/assetreferences`. */
export interface VWRAssetReferencesResponse {
  /** Document/certificate asset references. */
  assetReferences: VWRAssetReference[];
}

/** A chemical/technical attribute for a VWR substance. */
export interface VWRSubstanceAttribute {
  /** Attribute code, e.g. `"c_cas"`, `"c_formula"`. */
  code: string;
  /** Human-readable attribute name, e.g. `"CAS"`, `"Formula"`, `"MW_value"`. */
  name: string;
  /** Attribute value, e.g. `"7664-93-9"`. */
  value: string;
}

/** Response envelope for `GET /api/product/chemical/substance`. */
export interface VWRSubstanceResponse {
  /** Chemical/technical attributes (CAS, formula, molecular weight, etc.). */
  substanceAttributes: VWRSubstanceAttribute[];
}

/** A single specification row (e.g. `{ name: "Purity", result: "> 98 %" }`). */
export interface VWRSpecificationEntry {
  /** Specification name, e.g. `"Purity"`, `"Heavy Metals"`. */
  name: string;
  /** Specification result/value, e.g. `"> 98 %"`. */
  result: string;
}

/** Response body for `GET /api/product/chemical/specification` (a flat array of rows). */
export type VWRSpecificationResponse = VWRSpecificationEntry[];

/** Availability detail for a single catalog number in a stock response. */
export interface VWRStockDetail {
  /** Catalog number the availability applies to. */
  catalogNumber: string;
  /** Availability status and message. */
  availability: {
    /** Stock status, e.g. `"inStock"` or `"ON_ORDER"`. */
    stockStatus?: string;
    /** Human-readable availability message, e.g. `"Usually ships next day"`. */
    availabilityMessage?: string;
  };
}

/** Response envelope for `POST /api/product/getAnonymousStockAvailability`. */
export interface VWRStockResponse {
  /** Wrapper carrying the per-article availability details. */
  articleAvailabilityDetails: {
    /** One entry per requested catalog number. */
    articleAvailabilityDetail: VWRStockDetail[];
  };
}

const vwrTokenResponseSchema = v.object({
  access_token: v.string(),
  token_type: v.string(),
  expires_in: v.number(),
});

/**
 * Type guard validating a VWR OAuth token response. Requires a bearer `access_token`,
 * a `token_type`, and a numeric `expires_in` lifetime.
 * @category Typeguards
 * @param data - The response to validate
 * @returns Type predicate indicating whether `data` is a VWRTokenResponse
 * @example
 * ```typescript
 * isVWRTokenResponse({ access_token: "abc", token_type: "bearer", expires_in: 39047 }); // true
 * isVWRTokenResponse({ token_type: "bearer" }); // false
 * ```
 * @source
 */
export function isVWRTokenResponse(data: unknown): data is VWRTokenResponse {
  return v.safeParse(vwrTokenResponseSchema, data).success;
}

const vwrSearchProductSchema = v.looseObject({
  code: v.string(),
  baseProduct: v.string(),
});
const vwrSearchResponseSchema = v.object({
  products: v.array(vwrSearchProductSchema),
});

/**
 * Type guard validating a VWR product search response. Requires a `products` array whose
 * entries each carry at least a `code` and a `baseProduct` id (other fields are tolerated).
 * @category Typeguards
 * @param data - The response to validate
 * @returns Type predicate indicating whether `data` is a VWRSearchResponse
 * @example
 * ```typescript
 * isVWRSearchResponse({ products: [{ code: "NA3626344", baseProduct: "11805968" }] }); // true
 * isVWRSearchResponse({ products: [{ code: "NA3626344" }] }); // false (missing baseProduct)
 * ```
 * @source
 */
export function isVWRSearchResponse(data: unknown): data is VWRSearchResponse {
  return v.safeParse(vwrSearchResponseSchema, data).success;
}

const vwrProductRowSchema = v.looseObject({
  code: v.string(),
  catalogNumber: v.string(),
});
const vwrOrdertableResponseSchema = v.object({
  productRows: v.array(vwrProductRowSchema),
});

/**
 * Type guard validating a VWR ordertable (product detail) response. Requires a `productRows`
 * array whose entries each carry at least a `code` and `catalogNumber`.
 * @category Typeguards
 * @param data - The response to validate
 * @returns Type predicate indicating whether `data` is a VWROrdertableResponse
 * @example
 * ```typescript
 * isVWROrdertableResponse({ productRows: [{ code: "NA2226459", catalogNumber: "CA71008-946" }] }); // true
 * isVWROrdertableResponse({ productRows: "nope" }); // false
 * ```
 * @source
 */
export function isVWROrdertableResponse(data: unknown): data is VWROrdertableResponse {
  return v.safeParse(vwrOrdertableResponseSchema, data).success;
}

const vwrAssetReferenceSchema = v.looseObject({
  url: v.string(),
});
const vwrAssetReferencesResponseSchema = v.object({
  assetReferences: v.array(vwrAssetReferenceSchema),
});

/**
 * Type guard validating a VWR asset-references response. Requires an `assetReferences` array
 * whose entries each carry a `url` (the `assetType` and language fields are tolerated).
 * @category Typeguards
 * @param data - The response to validate
 * @returns Type predicate indicating whether `data` is a VWRAssetReferencesResponse
 * @example
 * ```typescript
 * isVWRAssetReferencesResponse({ assetReferences: [{ url: "https://x/coa.pdf" }] }); // true
 * isVWRAssetReferencesResponse({ assetReferences: [{}] }); // false (missing url)
 * ```
 * @source
 */
export function isVWRAssetReferencesResponse(data: unknown): data is VWRAssetReferencesResponse {
  return v.safeParse(vwrAssetReferencesResponseSchema, data).success;
}

const vwrSubstanceAttributeSchema = v.looseObject({
  code: v.string(),
  name: v.string(),
  value: v.string(),
});
const vwrSubstanceResponseSchema = v.object({
  substanceAttributes: v.array(vwrSubstanceAttributeSchema),
});

/**
 * Type guard validating a VWR chemical substance response. Requires a `substanceAttributes`
 * array whose entries each carry a `code`, `name`, and `value`.
 * @category Typeguards
 * @param data - The response to validate
 * @returns Type predicate indicating whether `data` is a VWRSubstanceResponse
 * @example
 * ```typescript
 * isVWRSubstanceResponse({ substanceAttributes: [{ code: "c_cas", name: "CAS", value: "7664-93-9" }] }); // true
 * isVWRSubstanceResponse({ substanceAttributes: [{ code: "c_cas" }] }); // false
 * ```
 * @source
 */
export function isVWRSubstanceResponse(data: unknown): data is VWRSubstanceResponse {
  return v.safeParse(vwrSubstanceResponseSchema, data).success;
}

const vwrSpecificationResponseSchema = v.array(
  v.looseObject({
    name: v.string(),
    result: v.string(),
  }),
);

/**
 * Type guard validating a VWR chemical specification response (a flat array of `{name, result}`).
 * @category Typeguards
 * @param data - The response to validate
 * @returns Type predicate indicating whether `data` is a VWRSpecificationResponse
 * @example
 * ```typescript
 * isVWRSpecificationResponse([{ name: "Purity", result: "> 98 %" }]); // true
 * isVWRSpecificationResponse({ name: "Purity" }); // false (not an array)
 * ```
 * @source
 */
export function isVWRSpecificationResponse(data: unknown): data is VWRSpecificationResponse {
  return v.safeParse(vwrSpecificationResponseSchema, data).success;
}

const vwrStockResponseSchema = v.object({
  articleAvailabilityDetails: v.object({
    articleAvailabilityDetail: v.array(
      v.looseObject({
        catalogNumber: v.string(),
        availability: v.looseObject({}),
      }),
    ),
  }),
});

/**
 * Type guard validating a VWR anonymous stock-availability response. Requires the nested
 * `articleAvailabilityDetails.articleAvailabilityDetail` array of per-catalog-number availability.
 * @category Typeguards
 * @param data - The response to validate
 * @returns Type predicate indicating whether `data` is a VWRStockResponse
 * @example
 * ```typescript
 * isVWRStockResponse({
 *   articleAvailabilityDetails: {
 *     articleAvailabilityDetail: [{ catalogNumber: "80722-392", availability: { stockStatus: "inStock" } }],
 *   },
 * }); // true
 * ```
 * @source
 */
export function isVWRStockResponse(data: unknown): data is VWRStockResponse {
  return v.safeParse(vwrStockResponseSchema, data).success;
}

/**
 * SupplierVWR - supplier implementation for VWR (Avantor Sciences).
 *
 * @remarks
 * VWR exposes an OCC (SAP Commerce) JSON API behind an OAuth `client_credentials` flow. A search
 * is a two-phase operation: {@link queryProducts} authenticates, runs the product search, and
 * fuzzy-ranks the raw results down to the top-N matches; {@link getProductData} then enriches only
 * those survivors with the ordertable (variants/pricing/SDS), asset references (SDS + COA),
 * chemical substance (CAS/formula/molecular weight), and a single batched stock-availability call.
 * The product image comes from the search response, so no images call is made.
 *
 * @category Suppliers
 * @source
 */
export class SupplierVWR extends SupplierBase<VWRSearchProduct, Product> implements ISupplier {
  // Name of supplier (for display purposes)
  public static readonly supplierName: string = 'VWR';

  // Base URL for HTTP(s) requests (storefront; used for product links + referrer).
  // Must be www.vwr.com — it's the storefront referrer and the host granted in the manifest.
  public static readonly baseURL: string = 'https://www.vwr.com';

  // Bare host for the OCC API (base builds `https://${apiURL}/*` for requiredHosts)
  public static readonly apiURL: string = 'occapi.avantorsciences.com';

  // Shipping scope
  public static readonly shipping: ShippingRange = 'worldwide';

  // The country code of the supplier.
  public static readonly country: CountryCode = 'US';

  // The payment methods accepted by the supplier.
  public static readonly paymentMethods: PaymentMethod[] = ['mastercard', 'visa'];

  // Specific products can be refetched by id, so they can be watched for price drops.
  public static readonly supportsPriceAlerts: boolean = true;

  // OAuth client id for the anonymous client_credentials grant.
  private readonly clientId: string = 'VVjdGUHAb3ETZLEVTWtFy3BmhFhXSdBB';

  // Cached bearer token and its absolute expiry (epoch ms).
  private accessToken?: string;
  private accessTokenExpiresAt?: number;

  protected static readonly supportsCAS: boolean = true;
  protected static readonly supportsFormula: boolean = true;

  // Refresh the token this many ms before it actually expires.
  private readonly tokenSafetyMarginMs: number = 30_000;

  // Stop paginating after this many consecutive batches yield nothing post-filter.
  private readonly maxEmptySearchBatches: number = 2;

  // Raise the base per-search HTTP ceiling to accommodate paginated search + per-product detail calls.
  protected readonly httpRequestHardLimit: number = 100;

  // Query params shared by the product endpoints.
  private readonly commonParams = { lang: 'en_US', curr: 'USD', newStorefront: true } as const;

  // OCC API paths. All except the token endpoint carry the `/occ/v2/us.vwr.com` prefix;
  // `assetReferences` is base-product specific so it's built on demand.
  private readonly paths = {
    token: '/authorizationserver/oauth/token',
    search: '/occ/v2/us.vwr.com/products/search',
    ordertable: '/occ/v2/us.vwr.com/api/product/ordertable',
    substance: '/occ/v2/us.vwr.com/api/product/chemical/substance',
    specification: '/occ/v2/us.vwr.com/api/product/chemical/specification',
    stock: '/occ/v2/us.vwr.com/api/product/getAnonymousStockAvailability',
    canonicalUrl: '/occ/v2/us.vwr.com/canonicalurlandhref',
    assetReferences: (baseProduct: string): string =>
      `/occ/v2/us.vwr.com/products/${baseProduct}/assetreferences`,
  } as const;

  /**
   * Derives the unique product key from a VWR search product: its `code` (the
   * same value passed to `.setID`), stable across the query→detail transition.
   * @param data - The raw VWR search product
   * @returns The product's code
   * @example
   * ```typescript
   * this.getUniqueProductKey(item); // "MFCD00003462"
   * ```
   * @source
   */
  protected getUniqueProductKey(data: VWRSearchProduct): string {
    return String(data.code);
  }

  /**
   * Ensures a valid bearer token is present, fetching a fresh one when it is unset or within the
   * safety margin of expiry. On success the token is cached with its expiry and merged into
   * `this.headers` as an `Authorization` header used by every subsequent request.
   * @returns Promise that resolves once a usable token is in `this.headers`
   * @example
   * ```typescript
   * await this.ensureAccessToken(); // this.headers.Authorization === "bearer <token>"
   * ```
   * @source
   */
  private async ensureAccessToken(): Promise<void> {
    const now = Date.now();
    if (
      this.accessToken &&
      this.accessTokenExpiresAt &&
      now < this.accessTokenExpiresAt - this.tokenSafetyMarginMs
    ) {
      return;
    }

    const body = new URLSearchParams({
      client_id: this.clientId,
      client_secret: '',
      grant_type: 'client_credentials',
    }).toString();

    const response = await this.httpPost({
      path: this.paths.token,
      host: this.apiURL,
      body,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });

    const tokenData = response ? await response.json() : undefined;
    if (!isVWRTokenResponse(tokenData)) {
      this.logger.error('Invalid VWR token response', { tokenData });
      throw new SupplierAuthError('SupplierVWR| Failed to obtain access token');
    }

    this.accessToken = tokenData.access_token;
    this.accessTokenExpiresAt = Date.now() + tokenData.expires_in * 1000;
    this.headers = {
      ...this.headers,
      Authorization: `${tokenData.token_type} ${tokenData.access_token}`,
    };
  }

  /**
   * Lazy per-instance setup hook. Runs once before the first query and obtains the initial token.
   * @returns Promise that resolves once setup is complete
   * @source
   */
  protected async setup(): Promise<void> {
    await this.ensureAccessToken();
  }

  /**
   * Searches VWR for the given query and walks pages until it has `limit` matches. The API caps
   * `pageSize` at 10, so pages are fetched {@link maxConcurrentRequests} at a time in parallel;
   * each page is filtered (discontinued / restricted), fuzzy + AST filtered, and its survivors
   * accumulated. Once a batch completes, another batch is dispatched only if we still need more.
   * Pagination stops once `limit` is reached, the last page is consumed, or
   * {@link maxEmptySearchBatches} consecutive batches produce no survivors (so we don't crawl every
   * page of a broad query).
   * @param query - The search term
   * @param limit - Maximum number of ranked products to return (defaults to the instance limit)
   * @returns Promise resolving to ranked ProductBuilder instances, or void when nothing matched
   * @example
   * ```typescript
   * const builders = await this.queryProducts("sulfuric acid", 20);
   * ```
   * @source
   */
  protected async queryProducts(
    query: string,
    limit: number = this.limit,
  ): Promise<ProductBuilder<Product>[] | void> {
    const builders: ProductBuilder<Product>[] = [];
    const batchSize = Math.max(1, this.maxConcurrentRequests);
    // Unknown until the first response reports it; Infinity means "no cap yet".
    let totalPages = Number.POSITIVE_INFINITY;
    let nextPage = 0;
    let emptyStreak = 0;

    while (builders.length < limit) {
      const count = Math.min(batchSize, totalPages - nextPage);
      if (count <= 0) {
        break;
      }
      const pageIndexes = Array.from({ length: count }, (_, i) => nextPage + i);
      nextPage += count;

      const responses = await Promise.all(
        pageIndexes.map(async (page) => {
          try {
            return await this.searchPage(query, page);
          } catch (error) {
            if (page === 0 || error instanceof SearchAbortedError) {
              throw error;
            }
            this.logger.warn(`Failed to fetch page ${page}: ${getErrorMessage(error)}`, {
              error,
              page,
            });
            return undefined;
          }
        }),
      );

      let batchSurvivors = 0;
      for (const response of responses) {
        if (!response) {
          continue;
        }
        if (typeof response.pagination?.totalPages === 'number') {
          totalPages = response.pagination.totalPages;
        }
        // Drop discontinued and restricted (e.g. license-required) products.
        const products = response.products.filter(
          (product) => product.discontinued !== true && product.restricted !== true,
        );
        // fuzzyFilterAst applies both the fuzzy score and the liqe/AST boolean predicate.
        const survivors = this.fuzzyFilterAst<VWRSearchProduct>(products);
        if (survivors.length > 0) {
          builders.push(...this.initProductBuilders(survivors));
          batchSurvivors += survivors.length;
        }
      }

      if (batchSurvivors === 0) {
        emptyStreak += 1;
        if (emptyStreak >= this.maxEmptySearchBatches) {
          this.logger.debug('VWR search: stopping after consecutive empty batches', {
            query,
            nextPage,
            emptyStreak,
          });
          break;
        }
      } else {
        emptyStreak = 0;
      }
    }

    if (builders.length === 0) {
      this.logger.warn('VWR search returned no usable products', { query });
      return;
    }

    return builders.slice(0, limit);
  }

  /**
   * Builds VWR's `query` search-param value, routing the term to the field VWR's
   * search indexes it under: a CAS number to `cas_number`, a molecular formula to
   * `chemical_formula_adv`, and a plain name to `chemical_name`. Anything else
   * (e.g. a SMILES string) is passed through as the raw term. The identifier is
   * used verbatim here so VWR runs a native identifier search; the base still
   * fuzzy-matches the returned products against the factory-resolved chemical
   * name (VWR leaves `supportsCAS`/`supportsFormula` false), so CAS/formula hits
   * survive filtering.
   * @param query - The raw search term
   * @returns The `query` param value, e.g. `cas_number=7757-83-7`
   * @example
   * ```typescript
   * this.searchQueryParam('7757-83-7'); // "cas_number=7757-83-7"
   * this.searchQueryParam('Na2SO3'); // "chemical_formula_adv=Na2SO3"
   * this.searchQueryParam('acetone'); // "chemical_name=acetone"
   * ```
   * @source
   */
  private searchQueryParam(query: string): string {
    switch (detectTermType(query)) {
      case 'cas':
        return `cas_number=${query}`;
      case 'formula':
        return `chemical_formula_adv=${query}`;
      case 'string':
        return `chemical_name=${query}`;
      default:
        return query;
    }
  }

  /**
   * Fetches and validates a single page of VWR search results.
   * @param query - The search term
   * @param page - Zero-based page index (sent as `currentPage`)
   * @returns Promise resolving to the validated search response, or void on failure
   * @source
   */
  private async searchPage(query: string, page: number): Promise<VWRSearchResponse | void> {
    const response = await this.httpPostJson({
      path: this.paths.search,
      host: this.apiURL,
      body: '{}',
      headers: { 'content-type': 'application/json' },
      params: {
        fields: 'FULL',
        query: this.searchQueryParam(query),
        pageSize: 10,
        currentPage: page,
        lang: 'en_US',
        curr: 'USD',
        newStorefront: true,
      },
    });

    if (!isVWRSearchResponse(response)) {
      this.logger.error('Invalid VWR search response', { response, page });
      return;
    }
    return response;
  }

  /**
   * Builds initial ProductBuilder instances from raw VWR search products. Sets title, price, ids,
   * description and image from the search item, and a synthesized product URL that encodes the
   * `baseProduct` id (used later by {@link getProductData} to fetch detail data).
   * @param results - Raw VWR search products (already ranked/sliced)
   * @returns Array of initialized ProductBuilder instances
   * @example
   * ```typescript
   * const builders = this.initProductBuilders(rankedSearchProducts);
   * ```
   * @source
   */
  protected initProductBuilders(results: VWRSearchProduct[]): ProductBuilder<Product>[] {
    return results.map((item) => {
      const builder = new ProductBuilder<Product>(this.baseURL);
      const title = item.displayName ?? item.name ?? '';
      const price = item.uomSpecificPrices?.[0];

      builder
        .setBasicInfo(title, this.productUrl(item), this.supplierName)
        .setMatchPercentage(this.matchScoreOf(item))
        .setData(this.productDefaults)
        .setID(item.code)
        .setCacheKey(this.getUniqueProductKey(item))
        .setSku(item.vwrCatalogNumber ?? item.code)
        .setDescription(item.description);

      if (price) {
        builder.setPricing(price.value, price.currencyIso ?? 'USD', '$');
      }

      const image = item.images?.find((img) => img.imageType === 'PRIMARY') ?? item.images?.[0];
      if (image) {
        builder.setImage(image.url, title).setThumbnail(image.url);
      }

      return builder;
    });
  }

  /**
   * Selects the title used for fuzzy matching from a raw VWR search product.
   * @param data - Raw VWR search product
   * @returns The product's display title
   * @source
   */
  protected titleSelector(data: VWRSearchProduct): string {
    return data.displayName ?? data.name ?? '';
  }

  /**
   * Enriches a ranked product with detail data. Fetches the ordertable, asset references, chemical
   * substance, chemical specification and canonical URL in parallel, plus one batched
   * stock-availability call, and applies quantity/uom, pricing, CAS/formula/molecular weight,
   * purity, the canonical product link, SDS + COA links, availability and variants.
   * @param product - The ProductBuilder to enrich
   * @returns Promise resolving to the enriched builder, or void on failure
   * @example
   * ```typescript
   * const enriched = await this.getProductData(builder);
   * ```
   * @source
   */
  protected async getProductData(
    product: ProductBuilder<Product>,
  ): Promise<ProductBuilder<Product> | void> {
    return this.getProductDataWithCache(product, (builder) => this.fetchProductDetail(builder));
  }

  /**
   * Fetches every detail endpoint for a product and applies it. The body of {@link getProductData},
   * which adds the product-detail cache around it.
   * @param builder - The ProductBuilder to enrich
   * @returns Promise resolving to the enriched builder
   * @example
   * ```typescript
   * const enriched = await this.fetchProductDetail(builder);
   * ```
   * @source
   */
  private async fetchProductDetail(
    builder: ProductBuilder<Product>,
  ): Promise<ProductBuilder<Product>> {
    const baseProduct = this.baseProductFromUrl(builder.get('url'));
    if (!baseProduct) {
      this.logger.warn('VWR getProductData| could not derive baseProduct', {
        url: builder.get('url'),
      });
      return builder;
    }

    const commonParams = this.commonParams;

    const [ordertable, assets, substance, specification, canonicalUrl] = await Promise.all([
      this.httpGetJson({
        path: this.paths.ordertable,
        host: this.apiURL,
        params: { ...commonParams, productId: baseProduct, impressions: '', user: 'anonymous' },
      }),
      this.httpGetJsonOptional({
        path: this.paths.assetReferences(baseProduct),
        host: this.apiURL,
        params: { ...commonParams, fields: 'DEFAULT' },
      }),
      this.httpGetJsonOptional({
        path: this.paths.substance,
        host: this.apiURL,
        params: { ...commonParams, productId: baseProduct, user: 'anonymous' },
      }),
      this.httpGetJsonOptional({
        path: this.paths.specification,
        host: this.apiURL,
        params: { ...commonParams, productId: baseProduct, user: 'anonymous' },
      }),
      this.fetchCanonicalUrl(baseProduct),
    ]);

    if (canonicalUrl) {
      builder.setURL(canonicalUrl).setPermalink(canonicalUrl);
    }
    this.applySubstance(builder, substance);
    this.applySpecification(builder, specification);
    await this.applyOrdertable(builder, ordertable);
    this.applyAssetReferences(builder, ordertable, assets);

    return builder;
  }

  /**
   * Fetches optional enrichment JSON, resolving to `undefined` when the request fails. An aborted
   * search is rethrown.
   * @param options - The request options passed to `httpGetJson`
   * @returns The parsed JSON, or `undefined` when the request failed
   * @example
   * ```typescript
   * const substance = await this.httpGetJsonOptional({ path: this.paths.substance });
   * ```
   * @source
   */
  private async httpGetJsonOptional(
    options: Parameters<SupplierVWR['httpGetJson']>[0],
  ): Promise<unknown> {
    try {
      return await this.httpGetJson(options);
    } catch (error) {
      if (error instanceof SearchAbortedError) {
        throw error;
      }
      this.logger.warn(`Optional VWR request failed: ${getErrorMessage(error)}`, {
        error,
        path: options.path,
      });
      return undefined;
    }
  }

  /**
   * Refetches specific products, one request for the ordertable plus one for stock each. The
   * substance, specification, asset and canonical URL calls are skipped: they don't set price, size
   * or availability. The price is the list price.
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
    return this.refreshViaDetail(refs, (builder) => this.refetchProduct(builder));
  }

  /**
   * Fills a seeded builder from the ordertable (sizes, prices, availability).
   * @param builder - A builder seeded from the ref
   * @returns The builder, with a price
   * @throws ProductUnavailableError when VWR doesn't know the product
   * @throws SupplierResponseFormatError when the response is invalid or carries no price
   * @example
   * ```typescript
   * const refreshed = await this.refetchProduct(builder);
   * ```
   * @source
   */
  private async refetchProduct(builder: ProductBuilder<Product>): Promise<ProductBuilder<Product>> {
    const baseProduct = this.baseProductFromUrl(builder.get('url'));
    assertExpected(baseProduct, 'VWR product url has no base product');

    const ordertable = await this.fetchOrdertable(baseProduct);
    assertResponseFormat(
      isVWROrdertableResponse(ordertable) && ordertable.productRows.length > 0,
      `Invalid VWR ordertable for ${baseProduct}`,
    );
    await this.applyOrdertable(builder, ordertable);
    assertResponseFormat(
      typeof builder.get('price') === 'number',
      `VWR product ${baseProduct} has no price`,
    );
    return builder;
  }

  /**
   * Fetches the ordertable for a base product, with failures propagated. VWR answers an unknown
   * product with a 400 `UnknownIdentifierError`, which is reported as a 404.
   * @param baseProduct - The base product id
   * @returns The parsed response body
   * @throws ProductUnavailableError when VWR doesn't know the product
   * @example
   * ```typescript
   * const ordertable = await this.fetchOrdertable('4560994');
   * ```
   * @source
   */
  private async fetchOrdertable(baseProduct: string): Promise<unknown> {
    try {
      const response = await this.httpGet({
        path: this.paths.ordertable,
        host: this.apiURL,
        params: {
          ...this.commonParams,
          productId: baseProduct,
          impressions: '',
          user: 'anonymous',
        },
        headers: { accept: 'application/json' },
      });
      return await response?.json();
    } catch (error) {
      if (error instanceof SupplierHttpError && error.body?.includes('UnknownIdentifierError')) {
        throw new ProductUnavailableError('Unknown VWR product', { cause: error });
      }
      throw error;
    }
  }

  /**
   * Applies chemical substance attributes (CAS, formula, molecular weight) to the builder.
   * @param builder - The ProductBuilder to enrich
   * @param substance - The raw substance response (validated internally)
   * @returns void
   * @source
   */
  private applySubstance(builder: ProductBuilder<Product>, substance: unknown): void {
    if (!isVWRSubstanceResponse(substance)) {
      return;
    }
    const attr = (name: string): string | undefined =>
      substance.substanceAttributes.find((a) => a.code === name || a.name === name)?.value;

    // MW_value may carry a unit suffix (e.g. "79.06 g/mol"); take just the leading number.
    const moleweight = attr('MW_value')?.match(/\d+(?:\.\d+)?/)?.[0];
    builder.setCAS(attr('c_cas')).setFormula(attr('c_formula')).setMoleweight(moleweight);
  }

  /**
   * Applies the product purity from the chemical specification response. Uses the `Purity` row's
   * result (e.g. `"> 98 %"`); `setPurity` extracts the percentage token.
   * @param builder - The ProductBuilder to enrich
   * @param specification - The raw specification response (validated internally)
   * @returns void
   * @source
   */
  private applySpecification(builder: ProductBuilder<Product>, specification: unknown): void {
    if (!isVWRSpecificationResponse(specification)) {
      return;
    }
    const purity = specification.find((entry) => entry.name.toLowerCase() === 'purity')?.result;
    builder.setPurity(purity);
  }

  /**
   * Fetches the canonical (SEO-friendly) product URL, a plain-text absolute href returned by the
   * `canonicalurlandhref` endpoint. Returns undefined when the request fails or the body isn't a URL.
   * @param baseProduct - The base product id
   * @returns Promise resolving to the absolute product URL, or undefined
   * @source
   */
  private async fetchCanonicalUrl(baseProduct: string): Promise<string | undefined> {
    try {
      const response = await this.httpGet({
        path: this.paths.canonicalUrl,
        host: this.apiURL,
        params: {
          pageType: 'product',
          id: baseProduct,
          lang: 'en_US',
          curr: 'USD',
          newStorefront: true,
        },
      });
      if (!response) {
        return undefined;
      }
      const url = (await response.text()).trim();
      return url.startsWith('http') ? url : undefined;
    } catch (error: unknown) {
      this.logger.warn(`VWR canonical URL fetch failed: ${getErrorMessage(error)}`, {
        baseProduct,
        error,
      });
      return undefined;
    }
  }

  /**
   * Applies ordertable detail (quantity/uom, refined price, availability, variants) to the builder.
   * Picks the row matching the builder's id, falling back to the first row, and fires one batched
   * stock-availability call for all variant catalog numbers.
   * @param builder - The ProductBuilder to enrich
   * @param ordertable - The raw ordertable response (validated internally)
   * @returns Promise that resolves once enrichment is applied
   * @source
   */
  private async applyOrdertable(
    builder: ProductBuilder<Product>,
    ordertable: unknown,
  ): Promise<void> {
    if (!isVWROrdertableResponse(ordertable)) {
      return;
    }
    const rows = ordertable.productRows;
    if (rows.length === 0) {
      return;
    }

    const code = String(builder.get('id') ?? '');
    const matched = rows.find((row) => row.code === code) ?? rows[0];

    const quantity = parseQuantity(this.rowSize(matched) ?? '');
    if (quantity) {
      builder.setQuantity(quantity);
    }

    const price = matched.prices?.[0];
    if (price) {
      builder.setPricing(price.listPrice, price.currencyCode ?? 'USD', '$');
    }

    const stockMap = await this.fetchStock(
      rows.map((row) => row.catalogNumber).filter((num): num is string => Boolean(num)),
    );

    const matchedStock = stockMap.get(matched.catalogNumber);
    if (matchedStock) {
      builder.setAvailability(matchedStock.stockStatus === 'inStock');
      builder.setStatusTxt(matchedStock.availabilityMessage);
    }

    builder.addVariants(
      rows.map((row) => {
        const variantQuantity = parseQuantity(this.rowSize(row) ?? '');
        const stock = stockMap.get(row.catalogNumber);
        const variant: Partial<Variant> = {
          id: row.code,
          sku: row.catalogNumber,
          title: row.name,
          price: row.prices?.[0]?.listPrice,
          ...(variantQuantity ?? {}),
        };
        if (stock) {
          variant.availability =
            stock.stockStatus === 'inStock' ? AVAILABILITY.IN_STOCK : AVAILABILITY.OUT_OF_STOCK;
        }
        return variant;
      }),
    );
  }

  /**
   * Applies SDS and COA document links. SDS prefers an `en_US` MSDS asset and falls back to the
   * matched ordertable row's `downloadSDSLink`; COA uses the first `en_US` certificate-of-analysis.
   * @param builder - The ProductBuilder to enrich
   * @param ordertable - The raw ordertable response (for the SDS fallback link)
   * @param assets - The raw asset-references response (validated internally)
   * @returns void
   * @source
   */
  private applyAssetReferences(
    builder: ProductBuilder<Product>,
    ordertable: unknown,
    assets: unknown,
  ): void {
    const sdsFromAssets = isVWRAssetReferencesResponse(assets)
      ? this.pickAsset(assets.assetReferences, 'MSDS')
      : undefined;
    const coa = isVWRAssetReferencesResponse(assets)
      ? this.pickAsset(assets.assetReferences, 'CERTIFICATE_OF_ANALYSIS')
      : undefined;

    const sdsFallback = isVWROrdertableResponse(ordertable)
      ? (ordertable.productRows.find((row) => row.downloadSDSLink)?.downloadSDSLink ??
        ordertable.downloadSDSLink)
      : undefined;

    builder.setSDSUrl(sdsFromAssets ?? sdsFallback).setCoaUrl(coa);
  }

  /**
   * Picks the URL of the first asset of the given type, preferring an `en_US` localization.
   * @param assetReferences - The asset references to search
   * @param assetType - The asset type to match (e.g. `"MSDS"`, `"CERTIFICATE_OF_ANALYSIS"`)
   * @returns The chosen asset URL, or undefined if none match
   * @source
   */
  private pickAsset(
    assetReferences: VWRAssetReference[],
    assetType: NonNullable<VWRAssetReference['assetType']>,
  ): string | undefined {
    const ofType = assetReferences.filter((asset) => asset.assetType === assetType);
    const preferred = ofType.find((asset) => asset.languageLists?.includes('en_US'));
    return (preferred ?? ofType[0])?.url;
  }

  /**
   * Fetches per-catalog-number stock availability in a single batched request.
   * @param catalogNumbers - The variant catalog numbers to look up
   * @returns Map of catalog number to its availability status/message (empty on failure)
   * @source
   */
  private async fetchStock(
    catalogNumbers: string[],
  ): Promise<Map<string, { stockStatus?: string; availabilityMessage?: string }>> {
    const stockMap = new Map<string, { stockStatus?: string; availabilityMessage?: string }>();
    if (catalogNumbers.length === 0) {
      return stockMap;
    }

    const response = await this.httpPostJson({
      path: this.paths.stock,
      host: this.apiURL,
      body: catalogNumbers.map((catalogNumber) => ({ catalogNumber })),
      headers: { 'content-type': 'application/json' },
      params: {
        fields: 'FULL',
        lang: 'en_US',
        curr: 'USD',
        newStorefront: true,
      },
    });

    if (!isVWRStockResponse(response)) {
      this.logger.warn('Invalid VWR stock response', { response });
      return stockMap;
    }

    for (const detail of response.articleAvailabilityDetails.articleAvailabilityDetail) {
      stockMap.set(detail.catalogNumber, {
        stockStatus: detail.availability.stockStatus,
        availabilityMessage: detail.availability.availabilityMessage,
      });
    }
    return stockMap;
  }

  /**
   * Reads the `o_size` cell (e.g. `"2.5 L"`) from an ordertable row's column map.
   * @param row - The ordertable product row
   * @returns The size string, or undefined if not present
   * @source
   */
  private rowSize(row: VWRProductRow): string | undefined {
    return row.colCellMap?.entry?.find((cell) => cell.key === 'o_size')?.value ?? undefined;
  }

  /**
   * Builds a synthesized, absolute product URL that encodes the `baseProduct` id so it can be
   * recovered during detail enrichment and doubles as the product-detail cache key.
   * @param item - The raw VWR search product
   * @returns A relative product path (resolved to absolute by the builder)
   * @source
   */
  private productUrl(item: VWRSearchProduct): string {
    return `/store/product/${item.baseProduct}/${encodeURIComponent(item.code)}`;
  }

  /**
   * Extracts the `baseProduct` id from a product URL: the synthesized `/store/product/{base}/{code}`
   * or the canonical `/us/en/product/{base}/{slug}`.
   * @param url - The product URL (absolute or relative)
   * @returns The baseProduct id, or undefined if the URL doesn't match the expected shape
   * @source
   */
  private baseProductFromUrl(url: unknown): string | undefined {
    if (typeof url !== 'string') {
      return undefined;
    }
    return url.match(/\/product\/([^/]+)\//)?.[1];
  }
}
