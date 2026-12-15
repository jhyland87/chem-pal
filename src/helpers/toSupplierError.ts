/**
 * Converts whatever a supplier request or parser threw into a {@link SupplierError}, so the
 * code that catches it only ever has one family of errors to branch on.
 * @module
 * @categoryDescription Exceptions
 * @showGroups
 * @showCategories
 */
import { supplierErrors as errorConfig } from '@/../config.json';
import { SEARCH_ABORT_REASON } from '@/constants/common';
import { CloudflareStatus, HttpStatus } from '@/constants/httpStatus';
import { getErrorMessage, HttpError, isAbortError } from '@/helpers/exceptions';
import {
  SearchAbortedError,
  SupplierAuthError,
  SupplierChallengeError,
  SupplierError,
  SupplierHttpError,
  SupplierNetworkError,
  SupplierParseError,
  SupplierRateLimitError,
  SupplierTimeoutError,
  SupplierUnavailableError,
  SupplierUnexpectedError,
  type SupplierErrorContext,
  type SupplierHttpErrorOptions,
} from '@/helpers/supplierErrors';
import type { Logger } from '@/utils/Logger';

const MS_PER_SECOND = 1000;

/**
 * Where the error was caught. During a `request` an unrecognized error means the request
 * itself failed (the network); while `processing` a response it means the supplier class
 * tripped over something.
 * @category Exceptions
 * @group Supplier Errors
 * @source
 */
export type SupplierErrorPhase = 'request' | 'processing';

/**
 * Tells a bot check apart from an ordinary error response. A `cf-mitigated: challenge` header
 * is Cloudflare saying so outright; otherwise a blocked status whose body carries one of the
 * markers in `config.json` (`supplierErrors.challengeBodyMarkers`) counts. That includes
 * Cloudflare's `error code: 10xx` block pages (banned IP, access denied), which arrive as a `403`.
 * @category Exceptions
 * @group Supplier Errors
 * @param status - The HTTP status of the response
 * @param headers - The response headers, keyed by lower-case name
 * @param body - The response body, or the start of it
 * @returns `true` when the response is a challenge page and not the supplier's own answer
 * @example
 * ```typescript
 * isChallengeResponse(403, { 'cf-mitigated': 'challenge' });            // true
 * isChallengeResponse(503, {}, '<title>Just a moment...</title>');      // true
 * isChallengeResponse(403, {}, 'error code: 1020');                     // true
 * isChallengeResponse(403, {}, '{"error":"forbidden"}');                // false
 * isChallengeResponse(200, {}, '<title>Just a moment...</title>');      // false
 * ```
 * @source
 */
export function isChallengeResponse(
  status: number,
  headers: Readonly<Record<string, string>> = {},
  body?: string,
): boolean {
  if (headers['cf-mitigated'] === 'challenge') {
    return true;
  }
  if (!errorConfig.challengeStatuses.includes(status) || body === undefined) {
    return false;
  }
  const text = body.toLowerCase();
  return errorConfig.challengeBodyMarkers.some((marker) => text.includes(marker));
}

/**
 * What each of Cloudflare's own statuses says about the site behind it, for the error message.
 * @source
 */
const CLOUDFLARE_STATUS_TEXT: Readonly<Record<number, string>> = {
  [CloudflareStatus.UNKNOWN_ERROR]: 'the server sent Cloudflare an unknown or empty response',
  [CloudflareStatus.WEB_SERVER_DOWN]: 'the server refused the connection from Cloudflare',
  [CloudflareStatus.CONNECTION_TIMED_OUT]: 'Cloudflare timed out connecting to the server',
  [CloudflareStatus.ORIGIN_UNREACHABLE]: 'Cloudflare could not reach the server',
  [CloudflareStatus.TIMEOUT_OCCURRED]: 'the server did not answer Cloudflare in time',
  [CloudflareStatus.SSL_HANDSHAKE_FAILED]: 'the TLS handshake with the server failed',
  [CloudflareStatus.INVALID_SSL_CERTIFICATE]: "the server's TLS certificate is invalid",
  [CloudflareStatus.ORIGIN_DNS_ERROR]: "Cloudflare could not resolve the server's hostname",
};

