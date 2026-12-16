import { search, supplierErrors as errorConfig } from '@/../config.json';
import {
  PRODUCT_REFRESH_STATUS,
  SEARCH_ABORT_REASON,
  UOM,
  SUPPLIER_ERROR_CODE,
  type SupplierErrorCode,
  type SupplierSearchTally,
} from '@/constants/common';
import { FUZZ_SCORERS, isFuzzScorerName, type FuzzScorerFn } from '@/constants/fuzzScorers';
import { HttpStatus } from '@/constants/httpStatus';
import { supplierClassNameFor } from '@/constants/supplierMeta';
import { backgroundFetch, type BackgroundFetchInit } from '@/helpers/backgroundFetch';
import { omit } from '@/helpers/collectionUtils';
import { setCookie } from '@/helpers/cookies';
import { getErrorMessage } from '@/helpers/exceptions';
import {
  countExcludedProductsForSupplier,
  loadExcludedProductKeys,
} from '@/helpers/excludedProducts';
import {
  fetchDecorator,
  httpErrorFromResponse,
  type FetchDecoratorResponse,
} from '@/helpers/fetch';
import type { ProductLookup, ProductRef, ProductRefreshResult } from '@/helpers/productRef';
import { stripQuantityFromString } from '@/helpers/quantity';
import {
  ProductUnavailableError,
  SearchAbortedError,
  SupplierEmptyResponseError,
  SupplierHttpError,
  SupplierParseError,
  SupplierRateLimitError,
  SupplierRequestLimitError,
  SupplierResponseError,
  SupplierUnexpectedError,
  type SupplierError,
  type SupplierErrorContext,
} from '@/helpers/supplierErrors';
import { logSupplierError, toSupplierError } from '@/helpers/toSupplierError';
import { pickBroadestName } from '@/helpers/science';
import { shipsToCountry } from '@/helpers/shipping';
import type { ResolvedStructure } from '@/helpers/smiles';
import { sleep } from '@/helpers/utils';
import { getSupplierColor } from '@/theme/colors';
import { deleteSupplierQueryCacheEntry } from '@/utils/idbCache';
import { IS_DEV_BUILD } from '@/utils/isDevBuild';
import { Logger } from '@/utils/Logger';
import { ProductBuilder } from '@/utils/ProductBuilder';
import { detectTermType } from '@/utils/search-query/detectTermType';
import { scoreAstMatch } from '@/utils/search-query/evaluateAst';
import { extractOrGroups } from '@/utils/search-query/extractPositiveTerms';
import { parseSearchQuery } from '@/utils/search-query/parseSearchQuery';
import type { ParsedSearchQuery } from '@/utils/search-query/types';
import { SupplierCache } from '@/utils/SupplierCache';
import { emitSupplierEvent, SUPPLIER_EVENT } from '@/events/supplierEvents';
import {
  isHtmlResponse,
  isHttpResponse,
  isJsonResponse,
  isMinimalProduct,
  isPopulatedObject,
} from '@/utils/typeGuards/common';
import { isCachedProductData } from '@/utils/typeGuards/productbuilder';
import PQueue from 'p-queue';
import chunk from 'lodash/chunk';
import {
  distance,
  extract,
  partial_ratio,
  partial_token_set_ratio,
  partial_token_similarity_sort_ratio,
  partial_token_sort_ratio,
  ratio,
  token_set_ratio,
  token_similarity_sort_ratio,
  token_sort_ratio,
  WRatio,
} from 'fuzzball';
import { type JsonValue } from 'type-fest';

// CacheMetadata, CachedData<T>, and ProductDefaults are declared globally in
// types/supplierCache.d.ts — see that file for their definitions.

/**
 * The static shipping metadata every supplier class exposes as `static` fields,
 * readable without instantiating (e.g. `SupplierCarolina.shipping`). Consumed by
 * {@link SupplierBase.shipsToCountryStatic} and `SupplierFactory`.
 * @category Suppliers
 * @group Suppliers
 * @source
 */
export interface SupplierStaticMeta {
  /** The supplier's coarse shipping scope. */
  readonly shipping: ShippingRange;
  /** The supplier's home country (ISO 3166-1 alpha-2). */
  readonly country: CountryCode;
  /** Optional explicit destination allowlist; overrides {@link shipping} when set. */
  readonly shipsTo?: CountryCode[];
}

/**
 * The base class for all suppliers.
 * @abstract
 * @category Suppliers
 * @typeParam S - the partial product
 * @typeParam T - The product type
 * @example
 * ```typescript
 * const supplier = new SupplierBase<Product>();
 * ```
 * @source
 */
export abstract class SupplierBase<S, T extends Product> implements ISupplier {
  /** The name of the supplier (used for display name, lists, etc). */
  public static readonly supplierName: string;

  /** Instance view of the static {@link supplierName} (keeps `this.supplierName` working). */
  public get supplierName(): string {
    return this.supplierClass.supplierName;
  }

  /** The base URL for the supplier. */
  public static readonly baseURL: string;

  /** Instance view of the static {@link baseURL} (keeps `this.baseURL` working). */
  public get baseURL(): string {
    return this.supplierClass.baseURL;
  }

  /**
   * Color used to visually tag this supplier's log output (and available for
   * charts/UI). Defaults to a stable palette color derived from the class name
   * via `getSupplierColor`, so no supplier has to set one. Override by
   * assigning a hex string in a subclass constructor (also call
   * `this.logger.setColor(this.color)` there to recolor the already-built logger).
   */
  public color: string = getSupplierColor(this.stableClassName);

  /** The minimum match percentage for a product to be considered a match. */
  protected readonly minMatchPercentage: number = 65;

  /**
   * Fuzz scorer used by `fuzzyFilter` to score each candidate's title against
   * the query. Any function from `fuzzball` with the
   * `(str1, str2, opts?) => number` shape works. Subclasses override this when
   * a supplier's title format needs a different scorer (e.g. a catalog that
   * pads titles with boilerplate might prefer `partial_ratio`). Defaults to
   * `WRatio`.
   *
   * Overridable at runtime from `userSettings.fuzzScorerOverride` — see
   * `setFuzzScorerOverride` and `fuzzyFilter` below. The user's Advanced
   * settings selection wins over this subclass default when set.
   */
  protected readonly fuzzScorer: FuzzScorerFn = WRatio;

  /**
   * Runtime override resolved from `userSettings.fuzzScorerOverride`. When
   * set, `fuzzyFilter` uses this instead of `this.fuzzScorer`. Undefined
   * (the default) means "use whatever the supplier class picked". Mutated
   * by `setFuzzScorerOverride` so it can't be `readonly`.
   */
  protected fuzzScorerOverride?: FuzzScorerFn;

  /**
   * Parsed advanced-search query, set per-instance by `SupplierFactory` from the
   * user's input. When absent (e.g. a directly-constructed test supplier),
   * {@link getAst} lazily parses `this.query` instead.
   */
  protected parsedQuery?: ParsedSearchQuery;

  /**
   * SMILES/structure query terms resolved to their chemical identifiers, keyed by
   * the raw search term. Resolved once per search by `SupplierFactory` (network-
   * bound, via NCI Cactus/PubChem) and shared with every supplier so none of them
   * re-resolve. Undefined when the query has no structure terms. Only suppliers
   * that filter by structure (currently Ambeed) read this; others ignore it.
   */
  protected resolvedStructures?: ReadonlyMap<string, ResolvedStructure>;

  /**
   * Whether specific products can be refetched through an API (see {@link refreshProducts}), so the
   * background price check can watch them. Set literally on each concrete class: the supplier
   * registry is generated from a class's own statics and doesn't see inherited ones.
   */
  public static readonly supportsPriceAlerts: boolean = false;

  /**
   * Whether this supplier can search its own site by a CAS number / molecular
   * formula / SMILES directly. Default false: the supplier matches product names,
   * not identifiers, so when the query is one of these identifier types (see
   * {@link detectTermType}) the base swaps it for the chemical name the factory
   * resolved (see {@link effectiveQuery}). Set the relevant flag true on a
   * supplier whose search natively accepts that identifier (e.g. Ambeed), so it
   * receives the raw identifier unchanged.
   */
  protected static readonly supportsCAS: boolean = false;
  /** See {@link supportsCAS}. */
  protected static readonly supportsFormula: boolean = false;
  /** See {@link supportsCAS}. */
  protected static readonly supportsSMILES: boolean = false;

  /**
   * This supplier's own class, typed for `static` metadata access. `this.constructor`
   * is otherwise typed `Function` (no custom statics), so the instance getters below
   * read the concrete class's static fields through this narrowed view.
   */
  private get supplierClass(): typeof SupplierBase {
    return this.constructor as typeof SupplierBase;
  }

  /**
   * This supplier's real class name, for logger prefixes, the default color, and cache
   * records. `constructor.name` is minified to a single letter in production builds, so the
   * name is resolved from the generated supplier registry; classes it doesn't list
   * (disabled suppliers, test doubles) fall back to `constructor.name`.
   */
  protected get stableClassName(): string {
    return supplierClassNameFor(this.supplierClass.supplierName) ?? this.constructor.name;
  }

  /** Instance view of the static {@link supportsCAS} flag (keeps `this.supportsCAS` working). */
  protected get supportsCAS(): boolean {
    return this.supplierClass.supportsCAS;
  }
  /** Instance view of the static {@link supportsFormula} flag. */
  protected get supportsFormula(): boolean {
    return this.supplierClass.supportsFormula;
  }
  /** Instance view of the static {@link supportsSMILES} flag. */
  protected get supportsSMILES(): boolean {
    return this.supplierClass.supportsSMILES;
  }

  /** Memoized {@link effectiveQueryCandidates}; cleared when {@link setResolvedStructures} runs. */
  private effectiveQueryCandidatesCache?: string[];

  /** Extra candidate names (e.g. localized names) appended by {@link setExtraQueryCandidates}. */
  private extraQueryCandidates: string[] = [];

  /**
   * Runtime flag resolved from `userSettings.fuzzyFilteringDisabled`. When true,
   * `fuzzyFilterAst` skips fuzzball scoring: plain queries return raw supplier
   * results and advanced queries are filtered only by the boolean predicate via
   * case-insensitive substring matching.
   */
  protected fuzzyFilteringDisabled: boolean = false;

  /**
   * Fuzzy strategy. When true (the default), {@link fuzzyFilter}/{@link fuzzyFilterAst}
   * rank candidates by fuzz score and keep them all (in score order) instead of dropping
   * anything below {@link minMatchPercentage}; the base search pipeline then caps the list
   * to {@link limit}, so the highest-scoring matches survive. This avoids dropping clear
   * matches whose ratio-style score falls under the cutoff purely because the title dwarfs
   * the query. Set to `false` on a supplier to restore the hard-cutoff behavior.
   */
  protected readonly fuzzyFilterRankOnly: boolean = false;

  /** Maximum number of backend search requests the keyword-only fallback issues. */
  protected readonly maxFallbackQueries: number = 4;

  /**
   * Whether `queryProducts` handles an advanced (boolean) query natively in a
   * single request — true for suppliers that translate the AST into a server-side
   * query (Wix, Shopify, Chemsavers/Typesense, LiMac/FreeFind). When false (the
   * default), {@link queryProductsWithCache} drives the keyword-only fallback:
   * one backend search per positive OR-group, unioned and deduped, with the full
   * boolean predicate enforced client-side by {@link fuzzyFilterAst}.
   */
  protected readonly supportsNativeAdvancedSearch: boolean = false;

  /**
   * Opt-out flag for the per-product detail cache. Left `false` (the default),
   * every supplier caches its per-product detail data — the safe default, since
   * forgetting to set this just yields harmless redundant caching, never a
   * silent cache regression.
   *
   * Set `true` only on a supplier that resolves every field in the initial
   * search (a passthrough `getProductData` with no per-product fetch): for those
   * the per-product cache saves nothing, so
   * {@link getProductData}/{@link getProductDataWithCache}/{@link partitionForBatch}
   * skip the product-detail cache read+write. The query cache still serves
   * repeat searches, and {@link getUniqueProductKey} is still used for
   * exclusions. Mark the concrete pure-search *supplier* (not a shared base
   * class), so a base's fetching subclass keeps caching by default.
   */
  protected readonly skipProductDetailCache: boolean = false;

  /**
   * The shipping scope of the supplier. Used to determine the shipping scope
   * of the supplier.
   */
  public static readonly shipping: ShippingRange;

  /** Instance view of the static {@link shipping} scope (keeps `this.shipping` working). */
  public get shipping(): ShippingRange {
    return this.supplierClass.shipping;
  }

  /**
   * The country code of the supplier. Used to determine the currency and other
   * country-specific information.
   */
  public static readonly country: CountryCode;

  /** Instance view of the static {@link country} (keeps `this.country` working). */
  public get country(): CountryCode {
    return this.supplierClass.country;
  }

  /**
   * The payment methods accepted by the supplier. Used to determine the
   * payment methods accepted by the supplier.
   */
  public static readonly paymentMethods: PaymentMethod[];

  /** Instance view of the static {@link paymentMethods} (keeps `this.paymentMethods` working). */
  public get paymentMethods(): PaymentMethod[] {
    return this.supplierClass.paymentMethods;
  }

  /**
   * The supplier's eBay storefront. Subclasses that list `"ebayonly"` in
   * {@link SupplierBase.paymentMethods} must override this; see
   * `src/suppliers/__tests__/storeOnlyPaymentMethods.test.ts`, which enforces the pairing that
   * TypeScript can't express.
   */
  public readonly ebayStoreURL?: string;

  /**
   * The supplier's Amazon storefront. Required alongside `"amazononly"`, exactly as
   * {@link ebayStoreURL} is for `"ebayonly"`.
   */
  public readonly amazonStoreURL?: string;

  /**
   * The countries to which the supplier ships.
   * @example
   * ```typescript
   * public readonly shipsTo: CountryCode[] = ["US", "CN", "NL"];
   * ```
   * @source
   */
  protected static readonly shipsTo?: CountryCode[];

  /** Instance view of the static {@link shipsTo} allowlist (keeps `this.shipsTo` working). */
  protected get shipsTo(): CountryCode[] | undefined {
    return this.supplierClass.shipsTo;
  }

  /**
   * Optional external API hostname used by some suppliers (e.g., Typesense,
   * Searchanise). When set, automatically included in `requiredHosts` for
   * permission checks.
   */
  protected static readonly apiURL?: string;

  /** Instance view of the static {@link apiURL} (keeps `this.apiURL` working). */
  protected get apiURL(): string | undefined {
    return this.supplierClass.apiURL;
  }

  /**
   * All host origin patterns required for this supplier to function.
   * Automatically includes `baseURL` and, if defined, `apiURL`. Used by the
   * factory to check chrome permissions before querying.
   */
  public static get requiredHosts(): string[] {
    const hosts = [`${this.baseURL}/*`];
    if (this.apiURL) {
      hosts.push(`https://${this.apiURL}/*`);
    }
    return hosts;
  }

  /** Instance view of the static {@link requiredHosts}. */
  public get requiredHosts(): string[] {
    return this.supplierClass.requiredHosts;
  }

  /**
   * Determines whether this supplier ships to the given country. Prefers the
   * explicit `shipsTo` allowlist when the supplier declares one; otherwise falls
   * back to the coarse `shipping` scope — `"worldwide"`/`"international"` ship
   * anywhere, while `"domestic"`/`"local"` ship only within the supplier's own
   * `country`.
   * @param location - The user's location as an ISO 3166-1 alpha-2 country code.
   * @returns True if the supplier ships to `location`, false otherwise.
   * @example
   * ```typescript
   * // Supplier with shipsTo = ["US", "CA"]:
   * supplier.shipsToCountry("US"); // true
   * supplier.shipsToCountry("DE"); // false
   * // Domestic US supplier (no shipsTo):
   * supplier.shipsToCountry("US"); // true
   * supplier.shipsToCountry("DE"); // false
   * // Worldwide supplier (no shipsTo):
   * supplier.shipsToCountry("DE"); // true
   * ```
   * @source
   */
  public shipsToCountry(location: CountryCode): boolean {
    // Pass an explicit meta object rather than `this.constructor` so the
    // (protected) `shipsTo` static doesn't clash with SupplierStaticMeta's public
    // shape; the getters read the concrete class's static values.
    return SupplierBase.shipsToCountryStatic(
      { shipping: this.shipping, country: this.country, shipsTo: this.shipsTo },
      location,
    );
  }

  /**
   * Whether a supplier with the given static shipping metadata ships to
   * `location`. Thin wrapper over `helpers/shipping.shipsToCountry`, which is where
   * the logic lives so the UI can test shipping compatibility without importing the
   * supplier layer at all.
   * @param meta - The supplier's static shipping/country/`shipsTo` metadata.
   * @param location - Destination country (ISO 3166-1 alpha-2).
   * @returns True when the supplier ships to `location`.
   * @source
   */
  public static shipsToCountryStatic(meta: SupplierStaticMeta, location: CountryCode): boolean {
    return shipsToCountry(meta, location);
  }

  /**
   * String to query for (product name, CAS, etc.). The search term that will
   * be used to find products. Set during construction and used throughout the
   * supplier's lifecycle.
   */
  protected query: string;

  /**
   * If the products first require a query of a search page that gets iterated
   * over, those results are stored here. Acts as a cache for the initial
   * search results before they are processed into full product objects.
   */
  protected queryResults: S[] = [];

  /**
   * The base search parameters that are always included in search requests.
   * These parameters are merged with any additional search parameters
   * when making requests to the supplier's API.
   *
   * @example
   * ```typescript
   * class MySupplier extends SupplierBase<Product> {
   *   constructor() {
   *     super();
   *     this.baseSearchParams = {
   *       format: "json",
   *       version: "2.0"
   *     };
   *   }
   * }
   * ```
   * @source
   */
  protected baseSearchParams: Record<string, string | number> = {};

