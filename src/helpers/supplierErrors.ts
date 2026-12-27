/**
 * The errors a supplier search can throw. Every one extends {@link SupplierError}, which
 * carries the context a handler or a bug report needs: which supplier, what was asked of it,
 * which request failed and how. Throw the most specific subclass at the point of failure and
 * branch on it with `instanceof` (or on `code`) where it is caught.
 *
 * ```
 * SupplierError
 * ├─ SupplierNetworkError
 * │  └─ SupplierTimeoutError
 * ├─ SupplierHttpError
 * │  ├─ SupplierRateLimitError
 * │  ├─ SupplierChallengeError
 * │  └─ SupplierAuthError
 * ├─ SupplierResponseError
 * │  ├─ SupplierEmptyResponseError
 * │  ├─ SupplierParseError
 * │  └─ SupplierResponseFormatError
 * ├─ SupplierRequestLimitError
 * ├─ ProductUnavailableError
 * ├─ SearchAbortedError
 * └─ SupplierUnexpectedError
 * ```
 *
 * Code that knows nothing about the supplier (a type guard, a parser) can throw with just a
 * message; `SupplierBase` fills in the rest on the way out with {@link SupplierError.withContext}.
 * Anything that is not already a `SupplierError` is converted by `toSupplierError`.
 * @module
 * @categoryDescription Exceptions
 * @showGroups
 * @showCategories
 */
import { SUPPLIER_ERROR_CODE, type SupplierErrorCode } from '@/constants/common';

/**
 * How loudly a {@link SupplierError} should be logged. Expected conditions (a stopped search,
 * a delisted product) are `debug`; the supplier pushing back is `warn`; the rest is `error`.
 * @category Exceptions
 * @group Supplier Errors
 * @source
 */
export type SupplierErrorLevel = 'debug' | 'warn' | 'error';

/**
 * Where and on what a supplier error happened. All optional: the code that throws fills in
 * what it knows and `SupplierBase` adds the rest.
 * @category Exceptions
 * @group Supplier Errors
 * @source
 */
export interface SupplierErrorContext {
  /** The supplier's name, e.g. `"Ambeed"`. */
  readonly supplier?: string;
  /** The search query as the user typed it. */
  readonly query?: string;
  /**
   * The term actually sent to the supplier. Differs from `query` when an advanced query was
   * split into terms, or a CAS number was resolved to a name first.
   */
  readonly sentQuery?: string;
  /** The URL of the request that failed. */
  readonly url?: string;
  /** The HTTP method of the request that failed. */
  readonly method?: string;
  /** The HTTP status of the response, when one arrived. */
  readonly status?: number;
  /** The size of the response body in bytes, when one arrived. */
  readonly responseSize?: number;
}

/**
 * Options accepted by every {@link SupplierError} constructor: the context, the original
 * error, and overrides for the class's default severity and retryability.
 * @category Exceptions
 * @group Supplier Errors
 * @source
 */
export interface SupplierErrorOptions extends SupplierErrorContext {
  /** The lower-level error this one wraps. */
  readonly cause?: unknown;
  /** Overrides the class's default log level. */
  readonly level?: SupplierErrorLevel;
  /** Overrides whether a retry could plausibly succeed. */
  readonly retryable?: boolean;
}

/**
 * Options for a {@link SupplierHttpError}.
 * @category Exceptions
 * @group Supplier Errors
 * @source
 */
export interface SupplierHttpErrorOptions extends SupplierErrorOptions {
  /** The HTTP status text, e.g. `"Forbidden"`. */
  readonly statusText?: string;
  /** The (truncated) response body, when it could be read. */
  readonly body?: string;
  /** The response headers, keyed by lower-case name. */
  readonly headers?: Readonly<Record<string, string>>;
}

/**
 * Options for a {@link SupplierRateLimitError}.
 * @category Exceptions
 * @group Supplier Errors
 * @source
 */
