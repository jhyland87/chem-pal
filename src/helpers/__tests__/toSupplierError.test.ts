import { HttpError } from '@/helpers/exceptions';
import {
  SearchAbortedError,
  SupplierAuthError,
  SupplierChallengeError,
  SupplierHttpError,
  SupplierNetworkError,
  SupplierParseError,
  SupplierRateLimitError,
  SupplierResponseFormatError,
  SupplierTimeoutError,
  SupplierUnavailableError,
  SupplierUnexpectedError,
} from '@/helpers/supplierErrors';
import {
  describeCloudflareStatus,
  httpErrorOptions,
  isChallengeResponse,
  toSupplierError,
} from '@/helpers/toSupplierError';
import { describe, expect, it } from 'vitest';

const context = { supplier: 'Ambeed', query: 'acetone', url: 'https://a.example/s', method: 'GET' };

describe('isChallengeResponse', () => {
  it('trusts the cf-mitigated header', () => {
    expect(isChallengeResponse(403, { 'cf-mitigated': 'challenge' })).toBe(true);
  });

  it('recognizes a challenge page by its body on a blocked status', () => {
    expect(isChallengeResponse(503, {}, '<title>Just a moment...</title>')).toBe(true);
    expect(isChallengeResponse(403, {}, '<div class="g-recaptcha">CAPTCHA</div>')).toBe(true);
  });

  it("recognizes Cloudflare's 1xxx block pages", () => {
    expect(isChallengeResponse(403, {}, 'error code: 1020')).toBe(true);
    expect(isChallengeResponse(403, {}, '<span>Error code: 1006</span>')).toBe(true);
  });

  it('ignores ordinary error responses', () => {
    expect(isChallengeResponse(403, {}, '{"error":"forbidden"}')).toBe(false);
    expect(isChallengeResponse(403, {})).toBe(false);
    expect(isChallengeResponse(500, {}, 'Just a moment')).toBe(false);
    expect(isChallengeResponse(200, {}, 'Just a moment')).toBe(false);
  });
});

describe('describeCloudflareStatus', () => {
  it.each([520, 521, 522, 523, 524, 525, 526, 530])('explains %i', (status) => {
    expect(describeCloudflareStatus(status)).toEqual(expect.any(String));
  });

  it.each([500, 502, 503, 504, 527, 540])('leaves %i alone', (status) => {
    expect(describeCloudflareStatus(status)).toBeUndefined();
  });
});

describe('httpErrorOptions', () => {
  it('copies the context, response details and cause', () => {
    const cause = new HttpError(540, '');
    const error = new SupplierHttpError('HTTP Error: 540', {
      ...context,
      sentQuery: 'acetone',
      status: 540,
      statusText: 'x',
      body: 'off',
      headers: { server: 'cloudflare' },
      responseSize: 3,
      cause,
    });
    expect(httpErrorOptions(error)).toEqual({
      ...context,
      sentQuery: 'acetone',
      status: 540,
      statusText: 'x',
      body: 'off',
      headers: { server: 'cloudflare' },
      responseSize: 3,
      cause,
    });
  });
});

describe('toSupplierError', () => {
  it.each([520, 521, 522, 523, 524, 525, 526, 530])(
    'treats Cloudflare %i as the supplier being unavailable',
    (status) => {
      const error = new HttpError(status, '', 'error code: ' + status);
      const result = toSupplierError(error, context, 'request');
      expect(result.constructor).toBe(SupplierUnavailableError);
      expect(result.message).toMatch(new RegExp(`^Cloudflare ${status}: `));
      expect(result).toMatchObject({ status, retryable: true, level: 'warn', cause: error });
    },
  );

  it('still treats a Cloudflare challenge on a 5xx status as a bot check', () => {
    const error = new HttpError(520, '', '', { headers: { 'cf-mitigated': 'challenge' } });
    expect(toSupplierError(error, context).constructor).toBe(SupplierChallengeError);
  });

  it('passes a supplier error through, adding only missing context', () => {
    const original = new SupplierResponseFormatError('bad shape', { url: 'https://b.example' });
    const result = toSupplierError(original, context);
    expect(result).toBe(original);
    expect(result.supplier).toBe('Ambeed');
    expect(result.url).toBe('https://b.example');
  });

  it.each([
    [new HttpError(429, 'Too Many Requests'), SupplierRateLimitError],
    [new HttpError(401, 'Unauthorized'), SupplierAuthError],
    [
      new HttpError(403, 'Forbidden', '', { headers: { 'cf-mitigated': 'challenge' } }),
      SupplierChallengeError,
    ],
    [new HttpError(503, 'Unavailable', '<title>Just a moment...</title>'), SupplierChallengeError],
    [new HttpError(403, 'Forbidden', 'nope'), SupplierHttpError],
    [new HttpError(500, 'Server Error'), SupplierHttpError],
  ])('maps %o to its HTTP error class', (error, expected) => {
    const result = toSupplierError(error, context, 'request');
    expect(result.constructor).toBe(expected);
    expect(result.status).toBe(error.status);
    expect(result.cause).toBe(error);
    expect(result.supplier).toBe('Ambeed');
    expect(result.url).toBe('https://a.example/s');
  });

  it('copies the response details from an HttpError', () => {
    const error = new HttpError(429, 'Too Many Requests', 'slow down', {
      headers: { 'retry-after': '30' },
      bodySize: 9,
    });
    const result = toSupplierError(error, context);
    expect(result).toBeInstanceOf(SupplierRateLimitError);
    expect(result.responseSize).toBe(9);
    expect(result).toMatchObject({
      statusText: 'Too Many Requests',
      body: 'slow down',
      retryAfterMs: 30_000,
    });
  });

  it('marks server errors retryable and client errors not', () => {
    expect(toSupplierError(new HttpError(502, 'Bad Gateway'), context).retryable).toBe(true);
    expect(toSupplierError(new HttpError(404, 'Not Found'), context).retryable).toBe(false);
  });

  it('turns aborts into SearchAbortedError', () => {
    const fromString = toSupplierError('user_aborted', context);
    expect(fromString).toBeInstanceOf(SearchAbortedError);
    expect(fromString).toMatchObject({ reason: 'user_aborted' });

    const domError = new DOMException('stopped', 'AbortError');
    const fromDom = toSupplierError(domError, context, 'request');
    expect(fromDom).toBeInstanceOf(SearchAbortedError);
    expect(fromDom.cause).toBe(domError);
  });

  it('turns a timeout into SupplierTimeoutError', () => {
    const result = toSupplierError(new DOMException('too slow', 'TimeoutError'), context);
    expect(result).toBeInstanceOf(SupplierTimeoutError);
  });

  it('treats an unknown error during a request as a network failure', () => {
    const cause = new TypeError('Failed to fetch');
    const result = toSupplierError(cause, context, 'request');
    expect(result.constructor).toBe(SupplierNetworkError);
    expect(result.message).toBe('Failed to fetch');
    expect(result.cause).toBe(cause);
  });

  it('treats an unknown error while processing as unexpected', () => {
    expect(toSupplierError(new TypeError('x is undefined'), context).constructor).toBe(
      SupplierUnexpectedError,
    );
    expect(toSupplierError('some string', context).constructor).toBe(SupplierUnexpectedError);
  });

  it('treats a SyntaxError while processing as a parse failure', () => {
    expect(toSupplierError(new SyntaxError('Unexpected token <'), context)).toBeInstanceOf(
      SupplierParseError,
    );
  });
});
