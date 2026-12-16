import { HttpError } from '@/helpers/exceptions';
import { addCapturedResponse, initConsoleApi } from '@/helpers/responseAggregate';
import { Logger } from '@/utils/Logger';

const logger = new Logger('fetch');

/**
 * Response type that extends the standard Response with additional properties
 * for data and request hash tracking.
 * @category Helpers
 * @source
 */
export type FetchDecoratorResponse = Response & { data: unknown; requestHash: string };

// Initialize the console API when in aggregate mode
if (typeof __RESPONSE_AGGREGATE__ !== 'undefined' && __RESPONSE_AGGREGATE__) {
  initConsoleApi();
}

/** Maximum number of characters of an error response body kept on an {@link HttpError}. */
const MAX_ERROR_BODY_LENGTH = 1000;

/**
 * Reads the text of a failed response so callers can see why the server refused the request.
 * @param response - The non-OK response (a clone, so the original stays readable)
 * @returns The body truncated to `MAX_ERROR_BODY_LENGTH` characters and its full size in bytes;
 * both `undefined` if the body is unreadable
 * @example
 * ```typescript
 * await readErrorBody(new Response('INVALID_API_KEY', { status: 400 }));
 * // { body: 'INVALID_API_KEY', bodySize: 15 }
 * ```
 * @source
 */
async function readErrorBody(response: Response): Promise<{ body?: string; bodySize?: number }> {
  try {
    const text = await response.clone().text();
    return {
      body: text.slice(0, MAX_ERROR_BODY_LENGTH),
      bodySize: new TextEncoder().encode(text).length,
    };
  } catch {
    return {};
  }
}

/**
 * Generates a simple hash from a string using the djb2 algorithm.
 * This is a non-cryptographic hash function suitable for request identification.
 *
 * @category Helpers
 * @param str - The string to hash
 * @returns A hexadecimal string representing the hash
 * @example
 * ```typescript
 * const hash = generateSimpleHash("test string");
 * console.log(hash); // "a5d7d2a9"
 * ```
 * @source
 */
export function generateSimpleHash(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash; // Convert to 32bit integer
  }
  return Math.abs(hash).toString(16);
}

/**
 * Generates a unique hash for a request based on its URL, method, headers, and body.
 * This hash can be used to identify and track unique requests.
 *
 * @category Helpers
 * @param input - The request URL or Request object
 * @param options - Optional request configuration
 * @returns A promise that resolves to a unique hash string
 * @example
 * ```typescript
 * // With URL string
 * const hash1 = await generateRequestHash("https://api.example.com/data", {
 *   method: "POST",
 *   headers: { "Content-Type": "application/json" },
 *   body: JSON.stringify({ name: "test" })
 * });
 *
 * // With Request object
 * const request = new Request("https://api.example.com/data", {
 *   method: "POST",
 *   headers: { "Content-Type": "application/json" },
 *   body: JSON.stringify({ name: "test" })
 * });
 * const hash2 = await generateRequestHash(request);
 * ```
 * @source
 */
export async function generateRequestHash(
  input: RequestInfo | URL,
  options?: RequestInit,
): Promise<string> {
  const url = input instanceof Request ? input.url : String(input);
  const method = input instanceof Request ? input.method : options?.method || 'GET';
  const headers = input instanceof Request ? input.headers : options?.headers || {};
  const body = input instanceof Request ? input.body : options?.body || '';
  const contentType =
    input instanceof Request
      ? input.headers.get('content-type') || ''
      : ((headers instanceof Headers
          ? headers.get('content-type')
          : Reflect.get(headers, 'content-type')) ?? '');

  const data = {
    url,
    method,
    headers,
    body,
    contentType,
  };

  const dataString = JSON.stringify(data);
  return generateSimpleHash(dataString);
}

/**
 * Builds the {@link HttpError} for a response with an error status, keeping its headers and the
 * start of its body so the cause (a bot check, a rate limit) can be told from it later. Reads the
 * response's body, so pass a clone if it is needed afterwards.
 * @category Helpers
 * @param response - The failed response
 * @returns The error describing it
 * @example
 * ```typescript
 * const response = new Response('Slow down', { status: 429, headers: { 'retry-after': '30' } });
 * const error = await httpErrorFromResponse(response);
 * error.status;                 // 429
 * error.headers['retry-after']; // '30'
 * ```
 * @source
 */