  /**
   * This supplier's own AbortController, used to cancel its in-flight requests.
   * It is linked to the controller passed to the constructor: aborting that one
   * (the user stopping the search) aborts this one too, but aborting this one
   * (the supplier's time budget elapsing) leaves other suppliers running.
   *
   * @example
   * ```typescript
   * const controller = new AbortController();
   * const supplier = new MySupplier("acetone", 5, controller);
   *
   * // Later, to cancel all pending requests:
   * controller.abort();
   * ```
   * @source
   */
  protected controller: AbortController;

  // The caller's controller, which `controller` follows.
  private readonly parentController?: AbortController;

  /**
   * The maximum number of results to return for a search query.
   * This is not a limit on HTTP requests, but rather the number of
   * products that will be returned to the caller.
   *
   * @example
   * ```typescript
   * const supplier = new MySupplier("acetone", 5); // Limit to 5 results
   * await supplier.execute((product) => {
   *   // Called for at most 5 products
   * });
   * ```
   * @source
   */
  protected limit: number;

  /**
   * The products that are currently being built by the supplier.
   * This array holds ProductBuilder instances that are in the process
   * of being transformed into complete Product objects.
   *
   * @example
   * ```typescript
   * await supplier.queryProducts("acetone");
   * console.log(`Building ${supplier.products.length} products`);
   * for (const builder of supplier.products) {
   *   const product = await builder.build();
   *   console.log("Built product:", product.title);
   * }
   * ```
   * @source
   */
  protected products: ProductBuilder<T>[] = [];

  /**
   * Maximum number of HTTP requests allowed per search query.
   * This is a hard limit to prevent excessive requests to the supplier's API.
   * If this limit is reached, the supplier will stop making new requests.
   *
   * @defaultValue 50
   * @example
   * ```typescript
   * class MySupplier extends SupplierBase<Product> {
   *   constructor() {
   *     super();
   *     this.httpRequestHardLimit = 100; // Allow more requests
   *   }
   * }
   * ```
   * @source
   */
  protected httpRequestHardLimit: number = 50;

  /**
   * Counter for HTTP requests made during the current query execution.
   * This is used to track the number of requests and ensure we don't
   * exceed the httpRequestHardLimit.
   *
   * @defaultValue 0
   * @example
   * ```typescript
   * await supplier.queryProducts("acetone");
   * console.log(`Made ${supplier.requestCount} requests`);
   * if (supplier.requestCount >= supplier.httpRequestHardLimit) {
   *   console.log("Reached request limit");
   * }
   * ```
   * @source
   */
  protected requestCount: number = 0;

  /**
   * Number of requests to process in parallel when fetching product details.
   * This controls the batch size for concurrent requests to avoid overwhelming
   * the supplier's API and the user's bandwidth.
   *
   * @defaultValue 3
   * @example
   * ```typescript
   * class MySupplier extends SupplierBase<Product> {
   *   constructor() {
   *     super();
   *     // Process 5 requests at a time
   *     this.maxConcurrentRequests = 5;
   *   }
   * }
   * ```
   * @source
   */
  protected maxConcurrentRequests: number = 3;

  /**
   * Minimum number of milliseconds between two consecutive tasks
   * @source
   */
  protected minConcurrentCycle: number = 100;

  /**
   * How many products one {@link queryProductsById} call is given. The default suits suppliers that
   * need a request or more per product, keeping a batch under {@link httpRequestHardLimit};
   * suppliers that fetch many products in one request raise it.
   *
   * @defaultValue 8
   * @source
   */
  protected refreshBatchSize: number = 8;

  /**
   * Maximum wall-clock time (in seconds) a single supplier's `execute()` search may run.
   * Once exceeded, any in-flight and pending product-detail requests are aborted and the search
   * stops yielding new products — only those already collected are returned. Measured from the
   * start of `execute()`, so it also bounds a slow initial query. Defaults to
   * `search.supplierSearchTimeBudgetSec` from config.json; set to `0` to disable the limit.
   * Override per supplier for sources that are slow or rate-limit-prone.
   *
   * @defaultValue `search.supplierSearchTimeBudgetSec` (config.json)
   * @source
   */
  protected supplierSearchTimeBudgetSec: number = search.supplierSearchTimeBudgetSec;

  /**
   * HTTP headers used as a basis for all requests to the supplier.
   * These headers are merged with any request-specific headers when
   * making HTTP requests.
   *
   * @example
   * ```typescript
   * class MySupplier extends SupplierBase<Product> {
   *   constructor() {
   *     super();
   *     this.headers = {
   *       "Accept": "application/json",
   *       "User-Agent": "ChemPal/1.0"
   *     };
   *   }
   * }
   * ```
   * @source
   */
  protected headers: HeadersInit = {};

  /**
   * Cookies that must be written into the browser jar before any request runs
   * — e.g. a currency or session-preference cookie the backend reads. Seeded
   * once per instance by `ensureSetup` (before `setup`) via `chrome.cookies`,
   * since the `Cookie` request header is on the fetch-forbidden list and can't
   * be set through `this.headers`. Each entry's `url` defaults to `baseURL`.
   * Subclasses override this instead of hand-rolling a `setup` that calls
   * `chrome.cookies.set` directly.
   * @defaultValue []
   * @example
   * ```typescript
   * class MySupplier extends SupplierBase<Partial<Product>, Product> {
   *   protected readonly requiredCookies: SupplierCookieSeed[] = [
   *     { name: "currency", value: "2" },
   *   ];
   * }
   * ```
   * @source
   */
  protected readonly requiredCookies: SupplierCookieSeed[] = [];

  /**
   * Number of times `fetch` retries a request that comes back `403`. Some
   * suppliers sit behind a WAF that 403s the first hit while planting a
   * session cookie (a "cookie handshake"); because every request now sets
   * `credentials: "include"`, that cookie lands in the jar and the retry
   * carries it back, usually passing. We can't gate on the `Set-Cookie`
   * header (it's fetch-forbidden and invisible to JS), so this per-supplier
   * flag is the gate — `0` (the default) means never retry. Only enable it
   * for suppliers known to do this handshake.
   * @defaultValue 0
   * @source
   */
  protected readonly challengeRetryLimit: number = 0;

  /**
   * Delay in milliseconds between `403` challenge retries. Gives the WAF a
   * brief beat before re-requesting with the freshly-planted cookie.
   * @defaultValue 300
   * @source
   */
  protected readonly challengeRetryDelayMs: number = 300;

  /**
   * Logger for the supplier. Initialized in the constructor with the name of
   * the inheriting class.
   */
  protected logger: Logger;

  /**
   * Default values for products. These will get overridden if they're found in
   * the product data.
   */
  protected productDefaults: ProductDefaults = {
    uom: UOM.EA,
    quantity: 1,
    currencyCode: 'USD',
    currencySymbol: '$',
  };

  /**
   * Cache instance for this supplier.
   *
   * Initialized after construction by `initCache()` (called from
   * `SupplierFactory` once `supplierName` is set). The `!` assertion is safe
   * here because every code path that reads `this.cache`
   * (`queryProductsWithCache`, `getProductData`, `getProductDataWithCache`)
   * runs only after `execute()` is called on a factory-built instance, and the
   * factory always calls `initCache()` before handing the instance out.
   */
  protected cache!: SupplierCache;

  /**
   * HTTP status codes that, when hit while fetching a product's detail data, prevent that
   * product from being cached (see {@link shouldCacheProductData}). Mirrors
   * `userSettings.noCacheStatusCodes`; set by {@link initCache}. Defaults to `[429]`.
   */
  protected noCacheStatusCodes: number[] = [HttpStatus.TOO_MANY_REQUESTS];

  /**
   * How many requests this supplier answered `429 Too Many Requests` during this search. Only the
   * first is logged as a warning (see {@link noteRateLimited}); the total is reported once when
   * the supplier finishes, instead of one warning per request.
   */
  private rateLimitedRequests = 0;

  /**
   * What this supplier's requests and parsing did during this search, read by the factory
   * through {@link searchTally} to tell a broken supplier from one with no matches.
   */
  private readonly tally = { requestsSucceeded: 0, requestsFailed: 0, parseErrors: 0 };

  /**
   * Supplier errors thrown during this search, by code, reported through {@link searchTally}.
   * A stopped search is not an error of the supplier's, so it is left out.
   */
  private readonly exceptionTally: Partial<Record<SupplierErrorCode, number>> = {};

  /** Errors already in {@link exceptionTally}, so one caught at several levels counts once. */
  private readonly talliedErrors = new WeakSet<SupplierError>();

  /**
   * How many errors of each kind in `supplierErrors.haltAfter` (config.json) this search has
   * seen, by code; see {@link noteHaltStrike}.
   */
  private readonly haltStrikes: Partial<Record<SupplierErrorCode, number>> = {};

  /**
   * Set once this supplier is blocked, down or throttled badly enough that more requests are
   * pointless or harmful. Every later request in this search fails with it, without being sent.
   * Per supplier and per search: each search builds a fresh instance of each supplier.
   */
  private haltError?: SupplierError;

  /**
   * Set when a fallback term failed, so the results are missing that term's products. They are
   * still shown, but not cached, so the next search asks for the missing ones again.
   */
  private fallbackIncomplete = false;

  /**
   * The queues of {@link runLimited} calls still running, so halting or stopping this supplier
   * drops what they have waiting. Other suppliers' queues are unaffected.
   */
  private readonly activeQueues = new Set<PQueue>();

  /** Whether the per-product handler has already reported {@link haltError} once. */
  private haltReported = false;

  /**
   * The term most recently sent to the supplier's search, which differs from {@link query} when
   * an advanced query is split into terms. Attached to errors as `sentQuery`.
   */
  private activeQuery?: string;

  /**
   * Maps a product's fetch key (permalink, falling back to its processing URL) to the HTTP
   * status of its last failed detail fetch. Populated by subclasses via {@link recordFetchFailure}
   * and consulted by {@link shouldCacheProductData}. Per-search, since the factory builds a fresh
   * supplier instance for each search.
   */
  protected readonly failedFetchStatuses: Map<string, number> = new Map();

  /**
   * Product-data cache keys the user has explicitly excluded via the "Ignore
   * Product" context menu action. Loaded once per `execute()` from
   * IndexedDB so membership checks are synchronous on the hot path
   * (see `getProductData`). Newly-ignored products take effect on the next
   * search, which matches the stated feature requirement.
   */
  protected excludedProductKeys: Set<string> = new Set();

  /**
   * Memoizes `setup()` so it runs at most once per supplier instance, lazily,
   * only when the search is about to do real work. The gate lives at the
   * phase boundaries in `queryProductsWithCache` (before `queryProducts`)
   * and `getProductData` / `getProductDataWithCache` (before the fetcher),
   * so setup runs strictly before any code that reads its mutated state
   * (`this.headers`, `this.localStorage`, etc.) — including subclasses whose
   * request path reads `localStorage` synchronously. If every query and
   * product lookup is a cache hit, the promise stays null and setup is never
   * invoked.
   *
   * @defaultValue null
   * @example
   * ```typescript
   * // First cache miss sets the promise; subsequent awaits share it.
   * await this.ensureSetup();
   * console.log(this.setupPromise); // Promise<void> (resolved)
   * ```
   * @source
   */
  private setupPromise: Promise<void> | null = null;

  /**
   * Creates a new instance of the supplier base class.
   * Initializes the supplier with query parameters, request limits, and abort controller.
   * Sets up logging and default product values.
   *
   * @param query - The search term to query products for
   * @param limit - The maximum number of results to return (default: 5)
   * @param controller - AbortController instance for managing request cancellation
   *
   * @example
   * ```typescript
   * // Create a supplier with default limit
   * const supplier = new MySupplier("sodium chloride", undefined, new AbortController());
   *
   * // Create a supplier with custom limit
   * const supplier = new MySupplier("acetone", 10, new AbortController());
   *
   * // Create a supplier and handle cancellation
   * const controller = new AbortController();
   * const supplier = new MySupplier("ethanol", 5, controller);
   *
   * // Later, to cancel all pending requests:
   * controller.abort();
   * ```
   * @source
   */
  public constructor(
    query: string,
    limit: number = search.defaultResultsLimitPerSupplier,
    controller?: AbortController,
  ) {
    // Initialize required properties
    this.query = query;
    this.limit = limit;
    this.parentController = controller;
    this.controller = this.createLinkedController(controller);
    this.logger = new Logger(this.stableClassName, undefined, this.color);
    // Snapshot the active search's context (its trace id) so logs made after it ends keep it.
    this.logger.setContext({ ...Logger.getContext(), search_query: query });
  }

  /**
   * Builds this supplier's own controller, aborted whenever the search's controller is.
   * @param parent - The search-wide controller, if one was given.
   * @returns A new controller that follows `parent` but can also be aborted on its own.
   * @example
   * ```typescript
   * const search = new AbortController();
   * const own = this.createLinkedController(search);
   * search.abort("user_aborted"); // own.signal.aborted === true
   * own.abort();                  // never aborts `search`
   * ```
   * @source
   */
  private createLinkedController(parent?: AbortController): AbortController {
    const own = new AbortController();
    if (parent === undefined) return own;
    if (parent.signal.aborted) {
      own.abort(parent.signal.reason);
      return own;
    }
    parent.signal.addEventListener('abort', () => own.abort(parent.signal.reason), {
      once: true,
    });
    return own;
  }

  /**
   * Whether this supplier's search was cut short, by the user stopping the search or by
   * its own time budget elapsing.
   * @returns `true` once this supplier's controller has been aborted.
   * @example
   * ```typescript
   * supplier.stoppedEarly; // false while running normally
   * ```
   * @source
   */
  public get stoppedEarly(): boolean {
    return this.controller.signal.aborted;
  }

  /**
   * How this supplier's requests and parsing went during this search: requests that
   * succeeded, failed or were answered `429`, and parse errors. A search served from the
   * cache makes no requests, so every count is zero.
   * @returns A snapshot of the counts so far.
   * @example
   * ```typescript
   * supplier.searchTally;
   * // => { requestsSucceeded: 0, requestsFailed: 4, parseErrors: 0, rateLimitedRequests: 0,
   * //      exceptions: { network: 4 } }
   * ```
   * @source
   */
  public get searchTally(): SupplierSearchTally {
    const tally: SupplierSearchTally = {
      ...this.tally,
      rateLimitedRequests: this.rateLimitedRequests,
    };
    if (Object.keys(this.exceptionTally).length > 0) {
      tally.exceptions = { ...this.exceptionTally };
    }
    return tally;
  }

  /**
   * Initializes the cache for the supplier.
   * This is called after construction to ensure supplierName is set.
   *
   * @remarks
   * The cache is initialized with the supplier's name and is used to store
   * both query results and product data. This method should be called after
   * the supplier's name is set to ensure proper cache key generation.
   *
   * @example
   * ```typescript
   * class MySupplier extends SupplierBase<Product> {
   *   constructor() {
   *     super("acetone", 5);
   *     // supplierName is set here
   *     this.initCache(); // Initialize cache after supplierName is set
   *   }
   * }
   * ```
   * @source
   */
  public initCache(
    enabled: boolean = true,
    doNotCacheEmptyResults: boolean = false,
    cacheTtlMinutes: number = 0,
    noCacheStatusCodes: number[] = [HttpStatus.TOO_MANY_REQUESTS],
  ): void {
    this.cache = new SupplierCache(
      this.supplierName,
      this.stableClassName,
      enabled,
      doNotCacheEmptyResults,
      cacheTtlMinutes,
    );
    // Stored on the supplier (not the cache): the decision is made at cache-write time in
    // getProductData(WithCache), where the per-product fetch status is known.
    this.noCacheStatusCodes = noCacheStatusCodes ?? [HttpStatus.TOO_MANY_REQUESTS];
  }

  /**
   * Applies (or clears) a runtime override for the fuzz scorer. Driven by
   * `userSettings.fuzzScorerOverride` — when the user picks a scorer in the
   * Advanced drawer section, `SupplierFactory` calls this on each instance
   * so the choice takes effect uniformly across every supplier.
   *
   * Silently ignores unknown names so an outdated / corrupted setting can't
   * blow up the search flow — callers fall back to the subclass default.
   * @param name - Name of a scorer from `FUZZ_SCORERS`, or `undefined` to
   *   clear the override and use the subclass default.
   * @example
   * ```ts
   * const supplier = new MySupplier("acetone", 5, controller);
   * supplier.setFuzzScorerOverride("token_set_ratio");
   * // fuzzyFilter now uses token_set_ratio regardless of MySupplier's default
   * supplier.setFuzzScorerOverride(undefined);
   * // back to MySupplier's default
   * ```
   * @source
   */
  public setFuzzScorerOverride(name: string | undefined): void {
    this.logger.debug('Setting fuzz scorer override', { name });
    if (isFuzzScorerName(name)) {
      this.fuzzScorerOverride = FUZZ_SCORERS[name];
    } else {
      this.fuzzScorerOverride = undefined;
    }
  }

  /**
   * Applies a runtime override for {@link supplierSearchTimeBudgetSec}, driven by
   * `userSettings.supplierSearchTimeBudgetSec` (set in the Advanced settings section). Accepts the raw
   * setting value (which may arrive as a string from the number input). An absent, empty, or
   * invalid value is ignored so the supplier keeps its class default; a valid non-negative number
   * (including `0` to disable the limit) replaces it.
   * @param value - The override in seconds, or any value (invalid/empty input is ignored)
   * @example
   * ```typescript
   * supplier.setSupplierSearchTimeBudgetSec(60); // cap searches at 60s
   * supplier.setSupplierSearchTimeBudgetSec("");  // no-op, keep the per-supplier default
   * ```
   * @source
   */
  public setSupplierSearchTimeBudgetSec(value: unknown): void {
    if (value === undefined || value === null || value === '') {
      return;
    }
    const seconds = Number(value);
    if (!Number.isNaN(seconds) && seconds >= 0) {
      this.supplierSearchTimeBudgetSec = seconds;
    }
  }