export interface SupplierRateLimitErrorOptions extends SupplierHttpErrorOptions {
  /** How long the supplier asked us to wait, from its `Retry-After` header. */
  readonly retryAfterMs?: number;
}

/**
 * Options for a {@link SearchAbortedError}.
 * @category Exceptions
 * @group Supplier Errors
 * @source
 */
export interface SearchAbortedErrorOptions extends SupplierErrorOptions {
  /** Why the search stopped, e.g. `"user_aborted"`. */
  readonly reason?: string;
}

/**
 * The fixed traits of one {@link SupplierError} subclass. `name` is spelled out instead of
 * read from the constructor because production builds minify class names.
 * @category Exceptions
 * @group Supplier Errors
 * @source
 */
export interface SupplierErrorDefaults {
  /** The error's `name`. */
  readonly name: string;
  /** The code identifying this kind of failure. */
  readonly code: SupplierErrorCode;
  /** The level to log it at. */
  readonly level: SupplierErrorLevel;
  /** Whether trying again could plausibly work. */
  readonly retryable: boolean;
}

/**
 * A {@link SupplierError} as a plain object, for logs, storage and bug reports.
 * @category Exceptions
 * @group Supplier Errors
 * @source
 */
export interface SupplierErrorJson extends SupplierErrorContext {
  /** The error class name. */
  readonly name: string;
  /** The code identifying this kind of failure. */
  readonly code: SupplierErrorCode;
  /** The level it should be logged at. */
  readonly level: SupplierErrorLevel;
  /** The error message. */
  readonly message: string;
  /** When it was thrown, in epoch milliseconds. */
  readonly timestamp: number;
  /** When it was thrown, as an ISO 8601 string. */
  readonly time: string;
  /** Whether trying again could plausibly work. */
  readonly retryable: boolean;
  /** The message of the wrapped error, if any. */
  readonly cause?: string;
  /** The stack trace. */
  readonly stack?: string;
}

/**
 * Base class of everything a supplier search throws. Holds the fields common to all of them;
 * subclasses only say which kind of failure they are (see their `defaults`).
 * @category Exceptions
 * @group Supplier Errors
 * @example
 * ```typescript
 * try {
 *   await supplier.execute((product) => console.log(product.title));
 * } catch (error) {
 *   if (error instanceof SupplierRateLimitError) {
 *     // back off
 *   } else if (error instanceof SupplierError) {
 *     logger[error.level](`Supplier failed: ${error.message}`, { error });
 *   }
 * }
 * ```
 * @source
 */
export abstract class SupplierError extends Error {
  /** The name, code, level and retryability of this class. Each subclass overrides it. */
  static readonly defaults: SupplierErrorDefaults = {
    name: 'SupplierError',
    code: SUPPLIER_ERROR_CODE.UNEXPECTED,
    level: 'error',
    retryable: false,
  };

  /** The code identifying this kind of failure. */
  readonly code: SupplierErrorCode;
  /** The level to log this error at. */
  readonly level: SupplierErrorLevel;
  /** When the error was created, in epoch milliseconds. */
  readonly timestamp: number;
  /** Whether trying again could plausibly work. */
  readonly retryable: boolean;
  // The context fields are writable only so `withContext` can fill in what the thrower left out.
  /** The supplier's name. */
  supplier?: string;
  /** The search query as the user typed it. */
  query?: string;
  /** The term actually sent to the supplier. */
  sentQuery?: string;
  /** The URL of the request that failed. */
  url?: string;
  /** The HTTP method of the request that failed. */
  method?: string;
  /** The HTTP status of the response, when one arrived. */
  status?: number;
  /** The size of the response body in bytes, when one arrived. */
  responseSize?: number;

