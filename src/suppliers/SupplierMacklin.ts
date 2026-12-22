import {
  assertExpected,
  assertNotEmptyResponse,
  assertProductAvailable,
  assertResponseFormat,
  SupplierAuthError,
  SupplierError,
  SupplierResponseError,
} from '@/helpers/supplierErrors';
import { AVAILABILITY } from '@/constants/common';
import { CURRENCY_SYMBOL_MAP } from '@/constants/currency';
import { HttpStatus } from '@/constants/httpStatus';
import type { ProductLookup, ProductRef } from '@/helpers/productRef';
import { parseQuantity } from '@/helpers/quantity';
import { mapDefined } from '@/helpers/utils';
import { ProductBuilder } from '@/utils/ProductBuilder';
import { isMinimalProduct } from '@/utils/typeGuards/common';
import { md5 } from 'js-md5';
import { getErrorMessage } from '@/helpers/exceptions';
import { SupplierBase } from './SupplierBase';
import * as v from 'valibot';

/**
 * Base response wrapper for all Macklin API responses.
 * All API endpoints return data in this format, with a status code,
 * message, and typed data payload.
 *
 * @example
 * ```json
 * {
 *   "code": 200,
 *   "message": "success",
 *   "data": { ... }
 * }
 * ```
 */
export interface MacklinApiResponse<T = unknown> {
  /** HTTP status code returned by the API */
  code: number;
  /** Status message or error description */
  message: string;
  /** Typed response data */
  data: T;
}

/**
 * Response from the timestamp endpoint used for request signing.
 * This timestamp is critical for API authentication and must be
 * synchronized with the server.
 */
export interface TimestampResponse {
  /** Server timestamp in Unix epoch seconds */
  timestamp: number;
}

/**
 * Local storage structure for timestamp synchronization.
 * Stores both server and client timestamps to detect drift
 * and trigger resynchronization when needed.
 */
export interface TimestampStorage {
  /** Server timestamp in Unix epoch seconds */
  serverTm: number;
  /** Client timestamp in Unix epoch seconds */
  clientTm: number;
}

/**
 * Configuration options for making requests to the Macklin API.
 * Supports both GET and POST/PUT requests with optional headers,
 * URL parameters, and request body.
 */
export interface MacklinApiRequestOptions {
  /** Optional HTTP headers to include in the request */
  headers?: Partial<Record<string, string | number | boolean>>;
  /** URL parameters for GET requests or query parameters */
  params?: Record<string, string | number | boolean>;
  /** Request body for POST/PUT requests */
  body?: Record<string, unknown>;
  /** HTTP method to use (defaults to GET) */
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
}

/**
 * Successful API response with additional metadata.
 * Used internally to track response headers and status codes
 * for debugging and error handling.
 */
export interface MacklinApiSuccessResponse<T> {
  /** The typed response data */
  data: T;
  /** Response headers from the server */
  headers: Headers;
  /** HTTP status code */
  status: number;
}

/**
 * HTTP headers required for Macklin API requests.
 * All requests must include these headers for authentication
 * and request signing. The sign header is added automatically
 * by the client.
 */
export type MacklinRequestHeaders = HttpHeaders & {
  /** Server-synchronized timestamp */
  'X-Timestamp'?: string;
  /** User authentication token */
  'X-User-Token'?: string;
  /** Request language (e.g., "en", "zh") */
  'X-Language'?: string;
  /** Request signature generated from headers and params */
  sign?: string;
};

/**
 * Extended Error type for Macklin API errors.
 * Includes additional error metadata like error codes
 * and HTTP status codes for better error handling.
 */
export interface MacklinApiError extends Error {
  /** Macklin-specific error code */
  code?: number;
  /** HTTP status code if applicable */
  status?: number;
  /** Additional error details or context */
  details?: unknown;
}

/**
 * Represents a Macklin product in the search results.
 * Products are indexed by their CAS number, with each CAS number
 * potentially having multiple variants (e.g., different purities,
 * packaging sizes, etc.).
 *
 * @example
 * ```json
 * {
 *   "16903-61-0": [
 *     {
 *       "item_code": "B803083",
 *       "item_en_name": "Bis(triphenylphosphine)copper(I) borohydride",
 *       ...
 *     }
 *   ]
 * }
 * ```
 */
export interface MacklinProduct {
  /** Map of CAS numbers to arrays of product variants */
  [cas: string]: MacklinProductVariant[];
}

/**
 * Represents a single variant of a Macklin product.
 * Contains detailed information about a specific product variant,
 * including chemical properties, specifications, and identifiers.
 */
export interface MacklinProductVariant {
  /** CAS registry number for the chemical */
  chem_cas: CAS<string>;
  /** Unique product code used in URLs and API calls */
  item_code: string;
  /** MDL number for the chemical */
  chem_mdl: string;
  /** Toxicity indicator (0 or 1) */
  chem_if_toxic: number;
  /** English version of product specification */
  item_en_specification: string;
  /** SMILES notation for the chemical structure */
  smile_code: string;
  /** Chinese name of the product */
  item_cn_name: string;
  /** Unique product identifier */
  item_id: number;
  /** Molecular formula with HTML subscripts */
  chem_mf: string;
  /** Chemical registration number (may be null) */
  item_weihuaxuhao: string | null;
  /** Product specification (e.g., purity) */
  item_specification: string;
  /** Biological indicator (0 or 1) */
  item_if_bio: number;
  /** Transport restrictions indicator */
  item_transport: number;
  /** Chemical identifier */
  chem_id: number;
  /** Product ordering number */
  item_order: number;
  /** English name of the product */
  item_en_name: string;
  /** Safety level indicator */
  item_safe_level: number;
  /** Product image URL */
  item_upimg: string;
  /** Product category identifier */
  item_product_cate: number;
  /** Special indicator (0 or 1) */
  if_yj: number;
  /** CAS registry number (duplicate of chem_cas) */
  cas: CAS<string>;
}

/**
 * Detailed product information returned by the product details endpoint.
 * Contains comprehensive information about a specific product variant,
 * including pricing, stock levels across different warehouses, and
 * delivery information.
 */