  /**
   * Sets the parsed advanced-search query for this instance. Called by
   * `SupplierFactory` once per search so every supplier shares the same parse of
   * the user's input.
   * @param parsed - The parsed query, or undefined to clear it.
   * @example
   * ```typescript
   * supplier.setParsedQuery(parseSearchQuery("Sodium OR Potassium"));
   * ```
   * @source
   */
  public setParsedQuery(parsed: ParsedSearchQuery | undefined): void {
    this.parsedQuery = parsed;
  }

  /**
   * Applies a runtime override for {@link fuzzyFilteringDisabled}, driven by
   * `userSettings.fuzzyFilteringDisabled`. When true, fuzzball scoring is skipped
   * and only the boolean predicate (substring matching) is applied.
   * @param value - True to disable fuzzy filtering, false (default) to keep it.
   * @example
   * ```typescript
   * supplier.setFuzzyFilteringDisabled(true); // show raw/boolean-only results
   * ```
   * @source
   */
  public setFuzzyFilteringDisabled(value: boolean): void {
    this.fuzzyFilteringDisabled = value === true;
  }

  /**
   * Sets the map of resolved structure terms for this instance. Called by
   * `SupplierFactory` once per search so every supplier shares one resolution of
   * any SMILES/structure terms instead of each hitting the network.
   * @param resolved - Map of raw search term → resolved structure, or undefined when none.
   * @example
   * ```typescript
   * supplier.setResolvedStructures(new Map([["CCO", { name: "ethanol", cas: ["64-17-5"] }]]));
   * ```
   * @source
   */
  public setResolvedStructures(resolved: ReadonlyMap<string, ResolvedStructure> | undefined): void {
    this.resolvedStructures = resolved;
    this.effectiveQueryCandidatesCache = undefined;
  }

  /**
   * The single query term this supplier should search by. Normally the raw query,
   * but when the query is a CAS/formula/SMILES identifier the supplier can't search
   * for itself (per {@link supportsCAS}/{@link supportsFormula}/{@link supportsSMILES})
   * and the factory resolved it, it's the broadest resolved name — the one likely to
   * yield the most store results — so a name-only supplier can answer "Na6O18P6" by
   * searching "Sodium hexametaphosphate". Matching then scores results against every
   * candidate (see {@link effectiveQueryCandidates}/{@link fuzzyScore}). Falls back to
   * the raw query when the type is supported, the query is a plain name, or nothing
   * was resolved.
   * @returns The effective search query.
   * @example
   * ```typescript
   * // this.query === "10124-56-8", supportsCAS === false, resolved names available
   * this.effectiveQuery; // "Sodium hexametaphosphate"
   * ```
   * @source
   */
  protected get effectiveQuery(): string {
    // The single search term: for a resolved identifier query, the broadest of the
    // candidate names (most store results); precision is recovered by scoring results
    // against every candidate. A plain query has one candidate (itself).
    const candidates = this.effectiveQueryCandidates();
    return pickBroadestName(candidates) ?? candidates[0];
  }

  /**
   * The candidate queries this supplier matches against. Normally just
   * `[this.query]`, but when the query is a CAS/formula/SMILES identifier the
   * supplier can't search itself (per {@link supportsCAS}/{@link supportsFormula}/
   * {@link supportsSMILES}), it's the factory-resolved chemical-name candidates —
   * the compound Title plus cleaned synonyms — so a product can be matched by
   * whichever name scores best (see {@link fuzzyScore}). Falls back to
   * `[this.query]` when the type is supported, the query is a plain name, or
   * nothing was resolved. Memoized.
   * @returns The candidate queries, best first (never empty).
   * @example
   * ```typescript
   * // this.query === "10124-56-8", supportsCAS === false, resolution available
   * this.effectiveQueryCandidates(); // ["Hexasodium hexametaphosphate", "Sodium hexametaphosphate", …]
   * ```
   * @source
   */
  protected effectiveQueryCandidates(): string[] {
    if (this.effectiveQueryCandidatesCache === undefined) {
      this.effectiveQueryCandidatesCache = this.withExtraCandidates(
        this.resolveEffectiveQueryCandidates(),
      );
    }
    return this.effectiveQueryCandidatesCache;
  }

  /**
   * Registers extra candidate names for this supplier to match products against, on top of
   * the query and any resolved identifier names — e.g. the Dutch name of a chemical for a
   * Dutch-language store. Resets the memoized {@link effectiveQueryCandidates}.
   * @param names - Extra candidate names; blanks are ignored.
   * @example
   * ```typescript
   * this.setExtraQueryCandidates(["zoutzuur"]); // "hydrochloric acid" also matches "Zoutzuur"
   * ```
   * @source
   */
  protected setExtraQueryCandidates(names: readonly string[]): void {
    this.extraQueryCandidates = names.map((name) => name.trim()).filter((name) => name !== '');
    this.effectiveQueryCandidatesCache = undefined;
  }

  /**
   * Appends {@link extraQueryCandidates} to a candidate list, skipping case-insensitive duplicates.
   * @param candidates - The base candidates, best first.
   * @returns The base candidates followed by any new extra candidates.
   * @example
   * ```typescript
   * // extras = ["zoutzuur"]
   * this.withExtraCandidates(["hydrochloric acid"]); // ["hydrochloric acid", "zoutzuur"]
   * ```
   * @source
   */
  private withExtraCandidates(candidates: string[]): string[] {
    const seen = new Set(candidates.map((name) => name.toLowerCase()));
    const merged = [...candidates];
    for (const name of this.extraQueryCandidates) {
      if (!seen.has(name.toLowerCase())) {
        seen.add(name.toLowerCase());
        merged.push(name);
      }
    }
    return merged;
  }

  /**
   * Computes {@link effectiveQueryCandidates} (uncached).
   * @returns The resolved name candidates for an unsupported identifier query, else `[this.query]`.
   * @source
   */
  private resolveEffectiveQueryCandidates(): string[] {
    const raw = this.query.trim();
    if (raw === '') {
      return [this.query];
    }
    const termType = detectTermType(raw);
    const supported =
      termType === 'string' ||
      (termType === 'cas' && this.supportsCAS) ||
      (termType === 'formula' && this.supportsFormula) ||
      (termType === 'smiles' && this.supportsSMILES);
    if (supported) {
      return [this.query];
    }
    const resolved = this.resolvedStructures?.get(raw);
    const names = resolved?.names ?? (resolved?.name ? [resolved.name] : undefined);
    return names && names.length > 0 ? names : [this.query];
  }

  /**
   * Returns the parsed query for this instance. Uses the {@link effectiveQuery}, so
   * an identifier query the supplier can't search is parsed as its resolved name.
   * Otherwise lazily parses `this.query` when `SupplierFactory` did not set a
   * parsed query (e.g. in unit tests that construct a supplier directly).
   * @returns The parsed search query.
   * @example
   * ```typescript
   * const { isAdvanced, ast } = this.getAst();
   * ```
   * @source
   */
  protected getAst(): ParsedSearchQuery {
    const effective = this.effectiveQuery;
    if (effective !== this.query) {
      return parseSearchQuery(effective);
    }
    return this.parsedQuery ?? parseSearchQuery(this.query);
  }

  /**
   * Placeholder for any setup that needs to be done before the query is made.
   * Override this in subclasses if you need to perform setup (e.g., authentication, token fetching).
   *
   * @returns A promise that resolves when the setup is complete.
   *
   * @example
   * ```typescript
   * await supplier.setup();
   * ```
   * @source
   */
  protected async setup(): Promise<void> {}

  /**
   * Lazy, single-shot wrapper around `setup()`. Invoked at the phase
   * boundaries in `queryProductsWithCache` and `getProductData` /
   * `getProductDataWithCache`, so setup runs only when the search is about
   * to do real work — a fully cached search never triggers setup at all.
   * Concurrency-safe: parallel callers share the same promise and all await
   * its real resolution, so no worker can race past setup. Because the gate
   * lives above `fetch()`, `setup()` itself can freely call `this.httpGet`
   * / `this.httpPost` — there is no re-entry to defend against. If
   * `setup()` throws, the rejected promise is memoized — callers won't
   * silently retry a broken supplier.
   *
   * @returns A promise that resolves once `setup()` has completed.
   *
   * @example
   * ```typescript
   * // Called internally before any code path that reads setup-mutated state:
   * await this.ensureSetup();
   * const response = await this.queryProducts(query, limit);
   * ```
   * @source
   */
  private async ensureSetup(): Promise<void> {
    if (!this.setupPromise) {
      this.setupPromise = (async () => {
        await this.seedRequiredCookies();
        await this.setup();
      })();
    }
    return this.setupPromise;
  }

  /**
   * Writes every entry in `requiredCookies` into the browser jar before
   * `setup` runs. Each cookie's `url` defaults to `baseURL`. Failures are
   * swallowed and logged by `setCookie`, so a missing cookie permission never
   * aborts the query — affected prices/preferences just fall back to the
   * session default.
   * @returns A promise that resolves once all cookies have been seeded.
   * @source
   */
  private async seedRequiredCookies(): Promise<void> {
    for (const cookie of this.requiredCookies) {
      await setCookie({ url: this.baseURL, ...cookie });
    }
  }

  /**
   * Retrieves HTTP headers from a URL using a HEAD request.
   * Useful for checking content types, caching headers, and other metadata without downloading the full response.
   *
   * @param url - The URL to fetch headers from
   * @returns Promise resolving to the response headers
   *
   * @example
   * ```typescript
   * // Basic usage
   * const headers = await supplier.httpGetHeaders('https://example.com/product/123');
   * if (headers) {
   *   console.log('Content-Type:', headers['content-type']);
   * }
   * ```
   *
   * @example
   * ```typescript
   * // With error handling
   * try {
   *   const headers = await supplier.httpGetHeaders('https://example.com/product/123');
   *   if (headers) {
   *     console.log('Headers:', headers);
   *   }
   * } catch (error) {
   *   if (error instanceof SupplierHttpError) console.error('Failed to fetch headers:', error.status);
   * }
   * ```
   * @source
   */
  protected async httpGetHeaders(url: string | URL): Promise<Maybe<HeadersInit>> {
    const requestObj = new Request(this.href(url), {
      signal: this.controller.signal,
      headers: new Headers(this.headers),
      referrer: this.baseURL,
      referrerPolicy: 'strict-origin-when-cross-origin',
      body: null,
      method: 'HEAD',
      mode: 'cors',
      credentials: 'include',
    });

    try {
      const httpResponse = await this.fetch(requestObj);
      return Object.fromEntries(httpResponse.headers.entries()) satisfies HeadersInit;
    } catch (error: unknown) {
      throw this.noteRequestError(error, requestObj);
    }
  }

  /**
   * Sends a POST request to the given URL with the given body and headers.
   * Handles request setup, error handling, and response caching.
   *
   * @param options - The request configuration options
   * @returns Promise resolving to the Response object
   *
   * @example
   * ```typescript
   * // Basic POST request
   * const response = await supplier.httpPost({
   *   path: '/api/v1/products',
   *   body: { name: 'Test Chemical' }
   * });
   * ```
   *
   * @example
   * ```typescript
   * // POST with custom headers
   * const response = await supplier.httpPost({
   *   path: '/api/v1/products',
   *   body: { name: 'Test Chemical' },
   *   headers: {
   *     'Authorization': 'Bearer token123',
   *     'Content-Type': 'application/json'
   *   }
   * });
   * ```
   *
   * @example
   * ```typescript
   * // POST with custom host and params
   * const response = await supplier.httpPost({
   *   path: '/api/v1/products',
   *   host: 'api.example.com',
   *   body: { name: 'Test Chemical' },
   *   params: { version: '2' }
   * });
   * ```
   *
   * @example
   * ```typescript
   * // Error handling
   * try {
   *   const response = await supplier.httpPost({ path: '/api/v1/products', body: { name: 'Test' } });
   *   if (response && response.ok) {
   *     const data = await response.json();
   *     console.log('Created:', data);
   *   }
   * } catch (error) {
   *   if (error instanceof SupplierRateLimitError) await sleep(error.retryAfterMs ?? 1000);
   * }
   * ```
   * @source
   */
  protected async httpPost({
    path,
    host,
    body,
    params,
    headers,
  }: RequestOptions): Promise<Maybe<Response>> {
    this.logger.debug('httpPost| Sending POST request', {
      path,
      host,
      body,
      params,
      headers,
    });
    const method = 'POST';
    const mode = 'cors';
    const referrer = this.baseURL;
    const referrerPolicy = 'strict-origin-when-cross-origin';
    const signal = this.controller.signal;
    const headersObj = new Headers({
      ...this.headers,
      ...headers,
    });

    let bodyStr = null;
    if (body instanceof FormData) {
      headersObj.set('Content-Type', 'application/x-www-form-urlencoded; charset=UTF-8');
      bodyStr = body;
    } else if (typeof body === 'string') {
      bodyStr = body;
    } else if (typeof body === 'object' && body !== null) {
      bodyStr = JSON.stringify(body);
    }
    const url = this.href(path, params, host);

    const requestObj = new Request(url, {
      signal,
      headers: headersObj,
      referrer,
      referrerPolicy,
      body: bodyStr,
      method,
      mode,
      credentials: 'include',
    });

    // Fetch the goods
    const httpResponse = await this.fetch(requestObj);

    if (!isHttpResponse(httpResponse) || !httpResponse.ok) {
      throw new SupplierResponseError('Invalid POST response', this.errorContext(requestObj));
    }

    return httpResponse;
  }

  /**
   * Sends a POST request with the body encoded as `multipart/form-data`.
   * Converts the given object into a `FormData` instance (one field per
   * key/value pair) before delegating to `httpPost`.
   * @param options - The request configuration options. `body` must be a non-null object.
   * @returns Promise resolving to the Response object
   * @throws TypeError - If `body` is not an object
   * @throws SupplierError - If the request fails or the response is not a valid HTTP response
   * @example
   * ```typescript
   * const response = await this.httpPostFormData({
   *   path: "/api/v1/cart",
   *   body: { productId: "123", quantity: "2" },
   * });
   * ```
   * @source
   */
  protected async httpPostFormData({
    path,
    host,
    body,
    params,
    headers,
  }: RequestOptions): Promise<Maybe<Response>> {
    if (typeof body !== 'object' || body === null) {
      throw new SupplierUnexpectedError('httpPostFormData body must be an object', {
        ...this.errorContext(),
      });
    }

    headers = {
      ...headers,
      'Content-Type': 'application/x-www-form-urlencoded',
    };
    const formData = new FormData();
    for (const [key, value] of Object.entries(body)) {
      formData.append(key, value);
    }
    const httpResponse = await this.httpPost({ path, host, body: formData, params, headers });
    if (!isHttpResponse(httpResponse) || !httpResponse.ok) {
      throw new SupplierResponseError('Invalid POST response', {
        ...this.errorContext(),
        url: this.href(path, params, host),
        method: 'POST',
      });
    }
    this.logger.debug('httpPostFormData| Successfully sent POST request', { path });
    return httpResponse;
  }
  /**
   * Sends a POST request and returns the response as a JSON object.
   *
   * @param params - The parameters for the POST request.
   * @returns The response from the POST request as a JSON object.
   *
   * @example
   * ```typescript
   * // Basic usage
   * const data = await supplier.httpPostJson({
   *   path: '/api/v1/products',
   *   body: { name: 'John' }
   * });
   * ```
   *
   * @example
   * ```typescript
   * // With custom headers and error handling
   * try {
   *   const data = await supplier.httpPostJson({
   *     path: '/api/v1/products',
   *     body: { name: 'John' },
   *     headers: { 'Authorization': 'Bearer token123' }
   *   });
   *   if (data) {
   *     console.log('Created:', data);
   *   }
   * } catch (error) {
   *   if (error instanceof SupplierParseError) console.error('Not JSON:', error.toString());
   * }
   * ```
   * @source
   */
  protected async httpPostJson({
    path,
    host,
    body,
    params,
    headers,
  }: RequestOptions): Promise<Maybe<JsonValue>> {
    const httpResponse = await this.httpPost({ path, host, body, params, headers });
    if (!isJsonResponse(httpResponse) || !httpResponse.ok) {
      throw new SupplierParseError('POST response is not JSON', {
        ...this.errorContext(),
        ...this.describeResponse(httpResponse),
        url: this.href(path, params, host),
        method: 'POST',
      });
    }
    return await httpResponse.json();
  }

  /**
   * Sends a POST request and returns the response as a HTML string.
   *
   * @param options - The request configuration options
   * @returns Promise resolving to the HTML response as a string
   * @throws SupplierParseError - If the response is not HTML
   * @throws SupplierError - If the request fails
   *
   * @example
   * ```typescript
   * // Basic usage
   * const html = await supplier.httpPostHtml({
   *   path: '/api/v1/products',
   *   body: { name: 'John' }
   * });
   * ```
   * @source
   */
  protected async httpPostHtml({
    path,
    host,
    body,
    params,
    headers,
  }: RequestOptions): Promise<Maybe<string>> {
    const httpResponse = await this.httpPost({ path, host, body, params, headers });
    if (!isHtmlResponse(httpResponse)) {
      throw new SupplierParseError('POST response is not HTML', {
        ...this.errorContext(),
        ...this.describeResponse(httpResponse),
        url: this.href(path, params, host),
        method: 'POST',
      });
    }
    return await httpResponse.text();
  }