  /**
   * Builds the error from a message and whatever context the thrower has.
   * @param message - What went wrong, as a short phrase
   * @param options - Context, the wrapped error, and level/retryable overrides
   * @example
   * ```typescript
   * throw new SupplierResponseFormatError('Invalid Shopify products response', {
   *   url: 'https://shop.example/products.json',
   *   status: 200,
   *   cause: error,
   * });
   * ```
   * @source
   */
  constructor(message: string, options: SupplierErrorOptions = {}) {
    super(message, { cause: options.cause });
    const defaults = new.target.defaults;
    this.name = defaults.name;
    this.code = defaults.code;
    this.level = options.level ?? defaults.level;
    this.retryable = options.retryable ?? defaults.retryable;
    this.timestamp = Date.now();
    this.supplier = options.supplier;
    this.query = options.query;
    this.sentQuery = options.sentQuery;
    this.url = options.url;
    this.method = options.method;
    this.status = options.status;
    this.responseSize = options.responseSize;
    // V8 writes the stack's first line before `name` is set, so it still reads "Error:".
    if (this.stack?.startsWith('Error')) {
      this.stack = `${this.name}${this.stack.slice('Error'.length)}`;
    }
  }

  /**
   * Fills in context the thrower did not have. Fields that are already set are kept, so the
   * code closest to the failure always wins.
   * @param context - The context to add
   * @returns This error, for chaining
   * @example
   * ```typescript
   * const error = new SupplierParseError('Bad JSON', { url: 'https://a.example/search' });
   * error.withContext({ supplier: 'Ambeed', url: 'https://other.example' });
   * error.supplier; // 'Ambeed'
   * error.url;      // 'https://a.example/search' (unchanged)
   * ```
   * @source
   */
  withContext(context: SupplierErrorContext): this {
    this.supplier ??= context.supplier;
    this.query ??= context.query;
    this.sentQuery ??= context.sentQuery;
    this.url ??= context.url;
    this.method ??= context.method;
    this.status ??= context.status;
    this.responseSize ??= context.responseSize;
    return this;
  }

  /**
   * Describes the error on one line: its name, code, supplier and message, then the request
   * and response details that are known.
   * @returns The one-line description
   * @example
   * ```typescript
   * String(
   *   new SupplierChallengeError('Blocked by a bot check', {
   *     supplier: 'Ambeed',
   *     method: 'GET',
   *     url: 'https://www.ambeed.com/search',
   *     status: 403,
   *     responseSize: 5123,
   *     sentQuery: 'acetone',
   *   }),
   * );
   * // 'SupplierChallengeError [challenge] Ambeed: Blocked by a bot check
   * //  (GET https://www.ambeed.com/search, status 403, 5123 B, sent "acetone")'
   * ```
   * @source
   */
  override toString(): string {
    const details: string[] = [];
    if (this.url !== undefined) {
      details.push(this.method === undefined ? this.url : `${this.method} ${this.url}`);
    }
    if (this.status !== undefined) {
      details.push(`status ${this.status}`);
    }
    if (this.responseSize !== undefined) {
      details.push(`${this.responseSize} B`);
    }
    const sent = this.sentQuery ?? this.query;
    if (sent !== undefined) {
      details.push(`sent "${sent}"`);
    }
    const supplier = this.supplier === undefined ? '' : ` ${this.supplier}`;
    const suffix = details.length > 0 ? ` (${details.join(', ')})` : '';
    return `${this.name} [${this.code}]${supplier}: ${this.message}${suffix}`;
  }

  /**
   * Converts the error to a plain object. `JSON.stringify` calls this, so an error placed in a
   * log or a stored report keeps its fields instead of serializing to `{}`.
   * @returns The error's fields as a plain object
   * @example
   * ```typescript
   * new SupplierRateLimitError('Too many requests', { supplier: 'VWR', status: 429 }).toJSON();
   * // { name: 'SupplierRateLimitError', code: 'rate_limited', level: 'warn',
   * //   message: 'Too many requests', timestamp: 1765756800000,
   * //   time: '2025-12-15T00:00:00.000Z', retryable: true, supplier: 'VWR', status: 429, ... }
   * ```
   * @source
   */
  toJSON(): SupplierErrorJson {
    return {
      name: this.name,
      code: this.code,
      level: this.level,
      message: this.message,
      timestamp: this.timestamp,
      time: new Date(this.timestamp).toISOString(),
      retryable: this.retryable,
      supplier: this.supplier,
      query: this.query,
      sentQuery: this.sentQuery,
      url: this.url,
      method: this.method,
      status: this.status,
      responseSize: this.responseSize,
      cause: describeCause(this.cause),
      stack: this.stack,
    };
  }
}