export interface MacklinProductDetails {
  /** Unique product identifier */
  product_id: number;
  /** Product code used in URLs and API calls */
  product_code: string;
  /** Base price of the product */
  product_price: string;
  /** Unit of measurement (e.g., "g", "kg") */
  product_unit: string;
  /** Stock that is currently locked/reserved */
  product_locked_stock: string;
  /** Estimated delivery time in days */
  product_delivery_days: number;
  /** Stock level at Shanghai warehouse */
  product_stock_sh: string;
  /** Stock level at Shandong warehouse */
  product_stock_sd: string;
  /** Stock level at Nanjing warehouse */
  product_stock_nf: string;
  /** Stock level at Chongqing warehouse */
  product_stock_cq: string;
  /** Stock level at Wuhan warehouse */
  product_stock_wh: string;
  /** Stock level at Harbin warehouse */
  product_stock_hb: string;
  /** Production status indicator */
  product_if_production: number;
  /** Total available stock */
  product_stock: string;
  /** Product weight */
  product_weight: string;
  /** Packaging information */
  product_pack: string;
  /** Product category identifier */
  product_cate: number;
  /** Item identifier (links to MacklinProductVariant) */
  item_id: number;
  /** Item code (links to MacklinProductVariant) */
  item_code: string;
  /** Safety level indicator */
  item_safe_level: number;
  /** Transport restrictions indicator */
  item_transport: number;
  /** Biological indicator */
  item_if_bio: number;
  /** Product category identifier */
  item_product_cate: number;
  /** Sales status indicator */
  item_if_sell: number;
  /** CAS registry number */
  chem_cas: CAS<string>;
  /** Stock status indicator */
  item_if_stock: number;
  /** Maximum package size */
  item_max_package: string;
  /** Package customization indicator */
  item_can_pack: number;
  /** Standard delivery time in days */
  item_delivery_days: number;
  /** Chinese name of the product */
  item_cn_name: string;
  /** English name of the product */
  item_en_name: string;
  /** Chemical registration number */
  item_weihuaxuhao: string | null;
  /** Product specification */
  item_specification: string;
  /** English version of specification */
  item_en_specification: string;
  /** Storage level indicator */
  item_storage_level: number;
  /** Rare item indicator */
  item_if_rare: string | null;
  /** Future discount percentage */
  futures_discount: number;
  /** Current sale price if on discount */
  product_sales_price: string;
  /** Discount rate percentage */
  discount_rate: number;
  /** Voucher price if applicable */
  voucher_price: string;
  /** Sales status indicator */
  if_sales: number;
  /** Real-time stock indicator */
  sr_if_real: string;
  /** Customer discount percentage */
  sr_cus_discount: number;
  /** Special price */
  product_sr_price: number;
  /** Actual delivery time in days */
  delivery_days: number;
  /** Item availability indicator */
  have_in_item: number;
  /** Delivery information and restrictions */
  delivery_desc: string;
  /** Pre-delivery information */
  pre_delivery_desc: string;
  /** Formatted delivery description for display */
  delivery_desc_show: string;
}

/**
 * Search results wrapper containing a list of products and total count.
 * The list property is generic to support different product representations
 * (e.g., MacklinProduct for search results, MacklinProductDetails for
 * detailed product information).
 */
export interface MacklinSearchResult<T> {
  /** The list of products, type depends on the endpoint */
  list: T;
  /** Total number of products matching the search */
  total: number;
}

export type MacklinSearchResultProducts = MacklinSearchResult<MacklinProduct>;

export type MacklinProductDetailsResponse = MacklinSearchResult<MacklinProductDetails[]>;

/**
 * `data` payload of the MSDS search endpoint
 * (`/api/msds/search?keyword=<item_code>`), as returned by `request<T>` after
 * it unwraps the `{ code, message, data }` envelope. Only the `code: 200`
 * response carries `data.url`; error responses (e.g. code 1104 "MSDS
 * temporarily does not exist", code 201 "please enter a valid item number")
 * return `data: []`, which lacks `url`.
 *
 * @example
 * ```json
 * { "url": "https://www.macklin.cn/pdf/msds/download?lang=en&id=23884&item_id=819228" }
 * ```
 */
export interface MacklinMsdsSearchResponse {
  /** SDS document location (present only on a `200` response). */
  url: string;
}

/**
 * Item-level data from the product info endpoint (`POST /api/product/info`).
 * Carries chemistry/physical fields not present in the search results, most
 * notably the molecular weight (`chem_mw`). Only the fields currently
 * consumed are typed; the payload includes many more.
 */
export interface MacklinProductInfoItem {
  /** Unique item identifier */
  item_id: number;
  /** Product code used in URLs and API calls */
  item_code: string;
  /** CAS registry number */
  chem_cas: CAS<string>;
  /** Molecular formula (with HTML subscripts) */
  chem_mf: string;
  /** Molecular weight, e.g. "252.13" */
  chem_mw: string;
  /** MDL number, e.g. "MFCD00040346" */
  chem_mdl: string;
  /** Storage conditions, e.g. "2-8°C" */
  item_storage: string;
  /** English product name */
  item_en_name: string;
}

/**
 * `data` payload of the product info endpoint (`POST /api/product/info`,
 * body `{ item_code }`). `request<T>` unwraps the envelope and returns this.
 */
export interface MacklinProductInfo {
  /** The item-level chemistry/physical data. */
  item: MacklinProductInfoItem;
  /** Bulk packaging products (unused; often empty). */

  bulk_product: unknown[];
}

/**
 * Macklin API paths used by the supplier module, relative to its API host.
 * @category Typeguards
 * @example
 * ```ts
 * ApiEndpoints.SEARCH; // "/api/item/search"
 * ```
 * @source
 */
export enum ApiEndpoints {
  TIMESTAMP = '/api/timestamp',
  SEARCH = '/api/item/search',
  USER_INFO = '/api/user/info',
  FRUIT_HEAD = '/api/fruit/head',
  FAVOURITE_ADD = '/api/favourite/add',
  FRUIT_ADD = '/api/fruit/add',
  QUICK_BUY = '/api/quick/buy',
}

/**
 * Macklin API paths that only respond to an authenticated session. Kept apart
 * from {@link ApiEndpoints} so callers can tell which requests need credentials.
 * @category Typeguards
 * @example
 * ```ts
 * AuthRequiredEndpoints.ORDER_LIST; // "/api/center/order_list"
 * ```
 * @source
 */
export enum AuthRequiredEndpoints {
  ORDER_LIST = '/api/center/order_list',
  EXPRESS = '/api/center/express',
  PREPAY = '/api/center/prepay',
  COUPON = '/api/center/coupon',
  ADDRESS_LIST = '/api/address/list',
  FRUIT_ORDER = '/api/fruit/order',
}

const timestampResponseSchema = v.object({
  timestamp: v.number(),
});

/**
 * Type guard to validate if data matches the Macklin timestamp response structure.
 * The timestamp endpoint returns the server's current Unix timestamp.
 *
 * @category Typeguards
 * @param data - The response data to validate
 * @returns Type predicate indicating if the data is a valid TimestampResponse
 * @example
 * ```typescript
 * const response = await fetch("/api/timestamp");
 * const data = await response.json();
 * if (isTimestampResponse(data.data)) {
 *   console.log("Server time:", data.data.timestamp);
 * }
 * ```
 * @source
 */
export function isTimestampResponse(data: unknown): data is TimestampResponse {
  return v.safeParse(timestampResponseSchema, data).success;
}

const macklinApiResponseSchema = v.object({
  code: v.number(),
  message: v.string(),
  data: v.custom((val) => val !== undefined),
});

/**
 * Validates if a response matches the Macklin API response format.
 * All API responses must have a code, message, and data field.
 *
 * @category Typeguards
 * @param data - The response to validate
 * @returns True if the response matches the MacklinApiResponse format
 * @example
 * ```ts
 * const response = await fetch('/api/item/search');
 * if (isMacklinApiResponse(response)) {
 *   // TypeScript now knows response has code, message, and data
 *   console.log(response.data);
 * }
 * ```
 * @source
 */
export function isMacklinApiResponse<T>(data: unknown): data is MacklinApiResponse<T> {
  return v.safeParse(macklinApiResponseSchema, data).success;
}

const macklinMsdsSearchResponseSchema = v.object({
  url: v.string(),
});

/**
 * Validates the unwrapped `data` payload of a successful MSDS search. `request`
 * strips the `{ code, message, data }` envelope, so a success yields `{ url }`
 * while error responses yield `[]`, which fails the `{ url }` shape — a positive
 * result therefore means an SDS URL is present.
 *
 * @category Typeguards
 * @param data - The unwrapped response data to validate
 * @returns Type predicate indicating the data is a successful MacklinMsdsSearchResponse
 * @example
 * ```ts
 * const data = await this.request("/api/msds/search", { params: { keyword } });
 * if (isMacklinMsdsSearchResponse(data)) {
 *   console.log(data.url);
 * }
 * ```
 * @source
 */