  /**
   * Sends a GET request to the given URL with the specified options.
   * Handles request setup, error handling, and response caching.
   *
   * @param options - The request configuration options
   * @returns Promise resolving to the Response object
   *
   * @example
   * ```typescript
   * // Basic GET request
   * const response = await supplier.httpGet({
   *   path: '/products/search',
   *   params: { query: 'sodium chloride' }
   * });
   * ```
   *
   * @example
   * ```typescript
   * // GET with custom headers
   * const response = await supplier.httpGet({
   *   path: '/products/search',
   *   headers: { 'Accept': 'application/json' }
   * });
   * ```
   *
   * @example
   * ```typescript
   * // GET with custom host
   * const response = await supplier.httpGet({
   *   path: '/products/search',
   *   host: 'api.example.com',
   *   params: { category: 'chemicals' }
   * });
   * ```
   *
   * @example
   * ```typescript
   * // Error handling
   * try {
   *   const response = await supplier.httpGet({ path: '/products/search' });
   *   if (response && response.ok) {
   *     const data = await response.json();
   *     console.log('Products:', data);
   *   }
   * } catch (error) {
   *   // error is always a SupplierError: branch on its class or `code`
   *   if (error instanceof SupplierChallengeError) console.warn('Blocked by a bot check');
   * }
   * ```
   * @source
   */
  protected async httpGet({
    path,
    params,
    headers,
    host,
  }: RequestOptions): Promise<Maybe<Response>> {
    // Don't start a request for a search that was already stopped.
    if (this.controller.signal.aborted) {
      throw this.abortedError(this.href(path, params, host), 'GET');
    }

    const headersRaw = { ...this.headers };

    Object.assign(headersRaw, {
      accept: [
        'text/html',
        'application/xhtml+xml',
        'application/xml;q=0.9',
        'image/avif',
        'image/webp',
        'image/apng',
        '*/*;q=0.8',
      ].join(','),
      ...(headers ?? {}),
    });

    const requestObj = new Request(this.href(path, params, host), {
      signal: this.controller.signal,
      headers: new Headers(headersRaw),
      referrer: this.baseURL,
      referrerPolicy: 'no-referrer',
      body: null,
      method: 'GET',
      mode: 'cors',
      credentials: 'include',
      redirect: 'follow',
    });

    try {
      this.logger.trace('Fetching URL', { url: requestObj.url });
      // Fetch the goods
      const httpResponse = await this.fetch(requestObj.url, requestObj);
      this.logger.trace('Received response', { url: requestObj.url, status: httpResponse.status });

      const responseHeaders = Object.fromEntries(
        httpResponse.headers.entries(),
      ) satisfies HeadersInit;
      this.logger.debug('Received response headers', { responseHeaders });
      this.logger.debug('Read redirect location from response headers', {
        location: responseHeaders.location,
      });

      return httpResponse;
    } catch (error: unknown) {
      throw this.noteRequestError(error, requestObj);
    }
  }

  /**
   * Evaluation logging: run every candidate scorer against the same
   * query/title pair so we can compare which fuzz filter ranks this
   * supplier's results best. Emitted as one console.table per call so the
   * rows are side-by-side readable in devtools. Remove once we've picked
   * a scorer.
   * @param query - The query to compare the data against
   * @param data - The data to compare the query against
   * @returns void
   * @source
   * ```typescript
   * // Example usage
   * this.showFuzzScorerComparisonTable("sodium chloride", products);
   * ```
   */
  private showFuzzScorerComparisonTable<X>(query: string, data: X[]): void {
    const scorerComparison = data.map((obj, idx) => {
      const title = String(this.titleSelector(obj) ?? '');
      return {
        idx,
        title,
        distance: distance(query, title),
        ratio: ratio(query, title),
        partial_ratio: partial_ratio(query, title),
        token_sort_ratio: token_sort_ratio(query, title),
        token_set_ratio: token_set_ratio(query, title),
        token_similarity_sort_ratio: token_similarity_sort_ratio(query, title),
        partial_token_sort_ratio: partial_token_sort_ratio(query, title),
        partial_token_set_ratio: partial_token_set_ratio(query, title),
        partial_token_similarity_sort_ratio: partial_token_similarity_sort_ratio(query, title),
        WRatio: WRatio(query, title),
      };
    });

    this.logger.table(scorerComparison);
  }

  /**
   * Scores a single string against the current search query (`this.query`)
   * using the active fuzz scorer — the user's `fuzzScorerOverride` when set,
   * otherwise the supplier's `fuzzScorer`. Returns a 0–100 similarity score
   * (higher is closer). Useful for suppliers that can only fuzz-match after a
   * secondary request reveals the real product name, e.g. when the search
   * index only exposes coarse category breadcrumbs.
   *
   * @param text - The text to score against `this.query`.
   * @returns A similarity score from 0 (no match) to 100 (identical).
   * @example
   * ```typescript
   * // this.query === "sodium borohydride"
   * this.fuzzyScore("Sodium borohydride, min 95%"); // ~90
   * this.fuzzyScore("Acetone"); // ~10
   * ```
   * @source
   */
  protected fuzzyScore(text: string): number {
    const activeScorer = this.fuzzScorerOverride ?? this.fuzzScorer;
    // Score against every effective-query candidate and keep the best — for an
    // identifier query these are the resolved name + synonyms, so a product
    // matches whichever name it names. A plain query has a single candidate.
    let best = 0;
    for (const candidate of this.effectiveQueryCandidates()) {
      const score = activeScorer(candidate, text);
      if (score > best) {
        best = score;
      }
    }
    return best;
  }

  /**
   * Filters an array of data using fuzzy string matching to find items that closely match a query string.
   * Uses the WRatio algorithm from fuzzball for string similarity comparison.
   *
   * @param query - The search string to match against
   * @param data - Array of data objects to search through
   * @param minMatchPercentage - Minimum match percentage (0-100) for a match to be included (default: 55)
   * @returns Array of matching data objects with added fuzzy match metadata
   *
   * @example
   * ```typescript
   * // Example with simple string array
   * const products = [
   *   { title: "Sodium Chloride", price: 29.99 },
   *   { title: "Sodium Hydroxide", price: 39.99 },
   *   { title: "Potassium Chloride", price: 19.99 }
   * ];
   *
   * const matches = this.fuzzyFilter("sodium chloride", products);
   * // Returns: [
   * //   {
   * //     title: "Sodium Chloride",
   * //     price: 29.99,
   * //     _fuzz: { score: 100, idx: 0 }
   * //   },
   * //   {
   * //     title: "Sodium Hydroxide",
   * //     price: 39.99,
   * //     _fuzz: { score: 85, idx: 1 }
   * //   }
   * // ]
   *
   * // Example with custom minMatchPercentage
   * const strictMatches = this.fuzzyFilter("sodium chloride", products, 90);
   * // Returns only exact matches with score >= 90
   *
   * // Example with different data structure
   * const chemicals = [
   *   { name: "NaCl", formula: "Sodium Chloride" },
   *   { name: "NaOH", formula: "Sodium Hydroxide" }
   * ];
   *
   * // Override titleSelector to use formula field
   * this.titleSelector = (data) => data.formula;
   * const formulaMatches = this.fuzzyFilter("sodium chloride", chemicals);
   * ```
   * @source
   */
  protected fuzzyFilter<X>(
    query: string,
    data: X[],
    minMatchPercentage: number = this.minMatchPercentage,
  ): X[] {
    // User's Advanced-settings override wins over the subclass default.
    const activeScorer = this.fuzzScorerOverride ?? this.fuzzScorer;

    // console.log(
    //   `[fuzzyFilter] ${this.supplierName} query="${query}" — scorer comparison (cutoff=${minMatchPercentage})`,
    // );

    if (IS_DEV_BUILD) {
      this.showFuzzScorerComparisonTable(query, data);
    }

    if (this.fuzzyFilterRankOnly) {
      // Rank every candidate by score (no cutoff) and return them in score order; the
      // caller slices the top N. Avoids dropping clear matches whose ratio-style score
      // falls under minMatchPercentage purely because the title dwarfs the query.
      return extract(query, data, {
        scorer: activeScorer,
        processor: this.titleSelector,
        sortBySimilarity: true,
      }).map(([obj, score, idx]) => this.attachFuzz(obj, score, idx));
    }

    const results = extract(query, data, {
      scorer: activeScorer,
      processor: this.titleSelector,
      cutoff: minMatchPercentage,
      sortBySimilarity: true,
    }).reduce<FuzzyMatchResult<X>[]>((acc, [obj, score, idx]) => {
      if (score < minMatchPercentage) {
        this.logger.debug('fuzzyFilter: score below minimum match percentage, excluding product', {
          product: obj,
          score,
          idx,
          minMatchPercentage: minMatchPercentage,
        });
        return acc;
      }

      acc[idx] = Object.assign(obj, { _fuzz: { score, idx }, matchPercentage: score });
      return acc;
    }, []);

    this.logger.debug('[fuzzyFilter] Filtered results by fuzzy match', {
      supplierName: this.supplierName,
      query,
      minMatchPercentage,
      activeScorer,
      results,
    });

    // Get rid of any empty items that didn't match closely enough
    return results.filter((item) => !!item);
  }

  /**
   * Annotates an item with its fuzz score, returning it as a {@link FuzzyMatchResult}.
   * Mutates `obj` in place (rather than spreading) so non-plain inputs — e.g. DOM
   * `Element`s fuzzed by HTML-scraping suppliers — keep their prototype and methods. The
   * `as` is needed because a direct `Object.assign` on an unconstrained `X` widens it away.
   * @param obj - The matched item to annotate.
   * @param score - The fuzz score (0–100).
   * @param idx - The item's index in the source list.
   * @returns `obj` extended with `_fuzz` and `matchPercentage`.
   * @example
   * ```typescript
   * this.attachFuzz({ name: "NaCl" }, 92, 0);
   * // => { name: "NaCl", _fuzz: { score: 92, idx: 0 }, matchPercentage: 92 }
   * ```
   * @source
   */
  protected attachFuzz<X>(obj: X, score: number, idx: number): FuzzyMatchResult<X> {
    const result = obj as FuzzyMatchResult<X>;
    result._fuzz = { score, idx };
    result.matchPercentage = score;
    return result;
  }

  /**
   * Reads the fuzzy/AST match score that {@link fuzzyFilterAst}/{@link attachFuzz} stamped onto a
   * scored search item, for handing to `builder.setMatchPercentage` in a supplier's
   * `initProductBuilders`. Returns undefined when the item was never scored (e.g. fuzzy filtering
   * disabled on a plain query) — `setMatchPercentage` ignores that, leaving the score unset.
   * @param item - A scored search item (the raw supplier item after `fuzzyFilterAst`).
   * @returns The stamped match percentage, or undefined when the item carries no score.
   * @example
   * ```typescript
   * builder.setMatchPercentage(this.matchScoreOf(item));
   * ```
   * @source
   */
  protected matchScoreOf(item: unknown): number | undefined {
    if (isPopulatedObject(item) && typeof item.matchPercentage === 'number') {
      return item.matchPercentage;
    }
    return undefined;
  }

  /**
   * Advanced-search-aware companion to {@link fuzzyFilter}. Filters `data` using
   * the parsed query ({@link getAst}) so boolean operators (AND/OR/NOT) and
   * nesting are honored, and respects the `fuzzyFilteringDisabled` toggle.
   *
   * Behavior matrix:
   * - fuzzing on + plain query → delegates to {@link fuzzyFilter} (identical legacy path).
   * - fuzzing off + plain query → returns `data` unchanged (raw supplier results).
   * - fuzzing on + advanced query → fuzzy-scores each title against the AST, drops
   *   non-matches, ranks by score.
   * - fuzzing off + advanced query → applies the boolean predicate with
   *   case-insensitive substring matching, original order preserved.
   *
   * @param data - Array of raw search-result objects to filter.
   * @param minMatchPercentage - Minimum leaf match score when fuzzing is on.
   * @returns The filtered (and, when fuzzing, ranked) subset, each item tagged
   *   with `_fuzz`/`matchPercentage` like {@link fuzzyFilter}.
   * @example
   * ```typescript
   * // this.query === "Sodium OR Potassium"
   * const matches = this.fuzzyFilterAst(products);
   * ```
   * @source
   */
  protected fuzzyFilterAst<X>(
    data: X[],
    minMatchPercentage: number = this.minMatchPercentage,
  ): X[] {
    const parsed = this.getAst();

    if (!parsed.isAdvanced) {
      // Plain query: no filtering when disabled; the multi-candidate path for a
      // resolved identifier query (several candidate names); else the legacy
      // single-query fuzzy path.
      if (this.fuzzyFilteringDisabled) {
        return data;
      }
      if (this.effectiveQueryCandidates().length > 1) {
        return this.fuzzyFilterCandidates(data, minMatchPercentage);
      }
      return this.fuzzyFilter(parsed.raw.trim(), data, minMatchPercentage);
    }

    const scorer = this.fuzzScorerOverride ?? this.fuzzScorer;
    // Rank-only floors the leaf score at 0 so predicate-matching items are never dropped
    // for a low fuzz score; the sort below still ranks them. Otherwise enforce the cutoff.
    const threshold = this.fuzzyFilteringDisabled
      ? 1
      : this.fuzzyFilterRankOnly
        ? 0
        : minMatchPercentage;
    const fuzzyWords = !this.fuzzyFilteringDisabled;

    const matched = data.reduce<FuzzyMatchResult<X>[]>((acc, obj, idx) => {
      const title = this.titleSelector(obj) ?? '';
      const score = scoreAstMatch(title, parsed.ast, { scorer, threshold, fuzzyWords });
      if (score === null) {
        return acc;
      }
      acc.push(this.attachFuzz(obj, score, idx));
      return acc;
    }, []);

    // Rank by relevance when fuzzing; preserve backend order when disabled.
    if (!this.fuzzyFilteringDisabled) {
      matched.sort((a, b) => (b.matchPercentage ?? 0) - (a.matchPercentage ?? 0));
    }
    return matched;
  }

  /**
   * Plain-query fuzzy filter for a resolved identifier query with several candidate
   * names: scores each item against its best candidate (via {@link fuzzyScore}, which
   * takes the max over {@link effectiveQueryCandidates}), keeps those at/above the
   * cutoff (or all when {@link fuzzyFilterRankOnly}), and ranks by score. Kept separate
   * from {@link fuzzyFilter}'s single-query `extract()` path so plain name queries are
   * untouched, and it avoids `extract`'s score-misassignment on large lists.
   * @param data - The candidate items to filter.
   * @param minMatchPercentage - The minimum match score to keep an item.
   * @returns The surviving items, tagged with `_fuzz`/`matchPercentage`, ranked best first.
   * @source
   */
  private fuzzyFilterCandidates<X>(data: X[], minMatchPercentage: number): X[] {
    const threshold = this.fuzzyFilterRankOnly ? 0 : minMatchPercentage;
    const matched: FuzzyMatchResult<X>[] = [];
    data.forEach((obj, idx) => {
      const score = this.fuzzyScore(String(this.titleSelector(obj) ?? ''));
      if (score >= threshold) {
        matched.push(this.attachFuzz(obj, score, idx));
      }
    });
    matched.sort((a, b) => (b.matchPercentage ?? 0) - (a.matchPercentage ?? 0));
    return matched;
  }

  /**
   * Advanced-search-aware, keep-or-drop companion to {@link fuzzyScore} for
   * suppliers that re-filter a single title after a detail fetch (e.g. LiMac).
   * Returns the score to keep the item, or `null` to drop it, honoring both the
   * parsed query and the `fuzzyFilteringDisabled` toggle:
   * - fuzzing off → plain query keeps everything (score 100); advanced query
   *   keeps items satisfying the boolean predicate by substring match.
   * - fuzzing on → plain query keeps items scoring at/above `minMatchPercentage`;
   *   advanced query keeps items satisfying the predicate with fuzzy leaf scores.
   *
   * @param text - The text (e.g. a detail-page product name) to score.
   * @returns A 0–100 score to keep the item, or `null` to drop it.
   * @example
   * ```typescript
   * // this.query === "acid AND NOT boric"
   * this.fuzzyScoreAst("Sulfuric acid"); // a number
   * this.fuzzyScoreAst("Boric acid");    // null
   * ```
   * @source
   */
  protected fuzzyScoreAst(text: string): number | null {
    const parsed = this.getAst();

    if (!parsed.isAdvanced) {
      if (this.fuzzyFilteringDisabled) {
        return 100;
      }
      const score = this.fuzzyScore(text);
      return score >= this.minMatchPercentage ? score : null;
    }

    const scorer = this.fuzzScorerOverride ?? this.fuzzScorer;
    const threshold = this.fuzzyFilteringDisabled ? 1 : this.minMatchPercentage;
    return scoreAstMatch(text, parsed.ast, {
      scorer,
      threshold,
      fuzzyWords: !this.fuzzyFilteringDisabled,
    });
  }

  /**
   * Derives the backend search terms for a keyword-only supplier from an
   * advanced query: one representative term per positive OR-group (the longest —
   * most selective — token of each AND-group), de-duplicated and capped at
   * {@link maxFallbackQueries}. Returns an empty array when there are no positive
   * terms (e.g. a purely negative query), in which case the caller falls back to
   * a single raw search.
   *
   * @returns The de-duplicated, capped list of backend search terms.
   * @example
   * ```typescript
   * // this.query === "(Sodium OR Potassium) AND Hydroxide"
   * this.deriveFallbackTerms(); // ["Hydroxide", "Hydroxide"] -> ["Hydroxide"] (deduped)
   * ```
   * @source
   */
  protected deriveFallbackTerms(): string[] {
    const groups = extractOrGroups(this.getAst().ast);

    // How many AND-groups each term appears in — a term shared across groups (a
    // common factor, e.g. "Hydroxide" in "(Sodium OR Potassium) AND Hydroxide")
    // covers more of the query in fewer requests, so prefer it; break ties by
    // length (more selective). Picking one representative term per group keeps
    // each request's result set a superset of that group's matches.
    const frequency = new Map<string, number>();
    for (const group of groups) {
      for (const term of new Set(group)) {
        frequency.set(term, (frequency.get(term) ?? 0) + 1);
      }
    }

    const terms = groups
      .map(
        (group) =>
          group.slice().sort((a, b) => {
            const byFrequency = (frequency.get(b) ?? 0) - (frequency.get(a) ?? 0);
            return byFrequency !== 0 ? byFrequency : b.length - a.length;
          })[0],
      )
      .filter((term): term is string => Boolean(term));

    return [...new Set(terms)].slice(0, this.maxFallbackQueries);
  }