/**
 * Reduces an error's `cause` to a string for {@link SupplierError.toJSON}.
 * @param cause - The wrapped value, if any
 * @returns The cause's message, its string form, or `undefined` when there is none
 * @example
 * ```typescript
 * describeCause(new TypeError('Failed to fetch')); // 'TypeError: Failed to fetch'
 * describeCause('user_aborted');                   // 'user_aborted'
 * describeCause(undefined);                        // undefined
 * ```
 * @source
 */
function describeCause(cause: unknown): string | undefined {
  if (cause == null) {
    return undefined;
  }
  if (cause instanceof Error) {
    return `${cause.name}: ${cause.message}`;
  }
  return typeof cause === 'string' ? cause : JSON.stringify(cause);
}

/**
 * The request never got an answer: the browser could not resolve, reach or connect to the
 * supplier, or the background fetch failed.
 * @category Exceptions
 * @group Supplier Errors
 * @example
 * ```typescript
 * throw new SupplierNetworkError('Could not reach the supplier', { url, cause: error });
 * ```
 * @source
 */
export class SupplierNetworkError extends SupplierError {
  static override readonly defaults: SupplierErrorDefaults = {
    name: 'SupplierNetworkError',
    code: SUPPLIER_ERROR_CODE.NETWORK,
    level: 'error',
    retryable: true,
  };
}

/**
 * The supplier took too long to answer a request.
 * @category Exceptions
 * @group Supplier Errors
 * @example
 * ```typescript
 * throw new SupplierTimeoutError('Request timed out after 10000ms', { url });
 * ```
 * @source
 */
export class SupplierTimeoutError extends SupplierNetworkError {
  static override readonly defaults: SupplierErrorDefaults = {
    name: 'SupplierTimeoutError',
    code: SUPPLIER_ERROR_CODE.TIMEOUT,
    level: 'warn',
    retryable: true,
  };
}

/**
 * The supplier answered with a non-2xx status. Narrower subclasses cover throttling, bot
 * checks and rejected credentials; this class is everything else (a `500`, a plain `404`).
 * @category Exceptions
 * @group Supplier Errors
 * @example
 * ```typescript
 * try {
 *   await this.httpGetJson({ path: '/search' });
 * } catch (error) {
 *   if (error instanceof SupplierHttpError && error.body?.includes('INVALID_API_KEY')) {
 *     // the API said why it refused
 *   }
 *   throw error;
 * }
 * ```
 * @source
 */
export class SupplierHttpError extends SupplierError {
  static override readonly defaults: SupplierErrorDefaults = {
    name: 'SupplierHttpError',
    code: SUPPLIER_ERROR_CODE.HTTP,
    level: 'error',
    retryable: false,
  };

  /** The HTTP status text, e.g. `"Forbidden"`. */
  readonly statusText?: string;
  /** The (truncated) response body, when it could be read. */
  readonly body?: string;
  /** The response headers, keyed by lower-case name. */
  readonly headers: Readonly<Record<string, string>>;

  /**
   * Builds the error from a message and the failed response's details.
   * @param message - What went wrong, as a short phrase
   * @param options - Context plus the response's status text, body and headers
   * @example
   * ```typescript
   * throw new SupplierHttpError('HTTP Error: 500 Internal Server Error', {
   *   status: 500,
   *   statusText: 'Internal Server Error',
   *   body: '<html>…',
   * });
   * ```
   * @source
   */
  constructor(message: string, options: SupplierHttpErrorOptions = {}) {
    super(message, options);
    this.statusText = options.statusText;
    this.body = options.body;
    this.headers = options.headers ?? {};
  }
}