export function isMacklinMsdsSearchResponse(data: unknown): data is MacklinMsdsSearchResponse {
  return v.safeParse(macklinMsdsSearchResponseSchema, data).success;
}

const macklinProductInfoSchema = v.object({
  item: v.object({ chem_mw: v.string() }),
});

/**
 * Validates the `data` payload of the product info endpoint
 * (`POST /api/product/info`). Confirms `item.chem_mw` (the molecular weight) is
 * present so callers can safely read the chemistry fields.
 *
 * @category Typeguards
 * @param data - The unwrapped response data to validate
 * @returns Type predicate indicating the data is a valid MacklinProductInfo
 * @example
 * ```ts
 * const data = await this.request("/api/product/info", { method: "POST", body: { item_code } });
 * if (isMacklinProductInfo(data)) {
 *   builder.setMoleweight(data.item.chem_mw);
 * }
 * ```
 * @source
 */
export function isMacklinProductInfo(data: unknown): data is MacklinProductInfo {
  return v.safeParse(macklinProductInfoSchema, data).success;
}

/**
 * Validates if a URL requires authentication.
 * These endpoints require a valid user token in the X-User-Token header.
 *
 * @category Typeguards
 * @param url - The API endpoint URL to check
 * @returns True if the endpoint requires authentication
 * @example
 * ```ts
 * if (isAuthRequiredEndpoint('/api/center/order_list')) {
 *   // Add authentication headers
 * }
 * ```
 * @source
 */
export function isAuthRequiredEndpoint(url: string): boolean {
  // TS narrows enum-value arrays to the enum union; widen to string[] so
  // .includes accepts an arbitrary string argument.
  return (Object.values(AuthRequiredEndpoints) as string[]).includes(url);
}

/**
 * Validates if a URL is an authentication check endpoint.
 * These endpoints are used to verify the user's authentication status
 * and will return a specific error code (1005) if authentication fails.
 *
 * @category Typeguards
 * @param url - The API endpoint URL to check
 * @returns True if the endpoint is used for auth checks
 * @example
 * ```typescript
 * if (isAuthCheckEndpoint("/api/user/info")) {
 *   // Handle potential 1005 auth failure response
 * }
 * ```
 * @source
 */
export function isAuthCheckEndpoint(url: string): boolean {
  // Widen the enum-value array to string[] so .includes accepts an
  // arbitrary string argument (the array element type is the enum union).
  return (
    [
      ApiEndpoints.USER_INFO,
      ApiEndpoints.FRUIT_HEAD,
      ApiEndpoints.FAVOURITE_ADD,
      ApiEndpoints.FRUIT_ADD,
    ] as string[]
  ).includes(url);
}

const macklinSearchResultSchema = v.object({
  list: v.custom<object>((val) => typeof val === 'object' && val !== null),
});

/**
 * Validates if data matches the Macklin search result format.
 * Search results contain a list of products and a total count.
 * The list property is generic to support different product types.
 *
 * @category Typeguards
 * @param data - The data to validate
 * @returns True if the data matches the search result format
 * @example
 * ```ts
 * const response = await fetch('/api/item/search');
 * if (isMacklinSearchResult(response.data)) {
 *   // TypeScript now knows response.data has list and total
 *   console.log(response.data.total);
 * }
 * ```
 * @source
 */
export function isMacklinSearchResult<T>(data: unknown): data is MacklinSearchResult<T> {
  return v.safeParse(macklinSearchResultSchema, data).success;
}

/**
 * Validates if data matches the Macklin product details response format.
 * Product details response contains a list of product details.
 *
 * @category Typeguards
 * @param data - The data to validate
 * @returns True if the data matches the product details response format
 * @example
 * ```typescript
 * const response = await fetch("/api/product/list?code=B803083");
 * const data = await response.json();
 * if (isMacklinProductDetailsResponse(data.data)) {
 *   console.log("Products:", data.data.list.length);
 * }
 * ```
 * @source
 */
export function isMacklinProductDetailsResponse(
  data: unknown,
): data is MacklinProductDetailsResponse {
  if (typeof data !== 'object' || data === null) return false;
  if (!('list' in data) || !Array.isArray(data.list)) return false;
  return data.list.every(isMacklinProductDetails);
}

const macklinProductDetailsSchema = v.object({
  item_id: v.number(),
  item_code: v.string(),
  product_id: v.number(),
  product_code: v.string(),
  product_price: v.string(),
  product_unit: v.string(),
  product_locked_stock: v.string(),
  product_pack: v.string(),
  item_en_name: v.string(),
  product_stock: v.string(),
  chem_cas: v.string(),
  delivery_desc_show: v.string(),
});

/**
 * Validates if data matches the Macklin product details format.
 * Product details contain comprehensive information about a specific
 * product variant, including pricing, stock, and delivery information.
 *
 * @category Typeguards
 * @param data - The data to validate
 * @returns True if the data matches the product details format
 * @example
 * ```ts
 * const details = await fetch('/api/product/list?code=B803083');
 * if (isMacklinProductDetails(details)) {
 *   // TypeScript now knows details has all product information
 *   console.log(details.product_price);
 * }
 * ```
 * @source
 */
export function isMacklinProductDetails(data: unknown): data is MacklinProductDetails {
  return v.safeParse(macklinProductDetailsSchema, data).success;
}

/**
 * Type guard for TimestampStorage objects stored in local state.
 * @category Typeguards
 * @param data - The value to check
 * @returns Whether the value is a valid TimestampStorage
 * @source
 */
export function isTimestampStorage(data: unknown): data is TimestampStorage {
  return (
    typeof data === 'object' &&
    data !== null &&
    'serverTm' in data &&
    typeof data.serverTm === 'number' &&
    'clientTm' in data &&
    typeof data.clientTm === 'number'
  );
}