  /**
   * Abstract method to select the title from the initial raw search data.
   * This method should be implemented by each supplier to handle their specific
   * data structure.
   *
   * The parameter is typed as `unknown` because callers (`fuzzyFilter`,
   * `groupVariants`, `showFuzzScorerComparisonTable`) accept arbitrary `X[]`
   * arrays — subclasses narrow with a type guard or cast (with a comment
   * explaining why the cast is safe) to their parsed search-result type.
   *
   * @param data - The raw data object to extract the title from
   * @returns The title string to use for fuzzy matching, or undefined
   * @abstract
   * @example
   * ```typescript
   * // Subclass narrows via cast (commented why safe):
   * protected titleSelector(data: unknown): Maybe<string> {
   *   // Safe: queryProducts only stores Cheerio<Element> into queryResults.
   *   return (data as Cheerio<Element>).text();
   * }
   * ```
   * @source
   */
  protected abstract titleSelector(data: unknown): Maybe<string>;

  /**
   * Abstract method to derive a stable, unique key for a product from its raw
   * search-result item. Every supplier must implement it — the returned string
   * (an id, uuid, sku, gid, or, for HTML-only sites, a scraped id or href) is
   * combined with the supplier name (via `getProductIdentityKey`) to key
   * both the product-detail cache and the "Ignore Product" exclusion store.
   *
   * The key must be derivable from the **query-phase** item so it stays stable
   * across the query→detail transition, and must be unique per product within
   * the supplier's catalog. Suppliers stamp it onto each builder at parse time
   * via `ProductBuilder.setCacheKey`; the base reads the stamped value
   * downstream.
   *
   * The parameter is declared `unknown` here for the same reason as
   * {@link titleSelector}; subclasses override it with their concrete
   * parsed search-result type (no cast needed), e.g. `MyItem` below.
   *
   * @param data - The raw search-result item to derive the key from
   * @returns A non-empty string uniquely identifying the product
   * @abstract
   * @example
   * ```typescript
   * // JSON API supplier:
   * protected getUniqueProductKey(data: MyItem): string {
   *   return String(data.id);
   * }
   * ```
   * @source
   */
  protected abstract getUniqueProductKey(data: unknown): string;

  /**
   * Makes an HTTP GET request and returns the response as a string.
   * Handles request configuration, error handling, and HTML parsing.
   *
   * @param options - The request configuration options
   * @returns Promise resolving to the HTML response as a string
   * @throws SupplierParseError - If the response is not HTML
   * @throws SupplierError - If the request fails
   *
   * @example
   * ```typescript
   * // Basic GET request
   * const html = await this.httpGetHtml({
   *   path: "/api/products",
   *   params: { search: "sodium" }
   * });
   *
   * // GET request with custom headers
   * const html = await this.httpGetHtml({
   *   path: "/api/products",
   *   headers: {
   *     "Authorization": "Bearer token123",
   *     "Accept": "text/html"
   *   }
   * });
   *
   * // GET request with custom host
   * const html = await this.httpGetHtml({
   *   path: "/products",
   *   host: "api.supplier.com",
   *   params: { limit: 10 }
   * });
   * ```
   * @source
   */
  protected async httpGetHtml({
    path,
    params,
    headers,
    host,
  }: RequestOptions): Promise<Maybe<string>> {
    const httpResponse = await this.httpGet({ path, params, headers, host });
    if (!isHtmlResponse(httpResponse)) {
      throw new SupplierParseError('GET response is not HTML', {
        ...this.errorContext(),
        ...this.describeResponse(httpResponse),
        url: this.href(path, params, host),
        method: 'GET',
      });
    }
    return await httpResponse.text();
  }

  /**
   * Makes an HTTP GET request and returns the response as parsed JSON.
   * Handles request configuration, error handling, and JSON parsing.
   *
   * @param options - The request configuration options
   * @returns Promise resolving to the parsed JSON response
   * @throws SupplierParseError - If the response is not JSON
   * @throws SupplierError - If the request fails
   *
   * @example
   * ```typescript
   * // Basic GET request
   * const data = await supplier.httpGetJson({ path: '/api/products', params: { search: 'sodium' } });
   * ```
   *
   * @example
   * ```typescript
   * // GET request with custom headers
   * const data = await supplier.httpGetJson({
   *   path: '/api/products',
   *   headers: {
   *     'Authorization': 'Bearer token123',
   *     'Accept': 'application/json'
   *   }
   * });
   * ```
   *
   * @example
   * ```typescript
   * // GET request with custom host
   * const data = await supplier.httpGetJson({
   *   path: '/products',
   *   host: 'api.supplier.com',
   *   params: { limit: 10 }
   * });
   * ```
   *
   * @example
   * ```typescript
   * // Error handling
   * try {
   *   const data = await supplier.httpGetJson({ path: '/api/products' });
   *   if (data) {
   *     console.log('Products:', data);
   *   }
   * } catch (error) {
   *   console.error('Failed to fetch products:', error);
   * }
   * ```
   * @source
   */
  protected async httpGetJson({
    path,
    params,
    headers = {},
    host,
  }: RequestOptions): Promise<Maybe<JsonValue>> {
    if (
      typeof headers?.accept === 'undefined' ||
      !Array.isArray(headers?.accept) ||
      !headers?.accept.includes('application/json')
    ) {
      headers.accept = ['application/json', 'text/plain', '*/*'].join(',');
    }
    const httpRequest = await this.httpGet({ path, params, headers, host });

    if (!isJsonResponse(httpRequest)) {
      throw new SupplierParseError('GET response is not JSON', {
        ...this.errorContext(),
        ...this.describeResponse(httpRequest),
        url: this.href(path, params, host),
        method: 'GET',
      });
    }

    return await httpRequest.json();
  }

  /**
   * Executes a product search query with caching support.
   * First checks the cache for existing results, then falls back to the actual query if needed.
   * The limit parameter is only used for the actual query and doesn't affect caching.
   *
   * @param query - The search term to query products for
   * @param limit - The maximum number of results to return (defaults to instance limit)
   * @returns Promise resolving to array of product builders or void if search fails
   *
   * @example
   * ```typescript
   * // Basic usage with default limit
   * const results = await supplier.queryProductsWithCache("acetone");
   * if (results) {
   *   console.log(`Found ${results.length} products`);
   * }
   * ```
   *
   * @example
   * ```typescript
   * // With custom limit
   * const results = await supplier.queryProductsWithCache("acetone", 10);
   * if (results) {
   *   for (const builder of results) {
   *     const product = await builder.build();
   *     console.log(product.title, product.price);
   *   }
   * }
   * ```
   * @source
   */
  protected async queryProductsWithCache(
    query: string,
    limit: number = this.limit,
  ): Promise<ProductBuilder<T>[] | void> {
    // Check cache first (processed product data)
    this.logger.debug('queryProductsWithCache: called', {
      supplierName: this.supplierName,
      query,
      limit,
    });
    const key = this.cache.generateCacheKey(query);
    const cached = await this.cache.getCachedQueryEntry(key);
    this.logger.debug('queryProductsWithCache: cache lookup', { cacheHit: !!cached, key });
    if (cached) {
      const cachedLimit = cached.__cacheMetadata.limit;
      const insufficientLimit = typeof cachedLimit === 'number' && cachedLimit < limit;
      if (!insufficientLimit) {
        this.logger.debug('Returning cached query results');
        // Re-initialize product builders from cached processed data
        return ProductBuilder.createFromCache<T>(this.baseURL, cached.data.slice(0, limit));
      }
      // Cached entry was built with a smaller limit than requested — drop it and re-query below.
      this.logger.debug('Invalidating query cache due to insufficient limit', {
        cachedLimit,
        requestedLimit: limit,
      });
      await deleteSupplierQueryCacheEntry(key);
    }

    // If not in cache, perform the actual query. Run setup first so any
    // subclass state it mutates (headers, localStorage, tokens, etc.) is
    // in place before `queryProducts` reads it. Memoized, so this is cheap
    // on repeat calls within the same supplier instance.
    await this.ensureSetup();
    const results = await this.queryProductsResolved(query, limit);
    if (results && !this.fallbackIncomplete) {
      // Store processed results in cache (dumped/serialized form) and the limit used
      await this.cache.cacheQueryResults(
        query,
        results.map((b) => b.dump()),
        limit,
      );
    }
    return results;
  }

  /**
   * Resolves the supplier's `queryProducts` for the current search, applying the
   * keyword-only advanced-search fallback when needed. For a plain query, or for
   * a supplier that handles boolean queries natively
   * ({@link supportsNativeAdvancedSearch}), this is a single `queryProducts`
   * call. For an advanced query on a keyword-only backend, it issues one search
   * per derived OR-group term ({@link deriveFallbackTerms}) and unions the
   * results, deduping by product URL/ID. Each `queryProducts` batch already
   * enforces the full boolean predicate via {@link fuzzyFilterAst}, so the union
   * is the set of products matching the whole query. Honors
   * `httpRequestHardLimit`; the fetches run inside `execute()`'s existing
   * `supplierSearchTimeBudgetSec` race so an aborted controller cancels them.
   *
   * A term that fails doesn't lose the other terms' products: its error is logged and the rest
   * still run, unless the search was stopped or this supplier is halted.
   *
   * @param query - The raw search query.
   * @param limit - The per-supplier result limit.
   * @returns The (possibly unioned) product builders, or void.
   * @throws SupplierError - The first term's failure, when a term failed and none found a product
   * @source
   */
  protected async queryProductsResolved(
    query: string,
    limit: number,
  ): Promise<ProductBuilder<T>[] | void> {
    const parsed = this.getAst();
    if (!parsed.isAdvanced || this.supportsNativeAdvancedSearch) {
      this.activeQuery = query;
      return this.queryProducts(query, limit);
    }

    const terms = this.deriveFallbackTerms();
    if (terms.length <= 1) {
      // Nothing to union (single positive term, or a purely negative query):
      // run the raw query once and let fuzzyFilterAst enforce the predicate.
      this.activeQuery = terms[0] ?? query;
      return this.queryProducts(this.activeQuery, limit);
    }

    const seen = new Set<string>();
    const union: ProductBuilder<T>[] = [];
    let firstFailure: SupplierError | undefined;
    for (const term of terms) {
      if (this.requestCount >= this.httpRequestHardLimit) {
        this.logger.warn('queryProductsResolved: httpRequestHardLimit reached, stopping fallback', {
          term,
          requestCount: this.requestCount,
        });
        break;
      }
      this.activeQuery = term;
      let batch: ProductBuilder<T>[] | void;
      try {
        batch = await this.queryProducts(term, limit);
      } catch (error: unknown) {
        const supplierError = this.toSupplierError(error);
        firstFailure ??= supplierError;
        this.fallbackIncomplete = true;
        logSupplierError(this.logger, 'Fallback term failed', supplierError, { term });
        if (supplierError instanceof SearchAbortedError || this.haltError !== undefined) {
          break;
        }
        continue;
      }
      if (!batch) {
        continue;
      }
      for (const builder of batch) {
        const key = String(builder.get('url') ?? builder.get('id') ?? builder.get('title') ?? '');
        if (key === '' || seen.has(key)) {
          continue;
        }
        seen.add(key);
        union.push(builder);
      }
    }
    if (union.length > 0) {
      return union;
    }
    if (firstFailure !== undefined) {
      throw firstFailure;
    }
    return undefined;
  }

  /**
   * Arms the optional per-supplier search-time budget raced by {@link execute}.
   *
   * When `supplierSearchTimeBudgetSec` is positive, returns a promise that resolves to `sentinel`
   * once the budget elapses. On elapse it also aborts `this.controller` (cancelling in-flight
   * and future fetches) and logs a warning; {@link execute} races this promise against the
   * outstanding product-detail fetches, and when it wins the race flushes any not-yet-yielded
   * products with their basic query-phase data so those rows still show.
   *
   * It is deliberately a race sentinel rather than an `AbortSignal.timeout()` on the fetches:
   * a bare abort signal would only reject the detail fetches, dropping those rows instead of
   * surfacing their basic data. The returned `handle` must be passed to `clearTimeout` when the
   * search settles so the timer doesn't leak.
   *
   * @param sentinel - Unique symbol the returned promise resolves to on timeout.
   * @param getProgress - Reads how many products the search has found and fully finished so far,
   * so the timeout warning can say how many results are being returned. Called when the budget
   * elapses; defaults to no progress.
   * @param action - What ran out of time, for the warning.
   * @returns `{ promise, handle }`; both `undefined` when no budget is set (`supplierSearchTimeBudgetSec <= 0`).
   * @example
   * ```typescript
   * const SEARCH_TIMEOUT = Symbol("searchTimeout");
   * const { promise, handle } = this.armSearchTimeout(SEARCH_TIMEOUT);
   * try {
   *   const winner = await Promise.race(promise ? [task, promise] : [task]);
   *   if (winner === SEARCH_TIMEOUT) { ... flush collected products ... }
   * } finally {
   *   if (handle !== undefined) clearTimeout(handle);
   * }
   * ```
   * @source
   */
  private armSearchTimeout<S extends symbol>(
    sentinel: S,
    getProgress: () => { found: number; completed: number } = () => ({ found: 0, completed: 0 }),
    action: string = 'Search',
  ): { promise?: Promise<S>; handle?: ReturnType<typeof setTimeout> } {
    if (this.supplierSearchTimeBudgetSec <= 0) {
      return {};
    }
    let handle: ReturnType<typeof setTimeout> | undefined;
    const promise = new Promise<S>((resolve) => {
      handle = setTimeout(() => {
        // Every product found is still returned: finished ones in full, the rest with the basic
        // data from the search listing.
        const { found, completed } = getProgress();
        this.logger.warn(
          `${action} exceeded supplierSearchTimeBudgetSec (${this.supplierSearchTimeBudgetSec}s); ` +
            `aborting outstanding requests and returning ${found} collected ` +
            `result${found === 1 ? '' : 's'}`,
          {
            supplier: this.supplierName,
            resultsFound: found,
            resultsCompleted: completed,
            resultsBasicOnly: found - completed,
          },
        );
        // The seconds are already in the warning above; the reason string stays a
        // known constant so the terminal search event can classify it.
        this.controller.abort(SEARCH_ABORT_REASON.TIME_BUDGET);
        resolve(sentinel);
      }, this.supplierSearchTimeBudgetSec * 1000);
    });
    return { promise, handle };
  }

  /**
   * Runs the supplier's search, handing over each product as soon as it is ready. Detail data is
   * fetched for several products at once, within {@link maxConcurrentRequests}, so products
   * arrive in the order they finish.
   *
   * When the time budget runs out, or the supplier is halted, the products still waiting are
   * handed over with the data the search itself returned. When the user stops the search they
   * are dropped.
   *
   * @param onProduct - Called with each finished product. Should not throw.
   * @returns Resolves once every product has been handed over
   * @throws SupplierError when the search itself fails
   * @example
   * ```typescript
   * const supplier = new SupplierCarolina('acetone', 5, new AbortController());
   * await supplier.execute((product) => console.log(product.title, product.price));
   * ```
   * @source
   */
  public async execute(onProduct: (product: T) => void): Promise<void> {
    // setup() is not called eagerly here — it's run lazily from the
    // phase-boundary gates inside `queryProductsWithCache` and
    // `getProductData` / `getProductDataWithCache`. A fully cached search
    // never reaches those gates, so setup's token/cookie/permission
    // requests are skipped entirely.
    // Snapshot the user's ignore list once per search. Any product whose
    // exclusion key matches an entry here is dropped before the detail phase
    // runs (see the filter after queryProductsWithCache below).
    this.excludedProductKeys = await loadExcludedProductKeys();
    // Over-fetch by the number of previously-ignored products belonging to
    // this supplier so that, in the worst case where every ignored product
    // appears in the top of the query result set, we still end up with
    // `this.limit` survivors after filtering. The queryProductsWithCache
    // cache invalidates itself when the requested limit exceeds the cached
    // limit, so this is safe.
    const excludedForSupplier = await countExcludedProductsForSupplier(this.supplierName);
    const fetchLimit = this.limit + excludedForSupplier;
    emitSupplierEvent(SUPPLIER_EVENT.SEARCH_STARTED, { supplier: this.supplierName });

    // Optional per-supplier search-time budget; see armSearchTimeout. When it elapses the
    // race below wins via SEARCH_TIMEOUT and flushes any not-yet-yielded products.
    const SEARCH_TIMEOUT = Symbol('searchTimeout');
    // Kept current below so the budget warning can report how many results there are.
    const progress = { found: 0, completed: 0 };
    const { promise: timeoutPromise, handle: timeoutHandle } = this.armSearchTimeout(
      SEARCH_TIMEOUT,
      () => progress,
    );

    try {
      const results = await this.queryProductsWithCache(this.query, fetchLimit);
      if (!results || results.length === 0) {
        this.logger.debug('No query results found');
        return;
      }
      // Drop any products the user has ignored, then slice back down to the
      // user-visible limit. Uses the same dual-read (identity + legacy URL) as
      // getProductData/partitionForBatch so the check is consistent wherever it
      // fires first.
      const survivors: ProductBuilder<T>[] = [];
      for (const builder of results) {
        if (survivors.length >= this.limit) break;
        if (this.isExcluded(builder)) {
          this.logger.debug('Skipping excluded product (pre-detail)', {
            url: builder.get('url'),
          });
          continue;
        }
        survivors.push(builder);
      }
      this.products = survivors;
      progress.found = survivors.length;

      // Products dealt with: handed over, or finished with nothing to show.
      const settled = new Set<ProductBuilder<T>>();
      const settle = (product: ProductBuilder<T>, finished: Maybe<T>): void => {
        // A fetch can still land after the fallback below already handed its product over.
        if (settled.has(product)) return;
        settled.add(product);
        progress.completed = settled.size;
        if (finished) onProduct(finished);
      };

      const details = this.runLimited(this.products, async (product) => {
        const finished = await this.fetchFinishedProduct(product);
        // Nothing came back because the supplier was cut short; see the fallback below.
        if (!finished && (this.controller.signal.aborted || this.haltError)) return;
        settle(product, finished);
      });
      await Promise.race(timeoutPromise ? [details, timeoutPromise] : [details]);

      const timedOut = this.controller.signal.reason === SEARCH_ABORT_REASON.TIME_BUDGET;
      if (!timedOut && (this.haltError === undefined || this.controller.signal.aborted)) {
        return;
      }
      // The rest still show, with whatever data they have. That isn't cached, so a later search
      // fetches their details again.
      for (const product of this.products) {
        if (settled.has(product)) continue;
        // Once halted this only reads the detail cache, since no request is sent.
        const detailed = timedOut ? undefined : await this.fetchFinishedProduct(product);
        settle(product, detailed ?? (await this.finishProduct(product)));
      }
    } catch (error: unknown) {
      // Whatever a supplier class threw leaves here as a SupplierError with this search's context.
      throw this.toSupplierError(error);
    } finally {
      if (timeoutHandle !== undefined) {
        clearTimeout(timeoutHandle);
      }
      if (this.rateLimitedRequests > 1) {
        this.logger.warn(`Supplier rate limited ${this.rateLimitedRequests} requests`, {
          supplier: this.supplierName,
          rateLimitedRequests: this.rateLimitedRequests,
        });
      }
    }
  }