/**
 * The supplier is throttling us (`429 Too Many Requests`). Not a fault in the supplier class,
 * so it is logged at `warn`.
 * @category Exceptions
 * @group Supplier Errors
 * @example
 * ```typescript
 * if (error instanceof SupplierRateLimitError) {
 *   await sleep(error.retryAfterMs ?? 1000);
 * }
 * ```
 * @source
 */
export class SupplierRateLimitError extends SupplierHttpError {
  static override readonly defaults: SupplierErrorDefaults = {
    name: 'SupplierRateLimitError',
    code: SUPPLIER_ERROR_CODE.RATE_LIMITED,
    level: 'warn',
    retryable: true,
  };

  /** How long the supplier asked us to wait, from its `Retry-After` header. */
  readonly retryAfterMs?: number;

  /**
   * Builds the error from a message and the throttled response's details.
   * @param message - What went wrong, as a short phrase
   * @param options - Context plus the wait the supplier asked for
   * @example
   * ```typescript
   * throw new SupplierRateLimitError('HTTP Error: 429', { status: 429, retryAfterMs: 30_000 });
   * ```
   * @source
   */
  constructor(message: string, options: SupplierRateLimitErrorOptions = {}) {
    super(message, options);
    this.retryAfterMs = options.retryAfterMs;
  }
}

/**
 * A bot check answered instead of the supplier: a Cloudflare challenge page, a WAF block or a
 * captcha. The store is up, it just will not talk to an extension right now.
 * @category Exceptions
 * @group Supplier Errors
 * @example
 * ```typescript
 * if (error instanceof SupplierChallengeError) {
 *   // retrying after a pause often passes: the first hit planted the WAF's cookie
 * }
 * ```
 * @source
 */
export class SupplierChallengeError extends SupplierHttpError {
  static override readonly defaults: SupplierErrorDefaults = {
    name: 'SupplierChallengeError',
    code: SUPPLIER_ERROR_CODE.CHALLENGE,
    level: 'warn',
    retryable: true,
  };
}

/**
 * The supplier's site is down or switched off. The request reached the CDN or store platform in
 * front of it, which answered on the site's behalf: a Cloudflare `52x`/`530` (the server behind
 * Cloudflare isn't responding), or a platform status such as Shopify's `540`.
 * @category Exceptions
 * @group Supplier Errors
 * @example
 * ```typescript
 * if (error instanceof SupplierUnavailableError) {
 *   // nothing wrong with the request or the supplier class; the store itself is offline
 * }
 * ```
 * @source
 */
export class SupplierUnavailableError extends SupplierHttpError {
  static override readonly defaults: SupplierErrorDefaults = {
    name: 'SupplierUnavailableError',
    code: SUPPLIER_ERROR_CODE.UNAVAILABLE,
    level: 'warn',
    retryable: true,
  };
}

/**
 * The supplier refused our credentials: a `401`, or an API key or token it no longer accepts.
 * @category Exceptions
 * @group Supplier Errors
 * @example
 * ```typescript
 * throw new SupplierAuthError('Searchanise rejected the API key', { status: 400, body });
 * ```
 * @source
 */
export class SupplierAuthError extends SupplierHttpError {
  static override readonly defaults: SupplierErrorDefaults = {
    name: 'SupplierAuthError',
    code: SUPPLIER_ERROR_CODE.AUTH,
    level: 'error',
    retryable: false,
  };
}

/**
 * A response arrived, but it cannot be used. Throw a narrower subclass when the reason is
 * known: empty, unparseable, or the wrong shape.
 * @category Exceptions
 * @group Supplier Errors
 * @example
 * ```typescript
 * throw new SupplierResponseError('Searchanise products request failed', { url });
 * ```
 * @source
 */