/**
 * Macklin is a Chineese based chemical supply company. This module handles API requests with
 * custom authentication and request signing for every call.
 *
 * @remarks
 * Macklins client side code is very different from the other platforms.
 * Looking at the API structure and authentication pattern, this appears to be a
 * custom implementation rather than a standard ecommerce platform or CMS. The
 * `/api/timestamp` endpoint with the specific authentication flow (using device IDs,
 * custom signing with salt, and timestamp synchronization) is not a common pattern in
 * major platforms. The specific implementation (with `MklTmKey` in `localStorage`, the salt
 * `ndksyr9834@#$32ndsfu`, and the custom MD5-like transformation) suggests this is a
 * custom-built platform, likely Macklin's own ecommerce system, rather than a standard
 * off-the-shelf solution.
 *
 * ## Request Signature Generation Process
 *
 * The Macklin API requires a custom signature for each request to ensure authenticity.
 * The signature is generated through the following steps:
 *
 * Step 1: Header String Generation
 *    - Collect all non-empty, non-object header values (excluding Content-Type)
 *    - Sort headers alphabetically by key (case-insensitive)
 *    - Format as "key=value" pairs joined by "&"
 *    - Append "&salt=ndksyr9834\@#$32ndsfu"
 *    - Convert to lowercase
 *    - Hash using MD5
 *
 * Step 2: Parameter String Generation
 *    - For GET requests: Use URL parameters
 *    - For POST/PUT requests: Use request body
 *    - Sort parameters alphabetically by key (case-insensitive)
 *    - Format as "key=value" pairs joined by "&"
 *    - Append "&salt=ndksyr9834\@#$32ndsfu"
 *    - Convert to lowercase
 *    - Hash using MD5
 *
 * Step 3: Final Signature
 *    - Concatenate header hash and parameter hash
 *    - Result is used as the "sign" header value
 *
 * Step 4: Timestamp Handling
 *    - Each request includes a "timestampe" parameter
 *    - For first request: Uses current timestamp + random numbers
 *    - For subsequent requests: Uses current timestamp + digits from previous signature
 *    - Server timestamp is fetched every 800 seconds to maintain sync
 *
 * ## Storage units
 *
 * All persistent state lives in three keys the site keeps in `localStorage`
 * (mirrored here by the in-memory `localStorage` field). Each one feeds the
 * request headers below:
 *
 * - **`MklTmKey`** — the server/client clock sync, stored as
 *   `{ serverTm, clientTm }`. `serverTm` is the Unix timestamp returned by
 *   `GET /api/timestamp`; `clientTm` is the local clock (`Date.now() / 1000`)
 *   captured at the moment of that fetch. It is refetched when missing or older
 *   than `TIMESTAMP_REFRESH_THRESHOLD` (800 s). The `X-Timestamp` header is
 *   derived from it as `now + (serverTm - clientTm)`, so it tracks server time
 *   across the batched request phases without a `/api/timestamp` round-trip
 *   before every call. Written by `fetchServerTimestamp`, validated by
 *   `isTimestampStorage`.
 * - **`soleId`** — a stable per-browser device identifier: a random
 *   16-character string generated once (via `generateString`) and reused
 *   thereafter. Sent verbatim as the `X-Device-Id` header.
 * - **`MklUserToken`** — the logged-in user's session token. The site sets it on
 *   login and leaves it empty (`''`) for an anonymous session. Sent as the
 *   `X-User-Token` header. ChemPal only browses anonymously, so this is normally
 *   empty; the site itself attaches it only on the authenticated endpoints (see
 *   `AuthRequiredEndpoints`).
 *
 * ## Request headers
 *
 * - **`x-device-id`** — copied from the `soleId` storage key above.
 * - **`x-user-token`** — copied from the `MklUserToken` storage key above.
 * - **`x-timestamp`** — the current server time derived from `MklTmKey` above.
 * - **`sign`** — the per-request signature (`headerHash + paramHash`) built by
 *   the process described above. Recomputed for every call and stashed in
 *   `lastSignature` to seed the next request's `timestampe`.
 *
 * ## Request parameter
 *
 * - **`timestampe`** — a per-request nonce (the API's own spelling — not a typo
 *   to "fix"). Carried in the GET query string or the POST body. The first
 *   request uses `Date.now()` plus a small random offset; every later request
 *   uses `Date.now()` string-concatenated with the digits pulled from the
 *   previous signature (see `generateRequestTimestamp`). It must stay a string:
 *   the value is 40+ digits, so numeric addition would collapse it into
 *   scientific notation and the server would reject the signature.
 *
 * Known Macklin API response codes/messages:
 * Successful:
 * 200    "查询成功" ("Query successful")
 *        "成功" ("success")
 *        "Success"
 *        "success"
 *        "获取地区列表成功" ("Successfully retrieved list of regions")
 *        "200 ok!"
 * Error:
 * 201    "请输入正确的项目号！" ("Please enter the correct project number!")
 * 401    "The <field> field is required."
 * 504    "Signature expired"
 *        "Signature failed"
 *        "Signature invalid"
 * 1005   "Please login and try again"
 * 1114   "The product number does not exist, please enter the full product number!"
 * 1108   "If necessary, please contact customer service: 4006238666!" (failed call to specification endpoint)
 * 1202   ??
 * 3002   ??
 *
 * @category Suppliers
 * @example
 * ```ts
 * Headers: {
 *   "X-Agent": "web",
 *   "X-Timestamp": "1234567890"
 * }
 * Parameters: {
 *   "keyword": "test",
 *   "page": "1"
 * }
 *
 * // Header String: "x-agent=web&x-timestamp=1234567890&salt=ndksyr9834@#$32ndsfu"
 * // Param String: "keyword=test&page=1&salt=ndksyr9834@#$32ndsfu"
 * // Final Signature: headerHash + paramHash
 *
 * ```
 * @source
 */
export class SupplierMacklin extends SupplierBase<Product, Product> implements ISupplier {
  /** Name of supplier (for display purposes) */
  public static readonly supplierName: string = 'Macklin';

  /** Base URL for HTTP(s) requests */
  public static readonly baseURL: string = 'https://www.macklin.cn';

  /** The host of the Macklin API. */
  public static readonly apiURL: string = 'api.macklin.cn';

  /** Shipping scope for Macklin */
  public static readonly shipping: ShippingRange = 'worldwide';

  /** The country code of the supplier. */
  public static readonly country: CountryCode = 'CN';

  // The payment methods accepted by the supplier.
  public static readonly paymentMethods: PaymentMethod[] = ['mastercard', 'visa'];

  // Specific products can be refetched by id, so they can be watched for price drops.
  public static readonly supportsPriceAlerts: boolean = true;

  /** Override the type of queryResults to use our specific type */
  protected queryResults: Array<Product> = [];

  /** Used to keep track of how many requests have been made to the supplier. */
  protected httpRequstCount: number = 0;

  private readonly TIMESTAMP_REFRESH_THRESHOLD: number = 800;

  /** The salt used to sign requests. */

  private readonly SALT: string = 'ndksyr9834@#$32ndsfu';

  private readonly DEFAULT_TIMEOUT: number = 30000;

  /**
   * Local storage object for the Macklin API client.
   * @todo Add the timestamp to the chrome.storage.local
   * @source
   */
  private localStorage: Record<string, unknown> = {};

  /** The last signature used for the request */
  private lastSignature: string | null = null;

  /**
   * Memoized batch of `/api/product/list` lookups for the current result set,
   * keyed by item code. Created once on first access so every product's detail
   * fetch shares the same bounded list phase (see getProductListBatch).
   */
  private productListBatch?: Promise<Map<string, MacklinProductDetails[]>>;

  /**
   * Memoized batch of `/api/product/info` lookups for the current result set,
   * keyed by item code. Created once on first access so every product's detail
   * fetch shares the same bounded info phase (see getProductInfoBatch).
   */
  private productInfoBatch?: Promise<Map<string, MacklinProductInfo>>;

  /** Highest rate-limit usage tier (50/75/90/100) already logged this window. */
  private rateLimitTierLogged: number = 0;

  /** Last `X-Ratelimit-Remaining` seen; a rise signals the server window reset. */
  private rateLimitLastRemaining: number = Number.POSITIVE_INFINITY;

  /** Macklin supports CAS numbers searches. */
  protected static readonly supportsCAS: boolean = true;

  /** Macklin supports formula searches. */
  protected static readonly supportsFormula: boolean = true;

  /** HTTP headers used as a basis for all queries. */
  protected headers: MacklinRequestHeaders = {
    'X-Agent': 'web',
    'X-User-Token': '',
    'X-Device-Id': '',
    'X-Language': 'en',
    'X-Timestamp': '',
  };

  /**
   * Derives the unique product key from a Macklin product variant: its `item_id`
   * (the same value passed to `.setID`), stable across the query→detail
   * transition.
   * @param data - The raw Macklin product variant
   * @returns The product's item_id
   * @example
   * ```typescript
   * this.getUniqueProductKey(product); // "12345"
   * ```
   * @source
   */
  protected getUniqueProductKey(data: MacklinProductVariant): string {
    return String(data.item_id);
  }