  /**
   * Fetches one product's detail data and finalizes it.
   * @param product - The product as the search returned it
   * @returns The finished product, or undefined when it failed or has nothing to show
   * @example
   * ```typescript
   * const product = await this.fetchFinishedProduct(builder);
   * product?.title; // 'Acetone'
   * ```
   * @source
   */
  private async fetchFinishedProduct(product: ProductBuilder<T>): Promise<Maybe<T>> {
    try {
      const builder = await this.getProductData(product);
      return builder ? await this.finishProduct(builder) : undefined;
    } catch (error: unknown) {
      this.handleProductError(error, 'Error processing product', { product });
      return undefined;
    }
  }

  /**
   * Runs a task for every item, at most {@link maxConcurrentRequests} at once and starting at
   * least {@link minConcurrentCycle} ms apart. Items still waiting when this supplier is halted
   * or its search is stopped are never run. Every call has its own queue, so a task can safely
   * call this again.
   * @param items - What to process
   * @param task - The work for one item
   * @returns Each task's result, in the items' order; undefined for an item that was never run
   * @throws Whatever the first failing task threw
   * @example
   * ```typescript
   * const pages = await this.runLimited(['/a', '/b'], (path) => this.httpGetHtml({ path }));
   * // ['<html>…', undefined] when the supplier was halted before '/b' started
   * ```
   * @source
   */
  protected async runLimited<I, R>(
    items: readonly I[],
    task: (item: I) => Promise<R>,
  ): Promise<Array<R | undefined>> {
    // Captured because a later refresh batch gets its own controller.
    const { signal } = this.controller;
    const queue = new PQueue({
      concurrency: this.maxConcurrentRequests,
      interval: this.minConcurrentCycle,
      intervalCap: 1,
      // Measures the gap from the last start, so two can't land either side of a window's edge.
      strict: this.minConcurrentCycle > 0,
    });
    const runOne = async (item: I): Promise<R | undefined> => {
      // Checked per item because the first task starts before the rest are queued.
      if (signal.aborted || this.haltError !== undefined) return undefined;
      let started = false;
      try {
        return await queue.add(() => {
          started = true;
          return task(item);
        });
      } catch (error: unknown) {
        // Clearing the queue rejects what was still waiting in it.
        if (!started) return undefined;
        throw error;
      }
    };
    const clear = (): void => queue.clear();

    this.activeQueues.add(queue);
    signal.addEventListener('abort', clear, { once: true });
    try {
      return await Promise.all(items.map(runOne));
    } finally {
      signal.removeEventListener('abort', clear);
      this.activeQueues.delete(queue);
    }
  }

  /**
   * Drops everything this supplier has waiting to run. Requests already sent are unaffected.
   * @example
   * ```typescript
   * this.haltError = error;
   * this.clearQueues(); // products not started yet are never fetched
   * ```
   * @source
   */
  private clearQueues(): void {
    for (const queue of this.activeQueues) {
      queue.clear();
    }
  }

  /**
   * Whether an error means the supplier no longer has the product, as opposed to the refetch
   * having failed: a {@link ProductUnavailableError}, or a `404` / `410` answer.
   * @param error - The error from refetching one product
   * @returns `true` when the product should be reported as unavailable
   * @example
   * ```typescript
   * this.isProductGone(new ProductUnavailableError('Delisted'));      // true
   * this.isProductGone(new SupplierHttpError('x', { status: 404 })); // true
   * this.isProductGone(new SupplierHttpError('x', { status: 500 })); // false
   * ```
   * @source
   */
  private isProductGone(error: SupplierError): boolean {
    if (error instanceof ProductUnavailableError) {
      return true;
    }
    return (
      error instanceof SupplierHttpError &&
      (error.status === HttpStatus.NOT_FOUND || error.status === HttpStatus.GONE)
    );
  }

  /**
   * The context this supplier attaches to every error it throws: who it is, what was searched,
   * and (when given) which request failed.
   * @param request - The request that failed, if the error belongs to one
   * @returns The supplier name, the user's query, the term last sent, and the request's URL and method
   * @example
   * ```typescript
   * this.errorContext(new Request('https://shop.example/search?q=acetone'));
   * // { supplier: 'Example', query: 'acetone', sentQuery: 'acetone',
   * //   url: 'https://shop.example/search?q=acetone', method: 'GET' }
   * ```
   * @source
   */
  private errorContext(request?: Request): SupplierErrorContext {
    return {
      supplier: this.supplierName,
      query: this.query,
      sentQuery: this.activeQuery,
      url: request?.url,
      method: request?.method,
    };
  }

  /**
   * Reads the status and size of a response that turned out to be unusable, for the error
   * thrown about it. The size comes from `Content-Length`, so it is absent for chunked replies.
   * @param response - The response, or whatever was returned in its place
   * @returns The status and body size when `response` is a real response, else nothing
   * @example
   * ```typescript
   * this.describeResponse(new Response('<html>', { headers: { 'content-length': '6' } }));
   * // { status: 200, responseSize: 6 }
   * this.describeResponse(undefined); // {}
   * ```
   * @source
   */
  private describeResponse(response: unknown): SupplierErrorContext {
    if (!isHttpResponse(response)) {
      return {};
    }
    const length = response.headers.get('content-length');
    const size = length === null || length === '' ? Number.NaN : Number(length);
    return {
      status: response.status,
      responseSize: Number.isFinite(size) ? size : undefined,
    };
  }

  /**
   * Converts anything thrown during this supplier's search into a `SupplierError` carrying this
   * search's context. Safe to call on an error that already is one.
   * @param error - Whatever was thrown or rejected with
   * @param request - The request that failed, when the error came from one
   * @returns The error with this supplier's context
   * @example
   * ```typescript
   * try {
   *   return await this.queryProducts(query, limit);
   * } catch (error) {
   *   throw this.toSupplierError(error);
   * }
   * ```
   * @source
   */
  private toSupplierError(error: unknown, request?: Request): SupplierError {
    return this.countError(
      this.refineError(
        toSupplierError(error, this.errorContext(request), request ? 'request' : 'processing'),
      ),
    );
  }

  /**
   * A hook for platform bases to narrow an error using what only they know, such as a status
   * code their platform invented. Runs on every error before it is counted or thrown; return
   * the error unchanged when there is nothing to add.
   * @param error - The error as the shared normalizer classified it
   * @returns The same error, or a more specific one built from it
   * @example
   * ```typescript
   * protected override refineError(error: SupplierError): SupplierError {
   *   if (error instanceof SupplierHttpError && error.status === 540) {
   *     return new SupplierUnavailableError('Temporarily disabled', httpErrorOptions(error));
   *   }
   *   return error;
   * }
   * ```
   * @source
   */
  protected refineError(error: SupplierError): SupplierError {
    return error;
  }

  /**
   * Counts a failed request toward stopping this supplier for the rest of the search. Some
   * errors mean every further request will fail the same way, or make things worse: a bot check
   * or block, a site that is down, rejected credentials, repeated throttling or network
   * failures. Once an error's code reaches its limit in `supplierErrors.haltAfter`
   * (config.json), {@link fetch} stops sending requests and rethrows that error instead.
   * @param error - The error a request just failed with
   * @example
   * ```typescript
   * this.noteHaltStrike(new SupplierChallengeError('Shopify 430: …')); // limit 1: halted
   * this.noteHaltStrike(new SupplierRateLimitError('HTTP Error: 429')); // 1 of 3: carries on
   * this.noteHaltStrike(new SupplierParseError('Bad JSON'));            // never halts
   * ```
   * @source
   */
  private noteHaltStrike(error: SupplierError): void {
    const limits: Partial<Record<SupplierErrorCode, number>> = errorConfig.haltAfter;
    const limit = limits[error.code];
    if (this.haltError !== undefined || limit === undefined) {
      return;
    }
    const strikes = (this.haltStrikes[error.code] ?? 0) + 1;
    this.haltStrikes[error.code] = strikes;
    if (strikes < limit) {
      return;
    }
    this.haltError = error;
    this.clearQueues();
    this.logger.warn(`Stopping further requests for this search: ${error.message}`, {
      error,
      code: error.code,
      strikes,
      requestCount: this.requestCount,
    });
  }

  /**
   * Counts an error toward this search's tally and announces it as a `SUPPLIER_EVENT.ERROR`
   * (which the stats store listens for). An error is counted and announced once, and a stopped
   * search not at all, so this is safe at every level an error passes through.
   * @param error - The error being thrown or handled
   * @returns The same error, so the call can wrap a `throw`
   * @example
   * ```typescript
   * throw this.countError(new SupplierRequestLimitError('Too many requests'));
   * ```
   * @source
   */
  private countError<E extends SupplierError>(error: E): E {
    if (error instanceof SearchAbortedError || this.talliedErrors.has(error)) {
      return error;
    }
    this.talliedErrors.add(error);
    emitSupplierEvent(SUPPLIER_EVENT.ERROR, { supplier: this.supplierName, error });
    this.exceptionTally[error.code] = (this.exceptionTally[error.code] ?? 0) + 1;
    return error;
  }

  /**
   * Builds the error for a request that was not made, or was cut off, because the search stopped.
   * @param url - The URL that was going to be requested
   * @param method - The HTTP method of that request
   * @returns A `SearchAbortedError` carrying the abort reason
   * @example
   * ```typescript
   * if (this.controller.signal.aborted) {
   *   throw this.abortedError('https://shop.example/search', 'GET');
   * }
   * ```
   * @source
   */
  private abortedError(url: string, method: string): SearchAbortedError {
    const reason = String(this.controller.signal.reason);
    return new SearchAbortedError(`Search aborted: ${reason}`, {
      ...this.errorContext(),
      url,
      method,
      reason,
    });
  }

  /**
   * Prepares a failed request's error for rethrowing: converts it, counts a `429` toward the
   * per-search throttling summary, and stops this supplier's other requests on an abort.
   * Logging is left to whoever finally handles the error.
   * @param error - What the request threw
   * @param request - The request that failed
   * @returns The `SupplierError` to throw
   * @example
   * ```typescript
   * try {
   *   return await this.fetch(request);
   * } catch (error) {
   *   throw this.noteRequestError(error, request);
   * }
   * ```
   * @source
   */
  private noteRequestError(error: unknown, request: Request): SupplierError {
    const supplierError = this.toSupplierError(error, request);
    if (supplierError instanceof SearchAbortedError) {
      this.controller.abort('Abort signal detected');
    } else if (supplierError instanceof SupplierRateLimitError) {
      this.noteRateLimited(supplierError);
    }
    return supplierError;
  }

  /**
   * Handles an error from fetching or finishing one product. One product failing must not fail
   * the search, so nothing is rethrown: a stopped search or a delisted product is only logged,
   * and anything else is logged at the error's level and counted as a parse error.
   * @param error - What the product's fetch or parse threw
   * @param message - What was being done, as a short phrase
   * @param details - Anything else worth logging with it
   * @example
   * ```typescript
   * try {
   *   return await this.getProductData(product);
   * } catch (error) {
   *   this.handleProductError(error, 'Error processing product', { product });
   *   return undefined;
   * }
   * ```
   * @source
   */
  private handleProductError(
    error: unknown,
    message: string,
    details: Readonly<Record<string, unknown>> = {},
  ): void {
    const supplierError = this.toSupplierError(error);
    if (supplierError === this.haltError) {
      // Reported once; every product after the halt fails with the same error.
      if (this.haltReported) {
        this.logger.debug(`Product skipped, requests are stopped: ${supplierError.message}`, {
          ...details,
        });
        return;
      }
      this.haltReported = true;
    }
    if (
      supplierError instanceof SearchAbortedError ||
      supplierError instanceof ProductUnavailableError
    ) {
      logSupplierError(this.logger, message, supplierError);
      return;
    }
    if (supplierError instanceof SupplierRateLimitError) {
      // The throttling itself is reported once per search (see noteRateLimited); this product
      // just lacks its details.
      this.logger.debug(`Product skipped, supplier is rate limiting: ${supplierError.message}`, {
        error: supplierError,
      });
    } else {
      logSupplierError(this.logger, message, supplierError, details);
    }
    emitSupplierEvent(SUPPLIER_EVENT.PARSE_FAILED, { supplier: this.supplierName });
    this.tally.parseErrors++;
  }

  /**
   * Counts a request the supplier answered with `429 Too Many Requests`. The first one in a search
   * is logged as a warning so the throttling is visible; the rest are logged at `debug`, and
   * {@link execute} reports the total once the supplier finishes.
   * @param error - The error thrown for the 429 response
   * @example
   * ```typescript
   * this.noteRateLimited(new SupplierRateLimitError('HTTP Error: 429')); // first: warn
   * this.noteRateLimited(new SupplierRateLimitError('HTTP Error: 429')); // later: debug
   * ```
   * @source
   */
  private noteRateLimited(error: unknown): void {
    this.rateLimitedRequests += 1;
    const message = `Rate limited during fetch: ${getErrorMessage(error)}`;
    if (this.rateLimitedRequests === 1) {
      this.logger.warn(message, { error });
      return;
    }
    this.logger.debug(message, { error });
  }

  /**
   * Abstract method that must be implemented by supplier classes to perform the actual product search.
   * This is the core method that each supplier implements to query their specific API or website.
   *
   * @remarks
   * The implementation should:
   * 1. Make the necessary HTTP requests to the supplier's API/website
   * 2. Parse the response into initial product data
   * 3. Create ProductBuilder instances for each result
   * 4. Set basic product information (title, URL, etc.)
   *
   * The method should not fetch detailed product data - that is handled by getProductData.
   *
   * @todo Whats the difference between this and the finish method? Forgot why I created the other.
   *
   * @param query - The search term to query products for
   * @param limit - The maximum number of results to return
   * @returns Promise resolving to array of ProductBuilder instances or void if search fails
   *
   * @example
   * ```typescript
   * // Example implementation for a JSON API supplier
   * protected async queryProducts(
   *   query: string,
   *   limit: number
   * ): Promise<ProductBuilder<Product>[] | void> {
   *   const response = await this.httpGetJson({
   *     path: '/api/search',
   *     params: {
   *       q: query,
   *       limit,
   *       format: 'json'
   *     }
   *   });
   *
   *   if (!response?.items) return;
   *
   *   return response.items.map(item => {
   *     const builder = new ProductBuilder<Product>(this.baseURL);
   *     builder
   *       .setBasicInfo(item.title, item.url, this.supplierName)
   *       .setPricing(item.price, item.currency)
   *       .setQuantity(item.quantity, item.uom);
   *     return builder;
   *   });
   * }
   * ```
   *
   * @example
   * ```typescript
   * // Example implementation for an HTML scraping supplier
   * protected async queryProducts(
   *   query: string,
   *   limit: number
   * ): Promise<ProductBuilder<Product>[] | void> {
   *   const html = await this.httpGetHtml({
   *     path: '/search',
   *     params: { q: query }
   *   });
   *
   *   if (!html) return;
   *
   *   const $ = cheerio.load(html);
   *   const products: ProductBuilder<Product>[] = [];
   *
   *   $('.product-item').each((_, el) => {
   *     if (products.length >= limit) return false;
   *
   *     const $el = $(el);
   *     const builder = new ProductBuilder<Product>(this.baseURL);
   *     builder
   *       .setBasicInfo(
   *         $el.find('.title').text(),
   *         $el.find('a').attr('href'),
   *         this.supplierName
   *       )
   *       .setPricing(
   *         $el.find('.price').text()
   *       );
   *     products.push(builder);
   *   });
   *
   *   return products;
   * }
   * ```
   * @source
   */
  protected abstract queryProducts(
    query: string,
    limit: number,
  ): Promise<ProductBuilder<T>[] | void>;

  /**
   * Refetches specific products and returns one result per ref, without running a search. This is
   * the entry point for the background price check; suppliers implement {@link queryProductsById}.
   *
   * @remarks
   * Call `initCache(false)` first. The product-detail cache has no expiry and would replace the
   * fresh prices with old ones.
   *
   * @param refs - The products to refetch
   * @returns One result per ref. Never rejects: a failed batch yields `FAILED` results.
   * @example
   * ```typescript
   * supplier.initCache(false);
   * const [result] = await supplier.refreshProducts([ref]);
   * if (result.status === PRODUCT_REFRESH_STATUS.OK) console.log(result.product.price);
   * ```
   * @source
   */
  public async refreshProducts(refs: readonly ProductRef[]): Promise<ProductRefreshResult[]> {
    const results: ProductRefreshResult[] = [];
    for (const batch of chunk(refs, this.refreshBatchSize)) {
      results.push(...(await this.refreshBatch(batch)));
    }
    return results;
  }

