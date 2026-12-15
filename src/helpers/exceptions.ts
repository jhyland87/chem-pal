import { SEARCH_ABORT_REASON } from '@/constants/common';
import { HttpStatus } from '@/constants/httpStatus';
import { SearchAbortedError, SupplierRateLimitError } from '@/helpers/supplierErrors';

/**
 * What else is known about a failed response, beyond its status and body.
 * @category Exceptions
 * @source
 */
export interface HttpErrorDetails {
  /** The response headers, keyed by lower-case name. */
  readonly headers?: Readonly<Record<string, string>>;
  /** The size of the whole response body in bytes (`body` itself is truncated). */
  readonly bodySize?: number;
}

/**
 * Error thrown when an HTTP response has a non-2xx status. Carries the numeric
 * status so callers can branch on it rather than string-matching the message.
 *
 * This is the transport-level error from `fetchDecorator`, which knows nothing about
 * suppliers. Supplier code never sees it: `SupplierBase` converts it to a
 * `SupplierHttpError` (or a narrower subclass) with the supplier and query attached.
 * @category Exceptions
 * @param status - The HTTP status code (e.g. 403)
 * @param statusText - The HTTP status text (e.g. "Forbidden")
 * @param body - The (truncated) response body, when it could be read
 * @param details - The response headers and full body size, when known
 * @returns The HttpError instance
 * @example
 * ```typescript
 * try {
 *   await fetchDecorator(url);
 * } catch (error) {
 *   if (error instanceof HttpError && error.status === 403) {
 *     // retry the request
 *   }
 *   if (error instanceof HttpError && error.headers['retry-after']) {
 *     // the server said how long to wait
 *   }
 * }
 * ```
 * @source
 */
export class HttpError extends Error {
  readonly status: number;
  readonly statusText: string;
  readonly body?: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly bodySize?: number;
  constructor(status: number, statusText: string, body?: string, details: HttpErrorDetails = {}) {
    super(statusText ? `HTTP Error: ${status} ${statusText}` : `HTTP Error: ${status}`);
    this.name = 'HttpError';
    this.status = status;
    this.statusText = statusText;
    this.body = body;
    this.headers = details.headers ?? {};
    this.bodySize = details.bodySize;
  }
}

/**
 * Reads a human-readable message from anything that can be thrown. A `catch` variable is
 * typed `unknown`, so `error.message` doesn't type-check; this narrows it safely. Used to put
 * the cause in a logger call's message (see the last example).
 * @category Exceptions
 * @param error - Whatever was thrown or rejected with
 * @returns An `Error`'s message (its name when the message is empty), a string as-is, or
 * the string form of anything else; `"Unknown error"` if even that fails
 * @example
 * ```typescript
 * getErrorMessage(new TypeError('bad input')); // 'bad input'
 * getErrorMessage(new Error(''));              // 'Error'
 * getErrorMessage('user_aborted');             // 'user_aborted'
 * getErrorMessage({ code: 1 });                // '[object Object]'
 * getErrorMessage(undefined);                  // 'undefined'
 *
 * // In a logger call, message first and the error itself in the object:
 * logger.warn(`Failed to load: ${getErrorMessage(error)}`, { error });
 * ```
 * @source
 */
export function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message || error.name;
  }
  if (typeof error === 'string') {
    return error;
  }
  try {
    return String(error);
  } catch {
    // e.g. an object with a null prototype has no toString.
    return 'Unknown error';
  }
}

/**
 * True for an `AbortError`, the error a cancelled `fetch` rejects with. A user stop or a
 * search-budget timeout is expected and must not be treated as a supplier failure.
 * @category Exceptions
 * @param error - Whatever was thrown or rejected with
 * @returns `true` when the value is an `Error` named `AbortError`
 * @example
 * ```typescript
 * isAbortError(new DOMException('stop', 'AbortError')); // true
 * isAbortError('user_aborted');                        // false (see isExpectedAbort)
 * ```
 * @source
 */
export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

/**
 * True when something stopped because the search was deliberately aborted: a
 * {@link SearchAbortedError}, an `AbortError`, or one of the bare `SEARCH_ABORT_REASON` strings
 * that a fetch rejects with when `controller.abort(reason)` is given a string. Use it to log
 * such stops at `debug`.
 * @category Exceptions
 * @param error - Whatever was thrown or rejected with
 * @returns `true` for an expected stop, `false` for a real failure
 * @example
 * ```typescript
 * isExpectedAbort(new SearchAbortedError('Stopped'));     // true
 * isExpectedAbort('user_aborted');                       // true
 * isExpectedAbort('time_budget_exceeded');               // true
 * isExpectedAbort(new DOMException('x', 'AbortError'));  // true
 * isExpectedAbort(new TypeError('bad response'));        // false
 * ```
 * @source
 */
export function isExpectedAbort(error: unknown): boolean {
  if (error instanceof SearchAbortedError || isAbortError(error)) {
    return true;
  }
  return typeof error === 'string' && Object.values<string>(SEARCH_ABORT_REASON).includes(error);
}

/**
 * True when a supplier answered `429 Too Many Requests`. That is the supplier throttling us, not
 * a bug here, so callers log it at `warn` instead of `error`.
 * @category Exceptions
 * @param error - Whatever was thrown or rejected with
 * @returns `true` for a {@link SupplierRateLimitError}, or an `HttpError` with status 429
 * @example
 * ```typescript
 * isRateLimited(new SupplierRateLimitError('Throttled'));  // true
 * isRateLimited(new HttpError(429, 'Too Many Requests')); // true
 * isRateLimited(new HttpError(403, 'Forbidden'));         // false
 * isRateLimited(new Error('HTTP Error: 429'));            // false (not an HttpError)
 * ```
 * @source
 */
export function isRateLimited(error: unknown): boolean {
  if (error instanceof SupplierRateLimitError) {
    return true;
  }
  return error instanceof HttpError && error.status === HttpStatus.TOO_MANY_REQUESTS;
}