  /**
   * Sets up the Macklin API client by:
   * 1. Validating and updating the timestamp
   * 2. Generating a device ID if not present
   * 3. Setting up the headers with the correct values
   *
   * @returns void
   * @throws SupplierError If the timestamp request fails or response is invalid
   * @source
   */
  protected async setup(): Promise<void> {
    await this.validateAndUpdateTimestamp();

    if (!this.localStorage.soleId) {
      this.localStorage.soleId = this.generateString(16, 16);
    }

    if (!this.localStorage.MklUserToken) {
      this.localStorage.MklUserToken = '';
    }

    // Update headers to match api-client.js exactly, using defensive string conversion
    this.headers = {
      'X-Agent': 'web',
      'X-User-Token': this.ensureStringHeader(this.localStorage.MklUserToken),
      'X-Device-Id': this.ensureStringHeader(this.localStorage.soleId),
      'X-Language': 'en',
      'X-Timestamp': '',
    };
  }

  /**
   * Queries the Macklin API for products matching the search term.
   * Handles the complex response structure where products are grouped by CAS number
   * and may have multiple variants per CAS number.
   *
   * @param query - The search term to find products
   * @param limit - Maximum number of products to return (after fuzzy filtering a search
   * limited to 90 results))
   * @returns Array of ProductBuilder instances or void if the request fails
   * @throws SupplierError if the API request fails or response is invalid
   * @source
   */
  protected async queryProducts(
    query: string,
    limit: number = this.limit,
  ): Promise<ProductBuilder<Product>[] | void> {
    this.limit = limit;
    // Reset the per-search batches so a new query doesn't reuse the previous
    // result set's product/list and product/info lookups.
    this.productListBatch = undefined;
    this.productInfoBatch = undefined;
    const searchRequest: unknown = await this.request<MacklinSearchResultProducts>(
      `/api/item/search`,
      {
        params: { keyword: query, limit: 90, page: 1 },
      },
    );

    if (!isMacklinSearchResult<MacklinSearchResultProducts>(searchRequest)) {
      this.logger.warn('Invalid API response format');
      return;
    }

    // Flatten the array of arrays into a single array of products
    const products = Object.values(searchRequest.list).map((item) => item[0]);

    const fuzzFiltered = this.fuzzyFilterAst<MacklinProductVariant>(products);
    this.logger.debug('Applied fuzzy filter to products', {
      query,
      searchRequest,
      products,
      fuzzFiltered,
    });
    const processed = fuzzFiltered.slice(0, limit);
    return this.initProductBuilders(processed);
  }

  /**
   * Extracts the English name from a Macklin product variant.
   * Used by the base class to display product titles.
   *
   * @param data - The product variant to extract the title from
   * @returns The English name of the product
   * @source
   */
  protected titleSelector(data: MacklinProductVariant): string {
    return data.item_en_name;
  }

  /**
   * Fetches detailed product information from the Macklin API.
   * This includes pricing, stock levels, and delivery information
   * that isn't available in the search results.
   *
   * @param product - The ProductBuilder instance to enrich with details
   * @returns The enriched ProductBuilder or void if the request fails
   * @throws SupplierError if the API request fails or response is invalid
   * @source
   */
  protected async getProductData(
    product: ProductBuilder<Product>,
  ): Promise<ProductBuilder<Product> | void> {
    const itemCode = product.get('uuid');
    return this.getProductDataWithCache(product, async (builder) => {
      // Each endpoint is fetched as its own bounded batch shared across all
      // products (list -> info -> sds), so the requests run in distinct phases
      // rather than interleaving per product. Interleaving let some products'
      // list calls get pushed to the very end of the burst, outside the
      // server's signing window, where they were rejected.

      // `/api/product/list` returns every pack-size variant of the product.
      const listVariants = (await this.getProductListBatch()).get(itemCode);

      // Bail with `void` (not the half-built builder) when there's nothing
      // usable. Returning the builder here would cache a price-less product
      // (see getProductDataWithCache), poisoning the cache so the product stays
      // broken on every later search. `void` skips the cache write and lets the
      // next search retry.
      if (!this.applyListVariants(builder, itemCode, listVariants ?? [])) {
        return undefined;
      }

      // Molecular weight comes from `/api/product/info`.
      const info = (await this.getProductInfoBatch()).get(itemCode);
      builder.setMoleweight(info?.item.chem_mw);

      // SDS lookup runs last — one request, and only for products that
      // already have the minimum required data (a request spent on a product
      // that will be dropped anyway is wasted).
      if (isMinimalProduct(builder.dump())) {
        builder.setSDSUrl(await this.sdsSearch(itemCode));
      }

      return builder;
    });
  }

  /**
   * Fills a builder's price, size, availability and variants from a product's
   * `/api/product/list` rows. Only in-stock sizes count, cheapest first; the
   * cheapest is the headline. Shared by the search and by-id routes.
   *
   * @param builder - The builder to fill
   * @param itemCode - The product's item code, for log messages
   * @param listVariants - The product's `/api/product/list` rows
   * @returns The builder, or `undefined` when no in-stock size could be priced
   * @example
   * ```ts
   * this.applyListVariants(builder, 'T819228', rows)?.get('price'); // 30
   * ```
   * @source
   */
  private applyListVariants(
    builder: ProductBuilder<Product>,
    itemCode: string,
    listVariants: MacklinProductDetails[],
  ): ProductBuilder<Product> | undefined {
    // Keep only purchasable variants (in stock), then map each to a Variant.
    // A product with no in-stock variant has nothing to show.
    const variants = mapDefined(
      listVariants
        .filter((detail) => Number(detail.product_stock) > 0)
        .sort((a, b) => Number(a.product_price) - Number(b.product_price)),
      (detail) => {
        const built = this.toVariant(detail);
        return built ? { detail, variant: built } : undefined;
      },
    );

    if (variants.length === 0) {
      this.logger.warn('No in-stock product/list variants for product', { itemCode });
      return undefined;
    }

    // The cheapest in-stock variant is the product's headline price/size; the
    // rest are attached as selectable variants.
    const [primary] = variants;
    builder.setPricing(primary.detail.product_price, 'CNY', CURRENCY_SYMBOL_MAP.CNY);
    if (primary.variant.quantity != null && primary.variant.uom != null) {
      builder.setQuantity(primary.variant.quantity, primary.variant.uom);
    }
    builder.setAvailability(AVAILABILITY.IN_STOCK);
    builder.setDescription(primary.detail.item_en_specification);
    builder.setVariants(variants.map(({ variant }) => variant));
    return builder;
  }

  /**
   * Refetches specific products with one signed `/api/product/list` request each (the endpoint
   * takes a single item code). The info and SDS requests are skipped as they don't affect price.
   *
   * @param refs - The products to refetch
   * @returns The builders found, and the `cacheKey`s whose request failed
   * @example
   * ```ts
   * const { builders, failed } = await this.queryProductsById(refs);
   * ```
   * @source
   */
  protected override async queryProductsById(
    refs: readonly ProductRef[],
  ): Promise<ProductLookup<Product>> {
    return this.refreshViaDetail(refs, (builder) => this.refreshPrices(builder));
  }