  /**
   * Refetches one batch of products, bounded by the supplier's time budget.
   * @param refs - The batch of products
   * @returns One result per ref
   * @example
   * ```typescript
   * await this.refreshBatch(refs); // [{ status: 'ok', ref, product }, { status: 'unavailable', ref }]
   * ```
   * @source
   */
  private async refreshBatch(refs: readonly ProductRef[]): Promise<ProductRefreshResult[]> {
    const failAll = (reason: string): ProductRefreshResult[] =>
      refs.map((ref) => ({ status: PRODUCT_REFRESH_STATUS.FAILED, ref, reason }));

    // A batch that timed out must not fail the ones after it, nor leave them its aborted setup.
    if (this.controller.signal.aborted) {
      this.controller = this.createLinkedController(this.parentController);
      this.setupPromise = null;
    }

    const timedOut = Symbol('refreshTimeout');
    const { promise, handle } = this.armSearchTimeout(timedOut, undefined, 'Product refresh');
    // The hard limit guards one search; each batch gets its own allowance.
    this.requestCount = 0;

    try {
      const query = async (): Promise<ProductLookup<T>> => {
        await this.ensureSetup();
        return this.queryProductsById(refs);
      };
      const pending = query();
      const lookup = await Promise.race(promise ? [pending, promise] : [pending]);
      if (typeof lookup === 'symbol') {
        return failAll('Timed out');
      }
      return await Promise.all(refs.map((ref) => this.toRefreshResult(ref, lookup)));
    } catch (error) {
      const supplierError = this.toSupplierError(error);
      this.logger.warn(`Failed to refresh products: ${supplierError.message}`, {
        error: supplierError,
        supplier: this.supplierName,
      });
      return failAll(supplierError.message);
    } finally {
      if (handle !== undefined) clearTimeout(handle);
    }
  }

  /**
   * Finalizes the builder found for one ref and names the outcome.
   * @param ref - The product that was requested
   * @param lookup - What the supplier found for the batch
   * @returns The ref's result
   * @example
   * ```typescript
   * await this.toRefreshResult(ref, { builders: [] }); // { status: 'unavailable', ref }
   * ```
   * @source
   */
  private async toRefreshResult(
    ref: ProductRef,
    lookup: ProductLookup<T>,
  ): Promise<ProductRefreshResult> {
    if (lookup.failed?.has(ref.cacheKey)) {
      return { status: PRODUCT_REFRESH_STATUS.FAILED, ref, reason: 'Request failed' };
    }
    const builder = lookup.builders.find((item) => item.get('cacheKey') === ref.cacheKey);
    if (!builder) {
      return { status: PRODUCT_REFRESH_STATUS.UNAVAILABLE, ref };
    }
    try {
      const product = await this.finishProduct(builder);
      return product
        ? { status: PRODUCT_REFRESH_STATUS.OK, ref, product }
        : { status: PRODUCT_REFRESH_STATUS.FAILED, ref, reason: 'Incomplete product data' };
    } catch (error) {
      // build() needs an exchange rate for non-USD prices, so a rate outage lands here.
      return { status: PRODUCT_REFRESH_STATUS.FAILED, ref, reason: getErrorMessage(error) };
    }
  }

  /**
   * Fetches specific products from the supplier's API. Suppliers that set
   * {@link supportsPriceAlerts} override this, either with one request for the whole batch or with
   * {@link refreshViaDetail} for one request per product.
   *
   * @param refs - Up to {@link refreshBatchSize} products
   * @returns The builders found. Throw when the whole request fails; list individual failures in
   * `failed`.
   * @throws SupplierUnexpectedError when the supplier doesn't support it
   * @example
   * ```typescript
   * protected override async queryProductsById(refs: readonly ProductRef[]) {
   *   const items = await this.fetchItems(refs.map((ref) => ref.cacheKey));
   *   return { builders: this.initProductBuilders(items) };
   * }
   * ```
   * @source
   */
  protected async queryProductsById(refs: readonly ProductRef[]): Promise<ProductLookup<T>> {
    throw new SupplierUnexpectedError(`${this.supplierName} cannot refetch specific products`, {
      ...this.errorContext(),
      cause: { refs },
    });
  }

  /**
   * {@link queryProductsById} for suppliers with one detail request per product. Each ref becomes a
   * builder with no price or variants, so a request that yields no price can't pass off the old one.
   *
   * @param refs - The products to refetch
   * @param fetchDetail - Fills a seeded builder from the supplier's detail endpoint. Throw an
   * {@link ProductUnavailableError} when the supplier no longer has the product.
   * @returns The builders found, and the `cacheKey`s whose request failed
   * @example
   * ```typescript
   * return this.refreshViaDetail(refs, (builder) => this.getProductData(builder));
   * ```
   * @source
   */
  protected async refreshViaDetail(
    refs: readonly ProductRef[],
    fetchDetail: (
      builder: ProductBuilder<T>,
      ref: ProductRef,
    ) => Promise<ProductBuilder<T> | void> = (builder) => this.getProductData(builder),
  ): Promise<ProductLookup<T>> {
    // Every ref counts as failed until the supplier has answered for it, which covers the ones
    // never asked about because the batch was stopped or the supplier halted.
    const failed = new Set(refs.map((ref) => ref.cacheKey));
    const found = await this.runLimited(refs, async (ref) => {
      const [seed] = ProductBuilder.createFromCache<T>(this.baseURL, [
        { ...omit(ref, 'variants'), supplier: this.supplierName },
      ]);
      try {
        const builder = await fetchDetail(seed, ref);
        if (builder) {
          failed.delete(ref.cacheKey);
          return builder;
        }
      } catch (error) {
        const supplierError = this.toSupplierError(error);
        // The supplier answered that it doesn't have the product, so it's unavailable.
        if (this.isProductGone(supplierError)) {
          failed.delete(ref.cacheKey);
          return undefined;
        }
        this.logger.warn(`Failed to refresh a product: ${supplierError.message}`, {
          error: supplierError,
          ref,
        });
      }
      return undefined;
    });
    return { builders: found.filter((builder) => builder !== undefined), failed };
  }

  /**
   * Finalizes a partial product by adding computed properties and validating the result.
   * This method:
   * 1. Validates the product has minimal required properties
   * 2. Computes USD price if product is in different currency
   * 3. Calculates base quantity using the unit of measure
   * 4. Ensures the product URL is absolute
   *
   * @param product - The ProductBuilder instance containing the partial product to finalize
   * @returns Promise resolving to a complete Product object or void if validation fails
   *
   * @example
   * ```typescript
   * // Example with a valid partial product
   * const builder = new ProductBuilder<Product>(this.baseURL);
   * builder
   *   .setBasicInfo("Sodium Chloride", "/products/nacl", "ChemSupplier")
   *   .setPricing(29.99, "USD", "$")
   *   .setQuantity(500, "g");
   *
   * const finishedProduct = await this.finishProduct(builder);
   * if (finishedProduct) {
   *   console.log("Finalized product:", {
   *     title: finishedProduct.title,
   *     price: finishedProduct.price,
   *     quantity: finishedProduct.quantity,
   *     uom: finishedProduct.uom,
   *     usdPrice: finishedProduct.usdPrice,
   *     baseQuantity: finishedProduct.baseQuantity
   *   });
   * }
   *
   * // Example with an invalid partial product
   * const invalidBuilder = new ProductBuilder<Product>(this.baseURL);
   * invalidBuilder.setBasicInfo("Sodium Chloride", "/products/nacl", "ChemSupplier");
   * // Missing required fields
   *
   * const invalidProduct = await this.finishProduct(invalidBuilder);
   * if (!invalidProduct) {
   *   console.log("Failed to finalize product - missing required fields");
   * }
   * ```
   * @source
   */
  protected async finishProduct(product: ProductBuilder<T>): Promise<Maybe<T>> {
    if (!isMinimalProduct(product.dump())) {
      this.logger.debug('Unable to finish product - Minimum data not set', { product });
      return;
    }

    // Dev guard: every builder should carry a stamped `cacheKey` (set at parse
    // time via `setCacheKey(getUniqueProductKey(item))`). A missing key means a
    // supplier implemented `getUniqueProductKey` but forgot to stamp — it would
    // silently disable per-product caching and precise exclusion for that
    // product. Surface it loudly in dev/tests.
    if (IS_DEV_BUILD && product.get('cacheKey') == null) {
      this.logger.error('finishProduct| product is missing a stamped cacheKey', {
        supplier: this.supplierName,
        url: product.get('url'),
      });
    }

    // Set the country and shipping scope of the supplier
    // have different restrictions on different products or countries.
    product.setSupplierCountry(this.country);
    product.setSupplierShipping(this.shipping);

    if (this.paymentMethods.length > 0) {
      product.setSupplierPaymentMethods(this.paymentMethods);
    }

    // Marketplace storefronts. The "*only" methods point users away from the supplier's own
    // (restricted) site, so a missing store URL is a misconfiguration — surface it loudly in dev.
    // The plain "ebay"/"amazon" methods instead drive an informational "more products there"
    // notice; the store URL is optional, so stamp it only when present and don't warn.
    if (this.paymentMethods.includes('ebayonly')) {
      if (IS_DEV_BUILD && !this.ebayStoreURL) {
        this.logger.error("finishProduct| supplier declares 'ebayonly' but sets no ebayStoreURL", {
          supplier: this.supplierName,
        });
      }
      product.setSupplierEbayStoreURL(this.ebayStoreURL);
    } else if (this.paymentMethods.includes('ebay') && this.ebayStoreURL) {
      product.setSupplierEbayStoreURL(this.ebayStoreURL);
    }

    if (this.paymentMethods.includes('amazononly')) {
      if (IS_DEV_BUILD && !this.amazonStoreURL) {
        this.logger.error(
          "finishProduct| supplier declares 'amazononly' but sets no amazonStoreURL",
          { supplier: this.supplierName },
        );
      }
      product.setSupplierAmazonStoreURL(this.amazonStoreURL);
    } else if (this.paymentMethods.includes('amazon') && this.amazonStoreURL) {
      product.setSupplierAmazonStoreURL(this.amazonStoreURL);
    }

    const built = await product.build();
    return built;
  }

  /**
   * The stable per-product cache/exclusion key for a builder: the identity
   * stamped on it at parse time ({@link getUniqueProductKey} →
   * `setCacheKey`), hashed with the supplier name via
   * `getProductIdentityKey`. Returns undefined when no identity was
   * stamped (so callers can skip the identity cache/exclusion path).
   *
   * @param product - The product builder
   * @returns The identity cache key, or undefined when unstamped
   * @example
   * ```typescript
   * const key = this.productIdentityKey(builder); // md5({key, supplier}) or undefined
   * ```
   * @source
   */
  protected productIdentityKey(product: ProductBuilder<T>): string | undefined {
    const identity = product.get('cacheKey');
    if (typeof identity === 'string' && identity.length > 0) {
      return this.cache.getProductIdentityCacheKey(identity);
    }
    return undefined;
  }

  /**
   * Whether a product is on the user's ignore list, matched by its identity key
   * ({@link productIdentityKey}) — the same key the "Ignore Product" action
   * writes.
   *
   * @param product - The product builder to check
   * @returns true if the product matches an ignore-list entry
   * @example
   * ```typescript
   * if (this.isExcluded(builder)) continue; // skip ignored product
   * ```
   * @source
   */
  protected isExcluded(product: ProductBuilder<T>): boolean {
    const identityKey = this.productIdentityKey(product);
    return identityKey !== undefined && this.excludedProductKeys.has(identityKey);
  }

  /**
   * Partitions query-phase builders for a **batch** supplier (one that enriches
   * details up front rather than per-product in {@link getProductData}). Runs a
   * three-way split: **ignored** products are dropped from both results;
   * **cache hits** (found in the product-detail cache by their stamped
   * identity) are hydrated in place via `setData` and kept in `survivors` but
   * excluded from `misses`; everything else is a **miss**, kept in both. The
   * caller enriches only `misses`, then caches them, and returns `survivors`.
   *
   * Skips the cache lookup entirely when {@link skipProductDetailCache} is true
   * (pure-search suppliers), so those still drop ignored products but treat
   * every survivor as needing no enrichment.
   *
   * @param products - The query-phase builders (each already `setCacheKey`-stamped)
   * @returns `{ survivors, misses }` — see above
   * @example
   * ```typescript
   * const { survivors, misses } = await this.partitionForBatch(builders);
   * await this.enrichVariants(misses);
   * await this.cacheProductBuilders(misses);
   * return survivors;
   * ```
   * @source
   */
  protected async partitionForBatch(
    products: ProductBuilder<T>[],
  ): Promise<{ survivors: ProductBuilder<T>[]; misses: ProductBuilder<T>[] }> {
    const survivors: ProductBuilder<T>[] = [];
    const misses: ProductBuilder<T>[] = [];
    for (const product of products) {
      if (this.isExcluded(product)) {
        continue;
      }
      survivors.push(product);
      if (this.skipProductDetailCache) {
        continue;
      }
      const key = this.productIdentityKey(product);
      const cached = key ? await this.cache.getCachedProductData(key) : undefined;
      if (isCachedProductData<T>(cached)) {
        product.setData(cached);
      } else {
        misses.push(product);
      }
    }
    return { survivors, misses };
  }

  /**
   * Writes each enriched builder to the product-detail cache under its stamped
   * identity key. No-ops for suppliers with {@link skipProductDetailCache} true,
   * for aborted searches, and for builders {@link shouldCacheProductData}
   * rejects (e.g. a fetch that hit a `noCacheStatusCode`). Used by batch
   * suppliers after enriching their `misses`.
   *
   * @param products - The enriched builders to persist
   * @returns A promise that resolves once all writes complete
   * @example
   * ```typescript
   * await this.cacheProductBuilders(misses);
   * ```
   * @source
   */
  protected async cacheProductBuilders(products: ProductBuilder<T>[]): Promise<void> {
    if (this.skipProductDetailCache || this.controller.signal.aborted) {
      return;
    }
    await Promise.all(
      products.map(async (product) => {
        const key = this.productIdentityKey(product);
        if (key && this.shouldCacheProductData(product)) {
          await this.cache.cacheProductData(key, product.dump());
        }
      }),
    );
  }

  /**
   * Takes in either a relative or absolute URL and returns an absolute URL. This is useful for when you aren't
   * sure if the link (retrieved from parsed text, a setting, an element, an anchor value, etc) is absolute or
   * not. Using relative links will result in http://chrome-extension://... being added to the link.
   *
   * @param path - URL object or string
   * @param params - The parameters to add to the URL.
   * @param host - The host to use for overrides (eg: needing to call a different host for an API)
   * @returns absolute URL
   * @example
   * ```typescript
   * this.href('/some/path')
   * // https://supplier_base_url.com/some/path
   *
   * this.href('https://supplier_base_url.com/some/path', null, 'another_host.com')
   * // https://another_host.com/some/path
   *
   * this.href('/some/path', { a: 'b', c: 'd' }, 'another_host.com')
   * // http://another_host.com/some/path?a=b&c=d
   *
   * this.href('https://supplier_base_url.com/some/path')
   * // https://supplier_base_url.com/some/path
   *
   * this.href(new URL('https://supplier_base_url.com/some/path'))
   * // https://supplier_base_url.com/some/path
   *
   * this.href('/some/path', { a: 'b', c: 'd' })
   * // https://supplier_base_url.com/some/path?a=b&c=d
   *
   * this.href('https://supplier_base_url.com/some/path', new URLSearchParams({ a: 'b', c: 'd' }))
   * // https://supplier_base_url.com/some/path?a=b&c=d
   * ```
   * @source
   */
  protected href(path: string | URL, params?: Maybe<RequestParams>, host?: string): string {
    const href = new URL(path, this.baseURL);

    if (host) {
      href.host = host;
    }

    if (params && Object.keys(params).length > 0) {
      href.search = this.buildSearchParams(params).toString();
    }

    return String(href);
  }

  /**
   * Recursively serializes an object into `URLSearchParams`, encoding nested
   * objects with bracket notation (`parent[child]=value`). Fixes the case that
   * `new URLSearchParams(obj)` mishandles — it stringifies a nested object to
   * `"[object Object]"` — so a params object with nested filters serializes
   * correctly. Primitive values (and arrays, which serialize comma-joined like
   * `URLSearchParams` does) are appended directly.
   *
   * @param obj - The params object to serialize
   * @param params - The `URLSearchParams` to append into (defaults to a fresh instance)
   * @param prefix - The key prefix used while recursing into nested objects
   * @returns The populated `URLSearchParams`
   * @example
   * ```typescript
   * this.buildSearchParams({ q: "acid", filter: { size: "500g" } }).toString();
   * // "q=acid&filter%5Bsize%5D=500g"  (i.e. filter[size]=500g)
   * ```
   * @source
   */
  protected buildSearchParams(
    obj: Record<string, unknown>,
    params: URLSearchParams = new URLSearchParams(),
    prefix: string = '',
  ): URLSearchParams {
    for (const [key, value] of Object.entries(obj)) {
      // Bracket-nest the key as depth grows: parent[child][grandchild]...
      const formKey = prefix ? `${prefix}[${key}]` : key;
      if (isPopulatedObject(value)) {
        this.buildSearchParams(value, params, formKey);
      } else {
        params.append(formKey, String(value));
      }
    }
    return params;
  }