/**
 * Explains one of Cloudflare's own status codes, which mean Cloudflare is up but the supplier's
 * server behind it is not.
 * @category Exceptions
 * @group Supplier Errors
 * @param status - The HTTP status of the response
 * @returns What went wrong at the supplier's server, or `undefined` for any other status
 * @example
 * ```typescript
 * describeCloudflareStatus(522); // 'Cloudflare timed out connecting to the server'
 * describeCloudflareStatus(530); // "Cloudflare could not resolve the server's hostname"
 * describeCloudflareStatus(503); // undefined
 * ```
 * @source
 */
export function describeCloudflareStatus(status: number): string | undefined {
  return CLOUDFLARE_STATUS_TEXT[status];
}

/**
 * Copies a failed response's details off an HTTP error, for rebuilding it as a narrower class.
 * @category Exceptions
 * @group Supplier Errors
 * @param error - The error to copy from
 * @returns Its context and response details, with the same `cause`
 * @example
 * ```typescript
 * // A platform base turning its own status code into a specific error:
 * if (error.status === 540) {
 *   return new SupplierUnavailableError('Shopify 540: temporarily disabled', httpErrorOptions(error));
 * }
 * ```
 * @source
 */
export function httpErrorOptions(error: SupplierHttpError): SupplierHttpErrorOptions {
  return {
    supplier: error.supplier,
    query: error.query,
    sentQuery: error.sentQuery,
    url: error.url,
    method: error.method,
    status: error.status,
    responseSize: error.responseSize,
    statusText: error.statusText,
    body: error.body,
    headers: error.headers,
    cause: error.cause,
  };
}

/**
 * Reads a `Retry-After` header, which is either a number of seconds or an HTTP date.
 * @param value - The header value, if the response had one
 * @returns The wait in milliseconds, or `undefined` when absent or unreadable
 * @example
 * ```typescript
 * parseRetryAfter('30');                            // 30000
 * parseRetryAfter('Wed, 21 Oct 2026 07:28:00 GMT'); // milliseconds until then (0 if past)
 * parseRetryAfter(undefined);                       // undefined
 * ```
 * @source
 */
function parseRetryAfter(value?: string): number | undefined {
  if (value === undefined || value.trim() === '') {
    return undefined;
  }
  const seconds = Number(value);
  if (Number.isFinite(seconds)) {
    return Math.max(0, seconds * MS_PER_SECOND);
  }
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
}

/**
 * Picks the {@link SupplierHttpError} subclass that matches a failed response.
 * @param error - The transport error from `fetchDecorator`
 * @param context - Where the request was made
 * @returns A rate-limit, challenge, unavailable or auth error when the response is one, else the
 * base class
 * @example
 * ```typescript
 * fromHttpError(new HttpError(429, 'Too Many Requests'), {}); // SupplierRateLimitError
 * fromHttpError(new HttpError(401, 'Unauthorized'), {});      // SupplierAuthError
 * fromHttpError(new HttpError(522, ''), {});                  // SupplierUnavailableError
 * fromHttpError(new HttpError(500, 'Server Error'), {});      // SupplierHttpError (retryable)
 * ```
 * @source
 */
function fromHttpError(error: HttpError, context: SupplierErrorContext): SupplierHttpError {
  const options: SupplierHttpErrorOptions = {
    ...context,
    status: error.status,
    statusText: error.statusText,
    body: error.body,
    headers: error.headers,
    responseSize: error.bodySize,
    cause: error,
  };
  if (error.status === HttpStatus.TOO_MANY_REQUESTS) {
    return new SupplierRateLimitError(error.message, {
      ...options,
      retryAfterMs: parseRetryAfter(error.headers['retry-after']),
    });
  }
  if (isChallengeResponse(error.status, error.headers, error.body)) {
    return new SupplierChallengeError(error.message, options);
  }
  const cloudflare = describeCloudflareStatus(error.status);
  if (cloudflare !== undefined) {
    return new SupplierUnavailableError(`Cloudflare ${error.status}: ${cloudflare}`, options);
  }
  if (error.status === HttpStatus.UNAUTHORIZED) {
    return new SupplierAuthError(error.message, options);
  }
  return new SupplierHttpError(error.message, {
    ...options,
    retryable: error.status >= HttpStatus.INTERNAL_SERVER_ERROR,
  });
}