  /**
   * Prices a seeded builder from its live `/api/product/list` rows.
   *
   * @param builder - A builder seeded from a product ref
   * @returns The same builder, priced
   * @throws ProductUnavailableError when no size is in stock, as a search drops such a product
   * @throws SupplierResponseFormatError when the response is invalid
   * @example
   * ```ts
   * await this.refreshPrices(seed); // seed.get('price') === 30
   * ```
   * @source
   */
  private async refreshPrices(builder: ProductBuilder<Product>): Promise<ProductBuilder<Product>> {
    const itemCode = builder.get('uuid');
    assertExpected(typeof itemCode === 'string', 'Macklin product ref has no item code');
    const listVariants = await this.fetchProductList(itemCode);
    assertResponseFormat(listVariants, 'Invalid Macklin product list response');
    const priced = this.applyListVariants(builder, itemCode, listVariants);
    assertProductAvailable(priced, 'Macklin has no in-stock size of the product');
    return priced;
  }

  /**
   * Requests one product's `/api/product/list` rows.
   *
   * @param code - The product's item code
   * @returns The rows (empty when Macklin has none), or `undefined` when the response is invalid
   * @example
   * ```ts
   * (await this.fetchProductList('T819228'))?.length; // 4
   * ```
   * @source
   */
  private async fetchProductList(code: string): Promise<MacklinProductDetails[] | undefined> {
    const response = await this.request<MacklinProductDetails>('/api/product/list', {
      params: { code },
    });
    return isMacklinProductDetailsResponse(response) ? response.list : undefined;
  }

  /**
   * Converts a single `/api/product/list` variant into a `Partial<Variant>`. The
   * pack size is parsed from `product_code` (formatted `${item_code}-${quantity}`,
   * e.g. `I929937-100mg`); the product-level `product_id`/`product_code` become
   * the variant's `uuid`/`sku`. Returns undefined when the quantity can't be
   * parsed, so the caller can skip it.
   *
   * @param detail - The product-list variant to convert
   * @returns The variant, or undefined when the pack size can't be parsed
   * @example
   * ```ts
   * this.toVariant({ product_code: "I929937-100mg", item_code: "I929937", ... });
   * // -> { uuid: 94613254, sku: "I929937-100mg", title: "... 100mg", quantity: 100, uom: "mg", ... }
   * ```
   * @source
   */
  private toVariant(detail: MacklinProductDetails): Partial<Variant> | undefined {
    const prefix = `${detail.item_code}-`;
    const quantityLabel = detail.product_code.startsWith(prefix)
      ? detail.product_code.slice(prefix.length)
      : detail.product_code;
    const quantity = parseQuantity(quantityLabel);
    if (!quantity) {
      return undefined;
    }
    return {
      id: detail.product_id,
      uuid: detail.product_id,
      sku: detail.product_code,
      title: quantityLabel,
      price: Number(detail.product_price),
      currencyCode: 'CNY',
      currencySymbol: CURRENCY_SYMBOL_MAP.CNY,
      quantity: quantity.quantity,
      uom: quantity.uom,
    };
  }

  /**
   * Fetches `/api/product/list` for every product in the current result set as
   * one bounded, memoized batch keyed by item code, storing the first (cheapest)
   * variant. Running the list calls as a single phase — rather than letting each
   * ride the per-product detail queue — keeps every product's list request in
   * the same burst window; previously the later products' list calls were pushed
   * to the end of the run (behind the info/SDS phases) and rejected by the
   * server. The batch is created once and shared.
   *
   * @returns A map of item code to its full list of product variants (only codes
   *   with a valid, non-empty list response are present)
   * @example
   * ```ts
   * const variants = (await this.getProductListBatch()).get("T819228");
   * // variants?.[0].product_price -> "30.00"
   * ```
   * @source
   */
  private async getProductListBatch(): Promise<Map<string, MacklinProductDetails[]>> {
    if (!this.productListBatch) {
      this.productListBatch = (async () => {
        const codes = this.products
          .map((product) => product.get('uuid'))
          .filter((uuid): uuid is string => typeof uuid === 'string');
        const variantsByCode = new Map<string, MacklinProductDetails[]>();
        await this.runLimited(codes, async (code) => {
          const listVariants = await this.fetchProductList(code);
          if (listVariants && listVariants.length > 0) {
            variantsByCode.set(code, listVariants);
          }
        });
        return variantsByCode;
      })();
    }
    return this.productListBatch;
  }

  /**
   * Fetches a product's chemistry data from the product info endpoint
   * (`POST /api/product/info`, body `{ item_code }`). Returns undefined rather
   * than throwing when the request fails or the response isn't the expected
   * shape, so a missing info payload never drops the product.
   *
   * @param itemCode - The product's item code
   * @returns The validated product info, or undefined when unavailable
   * @example
   * ```ts
   * const info = await this.getProductInfo("P866188");
   * // info?.item.chem_mw -> "252.13"
   * ```
   * @source
   */
  private async getProductInfo(itemCode: string): Promise<MacklinProductInfo | undefined> {
    try {
      const data = await this.request<MacklinProductInfo>('/api/product/info', {
        method: 'POST',
        body: { item_code: itemCode },
      });
      return isMacklinProductInfo(data) ? data : undefined;
    } catch (error: unknown) {
      this.logger.debug('product/info fetch failed', { itemCode, error });
      return undefined;
    }
  }

  /**
   * Fetches `/api/product/info` for every product in the current result set as
   * one bounded, memoized batch keyed by item code. Running the info calls as
   * their own phase (rather than interleaving a POST after each product's list
   * GET) keeps the number of concurrently in-flight signed requests inside the
   * browser's per-host connection limit — interleaved list+info bursts were
   * pushing the trailing requests outside the server's window, which rejected
   * them as "Signature failed". The batch is created once and shared, so every
   * per-product detail fetch awaits the same set of results.
   *
   * @returns A map of item code to its product info (only codes with a valid
   *   info payload are present)
   * @example
   * ```ts
   * const info = (await this.getProductInfoBatch()).get("T819228");
   * // info?.item.chem_mw -> "252.13"
   * ```
   * @source
   */
  private async getProductInfoBatch(): Promise<Map<string, MacklinProductInfo>> {
    if (!this.productInfoBatch) {
      this.productInfoBatch = (async () => {
        const codes = this.products
          .map((product) => product.get('uuid'))
          .filter((uuid): uuid is string => typeof uuid === 'string');
        const infoByCode = new Map<string, MacklinProductInfo>();
        await this.runLimited(codes, async (code) => {
          const info = await this.getProductInfo(code);
          if (info) {
            infoByCode.set(code, info);
          }
        });
        return infoByCode;
      })();
    }
    return this.productInfoBatch;
  }

  /**
   * Looks up a product's SDS (MSDS) document URL by its item code. The endpoint
   * returns `code: 200` with `data.url` when a sheet exists, or an error code
   * with `data: []` when it doesn't.
   *
   * Example request URL:
   * https://api.macklin.cn/api/msds/search?lang=en&keyword=P866188&timestampe=...
   *
   * @param itemCode - The product's item code (the API's `keyword` param)
   * @returns The SDS document URL, or undefined when none is available
   * @example
   * ```ts
   * const url = await this.sdsSearch("P866188");
   * // "https://www.macklin.cn/pdf/msds/download?lang=en&id=23884&..."
   * ```
   * @source
   */
  private async sdsSearch(itemCode: string): Promise<string | undefined> {
    const response = await this.request<unknown>('/api/msds/search', {
      params: { keyword: itemCode, lang: 'en' },
    });

    if (isMacklinMsdsSearchResponse(response)) {
      return response.url;
    }

    this.logger.debug('No SDS document for item', { itemCode, response });
    return undefined;
  }