  /**
   * Retrieves detailed product data for a given product builder.
   * Handles caching of product data and fetches fresh data if not cached.
   *
   * @param product - The ProductBuilder instance to get data for
   * @returns Promise resolving to the updated ProductBuilder or void if fetch fails
   *
   * @example
   * ```typescript
   * const builder = new ProductBuilder<Product>(this.baseURL);
   * builder.setBasicInfo("Acetone", "/products/acetone", "ChemSupplier");
   *
   * const updatedBuilder = await supplier.getProductData(builder);
   * if (updatedBuilder) {
   *   const product = await updatedBuilder.build();
   *   console.log("Product details:", product);
   * }
   * ```
   * @source
   */
  protected async getProductData(product: ProductBuilder<T>): Promise<ProductBuilder<T> | void> {
    const url = product.get('url');
    if (typeof url !== 'string') {
      this.logger.error('[SupplierBase > getProductData] Invalid URL in product', { url });
      return undefined;
    }
    // Skip products the user has ignored (matched by identity key).
    if (this.isExcluded(product)) {
      this.logger.debug('[SupplierBase > getProductData] Skipping excluded product', {
        url,
        supplierName: this.supplierName,
      });
      return undefined;
    }
    // Key the product-detail cache by the supplier's stable identity, stamped on
    // the builder at parse time. Absent only if a supplier failed to stamp one,
    // in which case this product simply isn't cached.
    const cacheKey = this.productIdentityKey(product);
    this.logger.debug('[SupplierBase > getProductData] Product detail cache key', {
      cacheKey,
      url,
    });
    try {
      if (!this.skipProductDetailCache && cacheKey) {
        const cachedData = await this.cache.getCachedProductData(cacheKey);
        if (isCachedProductData<T>(cachedData)) {
          product.setData(cachedData);
          return product;
        }
      }
      // Cache miss (or caching skipped): run setup (memoized) so any state
      // subclasses rely on is ready before the fetcher reads it, then fetch.
      await this.ensureSetup();
      let resultBuilder: ProductBuilder<T> | void = undefined;
      try {
        resultBuilder = await this.getProductDataWithCache(product, this.getProductData);
      } catch (error: unknown) {
        this.handleProductError(error, 'Error in product detail fetcher');
        return undefined;
      }
      // Don't cache data gathered after the search was aborted (e.g. supplierSearchTimeBudgetSec): the
      // enrichment fetch was cancelled, so the result is incomplete — let a later search retry it.
      if (
        resultBuilder &&
        cacheKey &&
        !this.skipProductDetailCache &&
        !this.controller.signal.aborted &&
        this.shouldCacheProductData(resultBuilder)
      ) {
        await this.cache.cacheProductData(cacheKey, resultBuilder.dump());
      }
      return resultBuilder;
    } catch (error: unknown) {
      this.handleProductError(error, 'Error reading product data');
      return undefined;
    }
  }

  /**
   * Retrieves product data with caching support.
   * Similar to getProductData but allows for additional parameters to be included in the cache key.
   *
   * @param product - The ProductBuilder instance to get data for
   * @param fetcher - The function to use for fetching product data
   * @returns Promise resolving to the updated ProductBuilder or void if fetch fails
   *
   * @example
   * ```typescript
   * const builder = new ProductBuilder<Product>(this.baseURL);
   * builder.setBasicInfo("Acetone", "/products/acetone", "ChemSupplier");
   *
   * const updatedBuilder = await supplier.getProductDataWithCache(
   *   builder,
   *   async (b) => {
   *     // Custom fetching logic
   *     return b;
   *   },
   * );
   * ```
   * @source
   */
  protected async getProductDataWithCache(
    product: ProductBuilder<T>,
    fetcher: (builder: ProductBuilder<T>) => Promise<ProductBuilder<T> | void>,
  ): Promise<ProductBuilder<T> | void> {
    const url = product.get('url');
    if (typeof url !== 'string') {
      this.logger.error('[SupplierBase > getProductDataWithCache] Invalid URL in product', {
        url,
      });
      return undefined;
    }
    // Skip products the user has ignored (matched by identity key).
    if (this.isExcluded(product)) {
      this.logger.debug('[SupplierBase > getProductDataWithCache] Skipping excluded product', {
        url,
        supplierName: this.supplierName,
      });
      return undefined;
    }

    // Key by the supplier's stable identity, stamped on the builder at parse
    // time. Absent only if a supplier failed to stamp one, in which case this
    // product simply isn't cached.
    const cacheKey = this.productIdentityKey(product);
    this.logger.debug('[SupplierBase > getProductDataWithCache] Product detail cache key', {
      cacheKey,
      url,
    });
    try {
      if (!this.skipProductDetailCache && cacheKey) {
        const cachedData = await this.cache.getCachedProductData(cacheKey);
        if (isCachedProductData<T>(cachedData)) {
          product.setData(cachedData);
          return product;
        }
      }
      // Cache miss (or caching skipped): run setup (memoized) so any state
      // subclasses rely on is ready before the fetcher reads it, then fetch.
      await this.ensureSetup();
      let resultBuilder: ProductBuilder<T> | void = undefined;
      try {
        resultBuilder = await fetcher(product);
      } catch (error: unknown) {
        this.handleProductError(error, 'Error in product detail fetcher');
        return undefined;
      }
      if (resultBuilder) {
        emitSupplierEvent(SUPPLIER_EVENT.PRODUCT_FETCHED, { supplier: this.supplierName });
        // Skip caching when the search was aborted (e.g. supplierSearchTimeBudgetSec) — the enrichment
        // fetch was cancelled, so the data is incomplete and a later search should retry it.
        if (
          cacheKey &&
          !this.skipProductDetailCache &&
          !this.controller.signal.aborted &&
          this.shouldCacheProductData(resultBuilder)
        ) {
          await this.cache.cacheProductData(cacheKey, resultBuilder.dump());
        }
      }
      return resultBuilder;
    } catch (error: unknown) {
      this.handleProductError(error, 'Error reading product data');
      return undefined;
    }
  }

  /**
   * The key under which a product's detail-fetch failures are recorded/looked up: its permalink
   * if set, otherwise its processing URL. Subclasses that fetch supplemental data should record
   * failures under this same key so {@link shouldCacheProductData} can match them.
   *
   * @param product - The product builder
   * @returns The fetch key, or undefined when neither permalink nor url is a string
   * @example
   * ```typescript
   * this.productFetchKey(builder); // "https://www.aladdinsci.com/us_en/x.html"
   * ```
   * @source
   */
  protected productFetchKey(product: ProductBuilder<T>): string | undefined {
    const key = product.get('permalink') ?? product.get('url');
    return typeof key === 'string' ? key : undefined;
  }

  /**
   * Records the HTTP status of a failed product-detail fetch so {@link shouldCacheProductData}
   * can skip caching it. Non-HTTP failures (no status) are not recorded.
   *
   * @param key - The product fetch key (see {@link productFetchKey})
   * @param httpStatus - The HTTP status of the failure, if it was a `SupplierHttpError`
   * @returns void
   * @example
   * ```typescript
   * this.recordFetchFailure(permalink, 429);
   * ```
   * @source
   */
  protected recordFetchFailure(key: string, httpStatus?: number): void {
    if (typeof httpStatus === 'number') {
      this.failedFetchStatuses.set(key, httpStatus);
    }
  }

  /**
   * Decides whether a freshly-fetched product's detail data should be written to the cache.
   * Skips caching when the product's last detail fetch failed with a {@link noCacheStatusCodes}
   * status (default 429), so a later search retries it instead of serving the incomplete cached
   * entry. The product is still listed regardless.
   *
   * @param product - The product builder about to be cached
   * @returns True to cache the product data, false to skip caching it
   * @example
   * ```typescript
   * this.shouldCacheProductData(builder); // false when the detail fetch hit a 429
   * ```
   * @source
   */
  protected shouldCacheProductData(product: ProductBuilder<T>): boolean {
    const key = this.productFetchKey(product);
    if (key === undefined) {
      return true;
    }
    const failedStatus = this.failedFetchStatuses.get(key);
    return failedStatus === undefined || !this.noCacheStatusCodes.includes(failedStatus);
  }

  /**
   * Groups variants of a product by their title
   * @param data - Array of product listings from search results
   * @returns Array of product listings with grouped variants
   * @todo Create a generic method for this, the same method is used in
   *       Synthetika and could be of use with LoudWolf.
   * @example
   * ```typescript
   * const results = await this.queryProducts("sodium chloride");
   * const grouped = this.groupVariants(results);
   * // grouped is an array of product listings with grouped variants
   * ```
   * @source
   */
  protected groupVariants<R>(data: R[]): R[] {
    const variants: GroupedItem<R>[] = data
      .map((item) => {
        const title = this.titleSelector(item);
        if (!title) {
          this.logger.error('No title found in product', { item });
          return undefined;
        }
        const groupId = stripQuantityFromString(title.replace(/(?<=\d{1,3})\s(?=\d{3})/g, ''));
        const groupIdWithoutSpaces = groupId.replace(/[\s-]/g, '');
        return { ...item, groupId: groupIdWithoutSpaces };
      })
      .filter((item): item is GroupedItem<R> => item !== undefined);

    const products = Object.groupBy(variants, (item) => item.groupId);

    return Object.values(products)
      .filter((product): product is GroupedItem<R>[] => product !== undefined)
      .map((product) => {
        const main = product.splice(0, 1)[0];
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { groupId, ...newObject } = main;
        // R is unconstrained, so TS widens newObject.variants to
        // R["variants"] & (R[] | undefined), which it cannot prove product
        // (GroupedItem<R>[]) satisfies; assert to the destructured property type.
        newObject.variants = product as typeof newObject.variants;

        return newObject;
      })
      .filter((item): item is GroupedItem<R> => item !== undefined);
  }

  /**
   * Runs an HTTP request from the extension's background service worker instead of this
   * (page) context, sidestepping the CORS restrictions that apply to extension pages.
   * The target host must be granted in the manifest `host_permissions`. Returns a real
   * {@link Response} (text/JSON bodies only). Independent of {@link fetch} — it does not
   * share the request counter, hard limit, or WAF retry logic. Resolves for any HTTP status, so
   * check `response.ok`, or use {@link backgroundFetchOk} when an error status is a failure.
   *
   * @param url - The absolute URL to request.
   * @param init - Optional serializable request options (method, headers, body, etc.).
   * @returns A `Response` reconstructed from the worker's reply.
   * @example
   * ```typescript
   * // Inside a supplier method, e.g. scraping an asset blocked by page CORS:
   * const homepage = await this.backgroundFetch("https://chemsavers.com/");
   * const html = await homepage.text();
   *
   * const search = await this.backgroundFetch("https://api.example.com/search", {
   *   method: "POST",
   *   headers: { "content-type": "application/json" },
   *   body: JSON.stringify({ q: "acid" }),
   * });
   * const results = search.ok ? await search.json() : undefined;
   * ```
   * @source
   */
  protected async backgroundFetch(url: string, init?: BackgroundFetchInit): Promise<Response> {
    if (this.haltError !== undefined) {
      throw this.haltError;
    }
    this.logger.debug(`Background fetching: ${url}`);
    try {
      const response = await backgroundFetch(url, init);
      this.clearNetworkStrikes();
      return response;
    } catch (error: unknown) {
      throw this.noteBackgroundError(error, url, init);
    }
  }

  /**
   * Like {@link backgroundFetch}, but an error status is thrown as the matching `SupplierError`
   * and counts toward halting this supplier, as it does for {@link fetch}. Use it when anything
   * but a 2xx means the request failed; use {@link backgroundFetch} to probe for a resource.
   * @param url - The absolute URL to request.
   * @param init - Optional serializable request options (method, headers, body, etc.).
   * @returns The successful response
   * @throws SupplierError when the request fails or is answered with an error status
   * @example
   * ```typescript
   * const response = await this.backgroundFetchOk('https://unitednuclear.com/index.php');
   * const html = await response.text();
   * // A 429 throws SupplierRateLimitError, a Cloudflare bot check SupplierChallengeError
   * ```
   * @source
   */
  protected async backgroundFetchOk(url: string, init?: BackgroundFetchInit): Promise<Response> {
    const response = await this.backgroundFetch(url, init);
    if (!response.ok) {
      throw this.noteBackgroundError(await httpErrorFromResponse(response), url, init);
    }
    return response;
  }

  /**
   * Prepares a failed background request's error for throwing: converts and refines it, then
   * counts it toward this search's tally, the throttling summary and halting the supplier.
   * @param error - What the request threw, or the error built from its response
   * @param url - The URL that was requested
   * @param init - The options it was requested with
   * @returns The `SupplierError` to throw
   * @example
   * ```typescript
   * throw this.noteBackgroundError(new HttpError(522, ''), 'https://shop.example/');
   * // SupplierUnavailableError, and no more requests are sent this search
   * ```
   * @source
   */
  private noteBackgroundError(
    error: unknown,
    url: string,
    init?: BackgroundFetchInit,
  ): SupplierError {
    const context = { ...this.errorContext(), url, method: init?.method ?? 'GET' };
    const supplierError = this.countError(
      this.refineError(toSupplierError(error, context, 'request')),
    );
    if (supplierError instanceof SupplierRateLimitError) {
      this.noteRateLimited(supplierError);
    }
    this.noteHaltStrike(supplierError);
    return supplierError;
  }

  /**
   * Forgets earlier network failures and timeouts once the supplier answers, since those only
   * halt it when they are unbroken.
   * @example
   * ```typescript
   * const response = await backgroundFetch(url);
   * this.clearNetworkStrikes();
   * ```
   * @source
   */
  private clearNetworkStrikes(): void {
    this.haltStrikes[SUPPLIER_ERROR_CODE.NETWORK] = 0;
    this.haltStrikes[SUPPLIER_ERROR_CODE.TIMEOUT] = 0;
  }

  /**
   * Internal fetch method with request counting and decorator.
   * Tracks request count and enforces hard limits on HTTP requests.
   *
   * @param args - Arguments to pass to fetchDecorator (usually a Request or URL and options)
   * @returns The response from the fetchDecorator
   * @throws SupplierRequestLimitError if request count exceeds hard limit
   * @throws SupplierError for any failed request, with this supplier's context attached. Once
   * requests are stopped for this search (see `noteHaltStrike`), the error that stopped
   * them, without a request being made
   *
   * @example
   * ```typescript
   * // Example usage inside a subclass:
   * const response = await this.fetch(new Request('https://example.com'));
   * if (response.ok) {
   *   const data = await response.json();
   *   console.log(data);
   * }
   * ```
   *
   * @example
   * ```typescript
   * // With custom request options
   * const response = await this.fetch(
   *   new Request('https://example.com', {
   *     headers: { 'Accept': 'application/json' }
   *   })
   * );
   * ```
   * @source
   */
  protected async fetch(
    ...args: Parameters<typeof fetchDecorator>
  ): Promise<FetchDecoratorResponse> {
    const [input, init] = args;
    // Stopped for this search (see noteHaltStrike): fail the same way without a request.
    if (this.haltError !== undefined) {
      throw this.haltError;
    }
    this.logger.debug(`Fetching: ${input}`);
    const context: SupplierErrorContext = {
      ...this.errorContext(),
      url: input instanceof Request ? input.url : String(input),
      method: init?.method ?? (input instanceof Request ? input.method : 'GET'),
    };

    // One initial attempt plus up to `challengeRetryLimit` retries. A 403 from
    // a WAF cookie handshake plants a cookie on the first hit (stored because
    // credentials:"include"); the retry sends it back and usually passes.
    const maxAttempts = 1 + Math.max(0, this.challengeRetryLimit);

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      // Each attempt is a real network request, so it counts toward the hard
      // limit. For non-retrying suppliers (maxAttempts === 1) this is
      // identical to the previous single increment.
      this.requestCount++;
      if (this.requestCount > this.httpRequestHardLimit) {
        emitSupplierEvent(SUPPLIER_EVENT.REQUEST_FAILED, { supplier: this.supplierName });
        this.tally.requestsFailed++;
        throw this.countError(
          new SupplierRequestLimitError(
            `Request count exceeded hard limit of ${this.httpRequestHardLimit}`,
            context,
          ),
        );
      }

      try {
        const response = await fetchDecorator(...args);
        this.logger.debug(`Response Status: ${response.status}`);
        this.logger.debug('Computed response request hash', { requestHash: response.requestHash });
        if (typeof response.data === 'string' && response.data?.length === 0) {
          throw new SupplierEmptyResponseError('Response body is empty', {
            status: response.status,
            responseSize: 0,
          });
        }
        emitSupplierEvent(SUPPLIER_EVENT.REQUEST_SUCCEEDED, { supplier: this.supplierName });
        this.tally.requestsSucceeded++;
        this.clearNetworkStrikes();
        return response;
      } catch (thrown: unknown) {
        const error = this.refineError(toSupplierError(thrown, context, 'request'));
        if (this.shouldRetryChallenge(error) && attempt < maxAttempts) {
          this.logger.warn('Retrying after 403 (WAF cookie handshake)', {
            attempt,
            maxAttempts,
            input,
          });
          await sleep(this.challengeRetryDelayMs);
          continue;
        }
        // Only the attempt that ends the request counts; a retried 403 is a normal handshake.
        this.countError(error);
        emitSupplierEvent(SUPPLIER_EVENT.REQUEST_FAILED, { supplier: this.supplierName });
        this.tally.requestsFailed++;
        this.noteHaltStrike(error);
        throw error;
      }
    }

    // Unreachable: the loop always returns on success or throws on the final
    // failed attempt. Present only to satisfy the return-type checker.
    throw new SupplierUnexpectedError('fetch: exhausted retries without resolving', context);
  }

  /**
   * Whether a thrown fetch error is a retryable WAF cookie-handshake `403`.
   * Gated by `challengeRetryLimit` so only opted-in suppliers retry; we can't
   * inspect the `Set-Cookie` header (fetch-forbidden), so any `403` qualifies
   * once a supplier has opted in.
   * @param error - The error from the failed request
   * @returns `true` when the request should be retried
   * @source
   */
  private shouldRetryChallenge(error: SupplierError): boolean {
    return (
      this.challengeRetryLimit > 0 &&
      error instanceof SupplierHttpError &&
      error.status === HttpStatus.FORBIDDEN
    );
  }
}