/**
 * Converts anything thrown while talking to a supplier into a {@link SupplierError} carrying
 * the given context. An error that already is one is returned as-is with the missing context
 * filled in, so calling this at several levels is safe.
 * @category Exceptions
 * @group Supplier Errors
 * @param error - Whatever was thrown or rejected with
 * @param context - The supplier, query and request the error belongs to
 * @param phase - Whether it was caught around a request or while processing a response
 * @returns The same error with context added, or a new `SupplierError` wrapping it as `cause`
 * @example
 * ```typescript
 * const context = { supplier: 'Ambeed', query: 'acetone', url: 'https://www.ambeed.com/s' };
 *
 * toSupplierError(new HttpError(429, 'Too Many Requests'), context); // SupplierRateLimitError
 * toSupplierError(new HttpError(500, 'Server Error'), context);      // SupplierHttpError
 * toSupplierError('user_aborted', context);                          // SearchAbortedError
 * toSupplierError(new TypeError('Failed to fetch'), context, 'request'); // SupplierNetworkError
 * toSupplierError(new TypeError('x is undefined'), context);         // SupplierUnexpectedError
 * toSupplierError(new SyntaxError('Unexpected token <'), context);   // SupplierParseError
 *
 * try {
 *   return await fetchDecorator(url);
 * } catch (error) {
 *   throw toSupplierError(error, context, 'request');
 * }
 * ```
 * @source
 */
export function toSupplierError(
  error: unknown,
  context: SupplierErrorContext,
  phase: SupplierErrorPhase = 'processing',
): SupplierError {
  if (error instanceof SupplierError) {
    return error.withContext(context);
  }
  if (isAbortError(error)) {
    return new SearchAbortedError(getErrorMessage(error), { ...context, cause: error });
  }
  // `controller.abort(reason)` with a string makes fetch reject with that bare string.
  if (typeof error === 'string' && Object.values<string>(SEARCH_ABORT_REASON).includes(error)) {
    return new SearchAbortedError(`Search aborted: ${error}`, { ...context, reason: error });
  }
  if (error instanceof HttpError) {
    return fromHttpError(error, context);
  }
  const message = getErrorMessage(error);
  if (error instanceof Error && error.name === 'TimeoutError') {
    return new SupplierTimeoutError(message, { ...context, cause: error });
  }
  if (phase === 'request') {
    return new SupplierNetworkError(message, { ...context, cause: error });
  }
  if (error instanceof SyntaxError) {
    return new SupplierParseError(message, { ...context, cause: error });
  }
  return new SupplierUnexpectedError(message, { ...context, cause: error });
}

/**
 * Logs a {@link SupplierError} at its own `level`, with the request and response details
 * alongside the error itself so they reach remote logs as searchable attributes.
 * @category Exceptions
 * @group Supplier Errors
 * @param logger - The logger to write to
 * @param message - What happened, as a short phrase (the error's message is appended)
 * @param error - The error being reported
 * @param details - Anything else worth logging with it
 * @example
 * ```typescript
 * logSupplierError(this.logger, 'Error executing supplier', error);
 * // SupplierRateLimitError  -> logger.warn('Error executing supplier: HTTP Error: 429', {...})
 * // SearchAbortedError      -> logger.debug(...)
 * // SupplierParseError      -> logger.error(...)
 * ```
 * @source
 */
export function logSupplierError(
  logger: Logger,
  message: string,
  error: SupplierError,
  details: Readonly<Record<string, unknown>> = {},
): void {
  const text = `${message}: ${error.message}`;
  const context = {
    error,
    code: error.code,
    supplier: error.supplier,
    sentQuery: error.sentQuery,
    url: error.url,
    method: error.method,
    status: error.status,
    responseSize: error.responseSize,
    ...details,
  };
  switch (error.level) {
    case 'debug':
      logger.debug(text, { ...context });
      return;
    case 'warn':
      logger.warn(text, { ...context });
      return;
    default:
      logger.error(text, { ...context });
  }
}