  /**
   * Creates ProductBuilder instances from Macklin product variants. This is the
   * final step in the product search process, converting the API response into
   * a format that can be used by the rest of the application. Pricing, molecular
   * weight, and the SDS URL are filled in later, per product, by getProductData.
   *
   * @param data - Array of product variants to convert
   * @returns Array of ProductBuilder instances
   * @source
   */
  protected initProductBuilders(data: MacklinProductVariant[]): ProductBuilder<Product>[] {
    return data.map((product) =>
      new ProductBuilder(this.baseURL)
        .setBasicInfo(
          `${product.item_en_name}, ${product.item_specification}`,
          `${this.baseURL}/en/products/${product.item_code}`,
          this.supplierName,
        )
        .setMatchPercentage(this.matchScoreOf(product))
        .setID(product.item_id)
        .setCacheKey(this.getUniqueProductKey(product))
        .setUUID(product.item_code)
        .setCAS(product.cas)
        .setSmiles(product.smile_code)
        .setFormula(product.chem_mf)
        .setImage(product.item_upimg)
        .setConcentration(product.item_specification),
    );
  }

  /**
   * Generates a random string for use in device IDs and user tokens.
   * Can operate in two modes:
   * 1. Random string mode: Generates a string of specified length
   * 2. UUID mode: Generates a UUID-like string if no length is specified
   *
   * @param length - Optional length for random string mode
   * @param charSetSize - Optional size of character set to use
   * @returns A random string
   * @example
   * ```ts
   * const string = this.generateString(20);
   * // "5Wf70hQ0y1akc8rTQ8ps"
   *
   * const uuid = this.generateString();
   * // "550e8400-e29b-41d4-a716-446655440000"
   * ```
   * @source
   */
  private generateString(length?: number, charSetSize?: number): string {
    const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
    const size = charSetSize || chars.length;

    if (length) {
      // Random string mode
      return Array.from({ length }, () => chars[Math.floor(Math.random() * size)]).join('');
    }
    // UUID mode
    const uuid = new Array(36).fill('');
    uuid[8] = uuid[13] = uuid[18] = uuid[23] = '-';
    uuid[14] = '4';

    for (let i = 0; i < 36; i++) {
      if (!uuid[i]) {
        const random = Math.floor(16 * Math.random());
        uuid[i] = chars[19 === i ? (3 & random) | 8 : random];
      }
    }
    return uuid.join('');
  }

  /**
   * Step 1 & 2: Signature Generation
   * Implements the core signature generation process by:
   * 1. Creating and hashing the header string
   * 2. Creating and hashing the parameter string
   * 3. Combining both hashes for the final signature
   *
   * @param headers - Request headers to sign
   * @param params - Request parameters to sign
   * @returns The final request signature
   * @source
   */
  private signRequest(headers: MacklinRequestHeaders, params: RequestParams): string {
    // Sort and filter headers exactly like api-client.js
    const headerString =
      Object.entries(headers)
        .filter(([key, value]) => {
          return (
            key !== 'Content-Type' && value !== '' && value != null && typeof value !== 'object'
          );
        })
        .sort(([a], [b]) => a.toLowerCase().localeCompare(b.toLowerCase()))
        .map(([key, value]) => `${key.toLowerCase()}=${value}`)
        .join('&') + `&salt=${this.SALT}`;

    // Sort and filter params exactly like api-client.js
    const paramString =
      Object.entries(params)
        .filter(([, value]) => {
          return value !== '' && value != null && typeof value !== 'object';
        })
        .sort(([a], [b]) => a.toLowerCase().localeCompare(b.toLowerCase()))
        .map(([key, value]) => `${key}=${String(value).trim()}`)
        .join('&') + `&salt=${this.SALT}`;

    // Debug logging to match api-client.js
    this.logger.debug('Headers for signing', { headers });
    this.logger.debug('Params for signing', { params });
    this.logger.debug('Built header string for signing', {
      headerString: headerString.toLowerCase(),
    });
    this.logger.debug('Built param string for signing', { paramString: paramString.toLowerCase() });

    const headerHash = md5(headerString.toLowerCase());
    const paramHash = md5(paramString.toLowerCase());
    const finalSignature = headerHash + paramHash;

    this.logger.debug('Hashed header string for signing', { headerHash });
    this.logger.debug('Hashed param string for signing', { paramHash });
    this.logger.debug('Computed request signature', { finalSignature });

    return finalSignature;
  }

  /**
   * Step 3: Request Processing
   * The main request handler that:
   * 1. Updates and validates timestamps
   * 2. Prepares headers and parameters
   * 3. Generates and applies the signature
   * 4. Makes the actual API request
   * 5. Handles response validation and errors
   *
   * @param path - The API endpoint to call
   * @param options - Request configuration
   * @returns The API response
   * @throws SupplierError If the request fails or response is invalid
   * @source
   */
  private async request<T>(path: string, options: MacklinApiRequestOptions = {}): Promise<T> {
    try {
      assertExpected(
        isTimestampStorage(this.localStorage.MklTmKey),
        'Missing or invalid timestamp in localStorage',
      );
      // X-Timestamp must track the *current* server time, not the value synced
      // at setup. The server compares it against its own clock with a tight
      // tolerance, and the frozen value goes stale across the batched phases
      // (list -> info -> sds) — by the SDS phase (the last requests) the gap is
      // large enough that the server rejects the call. Derive the current server
      // time from the live clock plus the server/client drift measured at sync.
      // This is equivalent to what the site does by re-fetching /api/timestamp
      // right before each call, but without the extra round-trips.
      const tm = this.localStorage.MklTmKey;
      const timestamp = Math.round(Date.now() / 1000) + (tm.serverTm - tm.clientTm);

      // Create a fresh headers object to avoid any potential array concatenation
      const headers: MacklinRequestHeaders = {
        'X-Agent': 'web',
        'X-User-Token': this.ensureStringHeader(this.localStorage.MklUserToken),
        'X-Device-Id': this.ensureStringHeader(this.localStorage.soleId),
        'X-Language': 'en',
        'X-Timestamp': this.ensureStringHeader(timestamp),
      };

      // Handle auth headers exactly like api-client.js
      if (isAuthRequiredEndpoint(path)) {
        headers['X-User-Token'] = this.ensureStringHeader(this.localStorage.MklUserToken);
      }

      // Handle language parameter exactly like api-client.js
      if (options.params?.lang) {
        headers['X-Language'] = this.ensureStringHeader(options.params.lang);
      }

      // Add any additional headers from options, ensuring they're strings
      if (options.headers) {
        Object.entries(options.headers).forEach(([key, value]) => {
          headers[key] = this.ensureStringHeader(value);
        });
      }

      // Add timestamp to request exactly like api-client.js
      const requestTimestamp = this.generateRequestTimestamp();
      const params: RequestParams = { ...options.params };
      let body = options.body;

      if (options.method === 'GET' || !options.method) {
        params.timestampe = requestTimestamp;
      } else if (body) {
        body = { ...body, timestampe: requestTimestamp };
      }

      // Sign the request
      const signature = this.signRequest(
        headers,
        options.method === 'GET' || !options.method ? params : (body ?? {}),
      );
      headers.sign = signature;
      this.lastSignature = signature;

      // Debug logging to match api-client.js
      this.logger.debug('Full request URL', { url: this.href(path, params, this.apiURL) });
      this.logger.debug('Sending request with headers', { headers });
      this.logger.debug('Sending request with params', { params });
      this.logger.debug('Sending request with body', { body });

      // GET endpoints carry everything in the query string; POST/PUT/DELETE
      // send a JSON body. Dispatch to the matching HTTP method. Use the
      // lower-level helpers (not the *Json variants) so the raw Response — and
      // its X-Ratelimit-* headers — is available before the body is parsed.
      const httpResponse =
        options.method && options.method !== 'GET'
          ? await this.httpPost({
              path,

              headers: { ...headers, 'Content-Type': 'application/json' },
              params,
              body: body ? JSON.stringify(body) : undefined,
              host: this.apiURL,
            })
          : await this.httpGet({
              path,
              headers,
              params,
              host: this.apiURL,
            });

      assertNotEmptyResponse(httpResponse, 'No response from Macklin API');

      this.trackRateLimit(httpResponse.headers);

      const response: unknown = await httpResponse.json();

      assertResponseFormat(isMacklinApiResponse<T>(response), 'Invalid API response format');

      // Handle authentication errors exactly like api-client.js
      if (isAuthCheckEndpoint(path) && response.code === 1005) {
        throw new SupplierAuthError('Authentication required');
      }

      // Anything other than 200 (OK) is a failure (e.g. 504 "Signature failed").
      // The data payload is empty/invalid in that case; downstream typeguards
      // drop it, but surface the failure here so it isn't silent.
      if (response.code !== HttpStatus.OK) {
        this.logger.warn('Macklin API returned a non-success code', {
          path,
          response,
          code: response.code,
          message: response.message,
        });
      }

      return response.data;
    } catch (error) {
      if (error instanceof SupplierError) {
        throw error;
      }
      throw new SupplierResponseError(`Macklin API request failed: ${getErrorMessage(error)}`, {
        cause: error,
      });
    }
  }