export class SupplierResponseError extends SupplierError {
  static override readonly defaults: SupplierErrorDefaults = {
    name: 'SupplierResponseError',
    code: SUPPLIER_ERROR_CODE.BAD_RESPONSE,
    level: 'error',
    retryable: false,
  };
}

/**
 * The response had no body, or none of the content the supplier class looks for.
 * @category Exceptions
 * @group Supplier Errors
 * @example
 * ```typescript
 * throw new SupplierEmptyResponseError('No data found when loading HTML', { url });
 * ```
 * @source
 */
export class SupplierEmptyResponseError extends SupplierResponseError {
  static override readonly defaults: SupplierErrorDefaults = {
    name: 'SupplierEmptyResponseError',
    code: SUPPLIER_ERROR_CODE.EMPTY_RESPONSE,
    level: 'error',
    retryable: false,
  };
}

/**
 * The body could not be parsed: it is not valid JSON, or not the HTML that was asked for.
 * @category Exceptions
 * @group Supplier Errors
 * @example
 * ```typescript
 * try {
 *   return JSON.parse(text);
 * } catch (error) {
 *   throw new SupplierParseError('Response is not valid JSON', { url, cause: error });
 * }
 * ```
 * @source
 */
export class SupplierParseError extends SupplierResponseError {
  static override readonly defaults: SupplierErrorDefaults = {
    name: 'SupplierParseError',
    code: SUPPLIER_ERROR_CODE.PARSE,
    level: 'error',
    retryable: false,
  };
}

/**
 * The body parsed, but does not have the shape the supplier class expects. Usually means the
 * storefront changed its API or markup. Thrown when a type guard rejects a response.
 * @category Exceptions
 * @group Supplier Errors
 * @example
 * ```typescript
 * if (!isShopifyProductsResponse(response)) {
 *   throw new SupplierResponseFormatError('Invalid Shopify products response');
 * }
 * ```
 * @source
 */
export class SupplierResponseFormatError extends SupplierResponseError {
  static override readonly defaults: SupplierErrorDefaults = {
    name: 'SupplierResponseFormatError',
    code: SUPPLIER_ERROR_CODE.UNEXPECTED_FORMAT,
    level: 'error',
    retryable: false,
  };
}

/**
 * The supplier class tried to make more requests in one search than its hard limit allows.
 * @category Exceptions
 * @group Supplier Errors
 * @example
 * ```typescript
 * if (this.requestCount > this.httpRequestHardLimit) {
 *   throw new SupplierRequestLimitError('Request count exceeded hard limit');
 * }
 * ```
 * @source
 */
export class SupplierRequestLimitError extends SupplierError {
  static override readonly defaults: SupplierErrorDefaults = {
    name: 'SupplierRequestLimitError',
    code: SUPPLIER_ERROR_CODE.REQUEST_LIMIT,
    level: 'warn',
    retryable: false,
  };
}

/**
 * The supplier no longer lists a product that is being refetched. Expected now and then, so it
 * is logged at `debug` and the product is reported as unavailable instead of as a failure.
 * @category Exceptions
 * @group Supplier Errors
 * @example
 * ```typescript
 * if (sizes.length === 0) {
 *   throw new ProductUnavailableError('Macklin has no in-stock size of the product');
 * }
 * ```
 * @source
 */
export class ProductUnavailableError extends SupplierError {
  static override readonly defaults: SupplierErrorDefaults = {
    name: 'ProductUnavailableError',
    code: SUPPLIER_ERROR_CODE.PRODUCT_UNAVAILABLE,
    level: 'debug',
    retryable: false,
  };
}

/**
 * The search was stopped on purpose: the user pressed Stop, or the supplier ran out of its
 * time budget. Never a supplier fault, so it is logged at `debug` and not counted.
 * @category Exceptions
 * @group Supplier Errors
 * @example
 * ```typescript
 * if (error instanceof SearchAbortedError) {
 *   logger.debug(`Search stopped: ${error.reason}`, { error });
 *   return;
 * }
 * ```
 * @source
 */