export async function httpErrorFromResponse(response: Response): Promise<HttpError> {
  const { body, bodySize } = await readErrorBody(response);
  return new HttpError(response.status, response.statusText, body, {
    headers: Object.fromEntries(response.headers.entries()),
    bodySize,
  });
}

/**
 * A decorator function that wraps the native fetch API with additional features:
 * - Automatic response parsing based on content type
 * - Request hash generation for tracking
 * - Error handling
 * - Response cloning to prevent body stream consumption
 *
 * @category Helpers
 * @param input - The request URL or Request object
 * @param init - Optional request configuration
 * @returns A promise that resolves to a FetchDecoratorResponse
 * @throws Error if the response is not ok (status not in 200-299 range)
 * @example
 * ```typescript
 * // Basic GET request
 * const response = await fetchDecorator("https://api.example.com/data");
 * console.log(response.data); // Parsed response data
 * console.log(response.requestHash); // Unique request hash
 *
 * // POST request with JSON body
 * const response = await fetchDecorator("https://api.example.com/data", {
 *   method: "POST",
 *   headers: { "Content-Type": "application/json" },
 *   body: JSON.stringify({ name: "test" })
 * });
 *
 * // Using Request object
 * const request = new Request("https://api.example.com/data", {
 *   method: "POST",
 *   headers: { "Content-Type": "application/json" },
 *   body: JSON.stringify({ name: "test" })
 * });
 * const response = await fetchDecorator(request);
 *
 * // Handling different response types
 * const response = await fetchDecorator("https://api.example.com/data");
 * if (response.headers.get("content-type")?.includes("application/json")) {
 *   // Data is already parsed as JSON
 *   console.log(response.data);
 * } else if (response.headers.get("content-type")?.includes("text/")) {
 *   // Data is already parsed as text
 *   console.log(response.data);
 * } else {
 *   // Data is a Blob
 *   const blob = response.data as Blob;
 *   // Handle blob data
 * }
 * ```
 * @source
 */
export async function fetchDecorator(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<FetchDecoratorResponse> {
  const requestHash = await generateRequestHash(input, init);
  logger.debug(`Request Hash: ${requestHash}`);

  // Clone the request for aggregate capture BEFORE fetch() consumes it.
  // For POST requests, fetch() reads the request body, making it impossible
  // to clone afterward.
  let aggregateRequestClone: Request | undefined;
  if (typeof __RESPONSE_AGGREGATE__ !== 'undefined' && __RESPONSE_AGGREGATE__) {
    aggregateRequestClone =
      input instanceof Request ? input.clone() : new Request(String(input), init);
  }

  const response = await fetch(input, init);
  // So we can return the original response
  const clonedResponse = response.clone();

  // Clone the response for aggregate capture BEFORE the body is transferred
  // to enhancedResponse (which makes the original response disturbed).
  // Done before the !response.ok check so error responses (4xx, 5xx) are also captured.
  let aggregateResponseClone: Response | undefined;
  if (typeof __RESPONSE_AGGREGATE__ !== 'undefined' && __RESPONSE_AGGREGATE__) {
    aggregateResponseClone = response.clone();
  }

  if (!response.ok) {
    // Still capture error responses for mocking in tests
    if (aggregateRequestClone && aggregateResponseClone) {
      await addCapturedResponse(aggregateRequestClone, aggregateResponseClone);
    }
    throw await httpErrorFromResponse(clonedResponse);
  }

  const contentType = clonedResponse.headers.get('content-type') || '';
  let data: unknown;

  try {
    if (contentType.includes('application/json')) {
      data = await clonedResponse.clone().json();
    } else if (contentType.includes('text/') || contentType.includes('json-amazonui-streaming')) {
      data = await clonedResponse.clone().text();
    } else {
      data = await clonedResponse.clone().blob();
    }
  } catch {
    logger.debug('Could not read response as a blob; falling back to text', { clonedResponse });
    data = await clonedResponse.clone().text();
  }

  // Create a new Response object that inherits all prototype methods
  const enhancedResponse = new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });

  // Add our custom properties
  Object.defineProperties(enhancedResponse, {
    data: { value: data },
    requestHash: { value: requestHash },
  });

  // Capture response when in aggregate mode.
  // Awaited to ensure the capture completes before the clones are GC'd.
  if (aggregateRequestClone && aggregateResponseClone) {
    await addCapturedResponse(aggregateRequestClone, aggregateResponseClone);
  }

  // Safe: `data` and `requestHash` were just attached via Object.defineProperties
  // above, but the type system can't track those runtime additions.
  return enhancedResponse as FetchDecoratorResponse;
}