  /**
   * Tracks the Macklin API rate limit from a response's `X-Ratelimit-Limit` /
   * `X-Ratelimit-Remaining` headers. Logs a warning the first time usage crosses
   * 50%, 75%, and 90%, and an error once the limit is exhausted. Each tier is
   * logged at most once per server window — the tracking resets when the
   * remaining count rises again (the window rolled over).
   *
   * @param headers - The response headers to read the rate-limit values from
   * @example
   * ```ts
   * this.trackRateLimit(httpResponse.headers);
   * // console.warn: "Macklin API rate limit: 90/360 remaining (75% used)"
   * ```
   * @source
   */
  private trackRateLimit(headers: Headers): void {
    const limit = Number(headers.get('x-ratelimit-limit'));
    const remaining = Number(headers.get('x-ratelimit-remaining'));
    if (!Number.isFinite(limit) || !Number.isFinite(remaining) || limit <= 0) {
      return;
    }

    // A rise in remaining means the server's rate-limit window reset; allow the
    // tiers to be reported again.
    if (remaining > this.rateLimitLastRemaining) {
      this.rateLimitTierLogged = 0;
    }
    this.rateLimitLastRemaining = remaining;

    const usedPct = ((limit - remaining) / limit) * 100;
    const tier =
      remaining <= 0 ? 100 : usedPct >= 90 ? 90 : usedPct >= 75 ? 75 : usedPct >= 50 ? 50 : 0;
    if (tier <= this.rateLimitTierLogged) {
      return;
    }
    this.rateLimitTierLogged = tier;

    const message = `Macklin API rate limit: ${remaining}/${limit} remaining (${Math.round(usedPct)}% used)`;
    if (tier === 100) {
      this.logger.error(message);
    } else {
      this.logger.warn(message);
    }
  }

  /**
   * Step 4.1: Server Timestamp Management
   * Fetches and stores the server timestamp to maintain time synchronization.
   * Called when local timestamp is missing or expired (over 800 seconds old, or
   * 13 minutes).
   * @todo Add the timestamp to the chrome.storage.local
   * @returns The server timestamp
   * @throws SupplierError If the timestamp request fails or response is invalid
   * @source
   */
  private async fetchServerTimestamp(): Promise<number> {
    const response = await this.httpGetJson({
      path: `/api/timestamp`,
      host: this.apiURL,
    });

    assertResponseFormat(
      isMacklinApiResponse<TimestampResponse>(response),
      'Invalid API response format',
    );

    this.logger.debug('Received server timestamp response', { response });

    const clientTime = Math.round(Date.now() / 1000);
    const timestampData: TimestampStorage = {
      serverTm: response.data.timestamp,
      clientTm: clientTime,
    };

    this.localStorage.MklTmKey = timestampData;

    return timestampData.serverTm;
  }

  /**
   * Gets the spec sheet url.
   * Should return: https://www.macklin.cn/pdf/specification/download?lang=en&item_code=S867696
   */
  public getSpecsheetUrl(uuid: string): string {
    return `${this.baseURL}/pdf/specification/download?lang=en&item_code=${uuid}`;
  }

  /**
   * Step 4.2: Request Timestamp Generation
   * Generates a unique timestamp for each request using either:
   * - Current time + random numbers (first request)
   * - Current time + digits from previous signature (subsequent requests)
   *
   * @returns The timestamp string sent verbatim in both GET query strings and
   *   POST bodies. It must stay a string: the site builds it as
   *   `Date.now() + signatureDigits` (string concatenation), and the value is
   *   40+ digits — doing real addition collapses it into scientific notation
   *   (e.g. `3.9e+43`), which the server rejects with "Signature failed".
   * @source
   */
  private generateRequestTimestamp(): string {
    if (this.lastSignature) {
      // Mirrors the site's `Date.now() + t.join("")`: string concatenation of
      // the current time and the previous signature's digits.
      const digits = this.lastSignature.match(/\d+/g)?.join('') ?? '';
      return `${Date.now()}${digits}`;
    }
    // First request (no prior signature): plain current time + small offset.
    return String(Date.now() + Math.floor(Math.random()) + Math.ceil(Math.random()));
  }

  /**
   * Step 4.3: Timestamp Validation and Update
   * Manages the timestamp lifecycle:
   * - Validates current timestamp
   * - Fetches new timestamp if expired
   * - Converts timestamp to string format for headers
   *
   * @returns The current valid timestamp as a string
   * @source
   */
  private async validateAndUpdateTimestamp(): Promise<string> {
    const currentTime = Math.round(Date.now() / 1000);
    const storedTimestamp = isTimestampStorage(this.localStorage.MklTmKey)
      ? this.localStorage.MklTmKey
      : null;

    if (
      !storedTimestamp ||
      currentTime > storedTimestamp.clientTm + this.TIMESTAMP_REFRESH_THRESHOLD
    ) {
      delete this.localStorage.MklTmKey;
      return String(await this.fetchServerTimestamp());
    }

    return String(storedTimestamp.serverTm);
  }

  /**
   * Ensures header values are always strings, handling arrays and null values.
   * This prevents issues with header concatenation and type mismatches.
   *
   * @param value - The header value to convert
   * @returns A string representation of the value
   * @example
   * ```ts
   * this.ensureStringHeader(["value"]) // "value"
   * this.ensureStringHeader(null) // ""
   * this.ensureStringHeader(123) // "123"
   * ```
   * @source
   */
  private ensureStringHeader(value: unknown): string {
    if (Array.isArray(value)) {
      // If it's an array, take the first value
      return String(value[0] || '');
    }
    return String(value || '');
  }
}