export class SearchAbortedError extends SupplierError {
  static override readonly defaults: SupplierErrorDefaults = {
    name: 'SearchAbortedError',
    code: SUPPLIER_ERROR_CODE.ABORTED,
    level: 'debug',
    retryable: false,
  };

  /** Why the search stopped, e.g. `"user_aborted"` or `"time_budget_exceeded"`. */
  readonly reason?: string;

  /**
   * Builds the error from a message and the abort reason.
   * @param message - What was stopped, as a short phrase
   * @param options - Context plus the abort reason
   * @example
   * ```typescript
   * throw new SearchAbortedError('Search aborted', { reason: 'user_aborted' });
   * ```
   * @source
   */
  constructor(message: string, options: SearchAbortedErrorOptions = {}) {
    super(message, options);
    this.reason = options.reason;
  }
}

/**
 * Something that is not a known supplier failure was thrown while handling a supplier,
 * typically a bug in its class (a `TypeError` on an unexpected `undefined`). The original is
 * kept as `cause`.
 * @category Exceptions
 * @group Supplier Errors
 * @example
 * ```typescript
 * throw new SupplierUnexpectedError(getErrorMessage(error), { cause: error });
 * ```
 * @source
 */
export class SupplierUnexpectedError extends SupplierError {
  static override readonly defaults: SupplierErrorDefaults = {
    name: 'SupplierUnexpectedError',
    code: SUPPLIER_ERROR_CODE.UNEXPECTED,
    level: 'error',
    retryable: false,
  };
}

/**
 * Narrows a caught value to a {@link SupplierError}.
 * @category Exceptions
 * @group Supplier Errors
 * @param error - Whatever was thrown or rejected with
 * @returns `true` when the value is a `SupplierError` or one of its subclasses
 * @example
 * ```typescript
 * isSupplierError(new SupplierParseError('Bad JSON')); // true
 * isSupplierError(new TypeError('Bad JSON'));          // false
 * ```
 * @source
 */
export function isSupplierError(error: unknown): error is SupplierError {
  return error instanceof SupplierError;
}

/**
 * Asserts that the supplier answered with something usable at all, throwing a {@link SupplierResponseError} when it does not.
 * Pass a type guard call or a possibly-missing value as the condition and it is narrowed after
 * the call.
 * @category Exceptions
 * @group Supplier Errors
 * @param condition - What must be truthy
 * @param message - What went wrong, as a short phrase
 * @param options - Context, the wrapped error, and level/retryable overrides
 * @throws {@link SupplierResponseError} When the condition is falsy
 * @example
 * ```typescript
 * assertResponse(isHttpResponse(response) && response.ok, 'Invalid POST response', { url });
 * response.ok; // true, and `response` is a Response from here on
 * ```
 * @source
 */
export function assertResponse(
  condition: unknown,
  message: string,
  options?: SupplierErrorOptions,
): asserts condition {
  if (!condition) {
    throw new SupplierResponseError(message, options);
  }
}

/**
 * Asserts that a response or its body has something in it, throwing a {@link SupplierEmptyResponseError} when it does not.
 * Pass a type guard call or a possibly-missing value as the condition and it is narrowed after
 * the call.
 * @category Exceptions
 * @group Supplier Errors
 * @param condition - What must be truthy
 * @param message - What went wrong, as a short phrase
 * @param options - Context, the wrapped error, and level/retryable overrides
 * @throws {@link SupplierEmptyResponseError} When the condition is falsy
 * @example
 * ```typescript
 * const dom = createDOM(html);
 * assertNotEmptyResponse(dom, 'No data found when loading HTML');
 * dom.querySelector('.product'); // `dom` is no longer possibly undefined
 * ```
 * @source
 */
export function assertNotEmptyResponse(
  condition: unknown,
  message: string,
  options?: SupplierErrorOptions,
): asserts condition {
  if (!condition) {
    throw new SupplierEmptyResponseError(message, options);
  }
}

/**
 * Asserts that a response body could be read as the format that was asked for, throwing a {@link SupplierParseError} when it does not.
 * Pass a type guard call or a possibly-missing value as the condition and it is narrowed after
 * the call.
 * @category Exceptions
 * @group Supplier Errors
 * @param condition - What must be truthy
 * @param message - What went wrong, as a short phrase
 * @param options - Context, the wrapped error, and level/retryable overrides
 * @throws {@link SupplierParseError} When the condition is falsy
 * @example
 * ```typescript
 * assertParsed(isJsonResponse(response), 'GET response is not JSON', { url });
 * await response.json(); // `response` is a JSON Response from here on
 * ```
 * @source
 */
export function assertParsed(
  condition: unknown,
  message: string,
  options?: SupplierErrorOptions,
): asserts condition {
  if (!condition) {
    throw new SupplierParseError(message, options);
  }
}

/**
 * Asserts that a parsed response has the shape the supplier is expected to send, throwing a {@link SupplierResponseFormatError} when it does not.
 * Pass a type guard call or a possibly-missing value as the condition and it is narrowed after
 * the call.
 * @category Exceptions
 * @group Supplier Errors
 * @param condition - What must be truthy
 * @param message - What went wrong, as a short phrase
 * @param options - Context, the wrapped error, and level/retryable overrides
 * @throws {@link SupplierResponseFormatError} When the condition is falsy
 * @example
 * ```typescript
 * const body: unknown = await response.json();
 * assertResponseFormat(isSearchResponse(body), 'Invalid search response');
 * body.products; // `body` is narrowed by the guard
 * ```
 * @source
 */
export function assertResponseFormat(
  condition: unknown,
  message: string,
  options?: SupplierErrorOptions,
): asserts condition {
  if (!condition) {
    throw new SupplierResponseFormatError(message, options);
  }
}

/**
 * Asserts that a product being refetched is still listed and for sale, throwing a {@link ProductUnavailableError} when it does not.
 * Pass a type guard call or a possibly-missing value as the condition and it is narrowed after
 * the call.
 * @category Exceptions
 * @group Supplier Errors
 * @param condition - What must be truthy
 * @param message - What went wrong, as a short phrase
 * @param options - Context, the wrapped error, and level/retryable overrides
 * @throws {@link ProductUnavailableError} When the condition is falsy
 * @example
 * ```typescript
 * const item = body.results.find((result) => result.sku === ref.cacheKey);
 * assertProductAvailable(item, 'Product is no longer listed');
 * item.sku; // `item` is no longer possibly undefined
 * ```
 * @source
 */
export function assertProductAvailable(
  condition: unknown,
  message: string,
  options?: SupplierErrorOptions,
): asserts condition {
  if (!condition) {
    throw new ProductUnavailableError(message, options);
  }
}

/**
 * Asserts that something that should always hold does, such as an id being present on a product ref, throwing a {@link SupplierUnexpectedError} when it does not.
 * Pass a type guard call or a possibly-missing value as the condition and it is narrowed after
 * the call.
 * @category Exceptions
 * @group Supplier Errors
 * @param condition - What must be truthy
 * @param message - What went wrong, as a short phrase
 * @param options - Context, the wrapped error, and level/retryable overrides
 * @throws {@link SupplierUnexpectedError} When the condition is falsy
 * @example
 * ```typescript
 * const id = builder.get('id');
 * assertExpected(id != null, 'Product ref has no product id');
 * String(id); // `id` is neither null nor undefined
 * ```
 * @source
 */
export function assertExpected(
  condition: unknown,
  message: string,
  options?: SupplierErrorOptions,
): asserts condition {
  if (!condition) {
    throw new SupplierUnexpectedError(message, options);
  }
}
