import { SUPPLIER_ERROR_CODE } from '@/constants/common';
import {
  isSupplierError,
  ProductUnavailableError,
  SearchAbortedError,
  SupplierAuthError,
  SupplierChallengeError,
  SupplierUnavailableError,
  SupplierEmptyResponseError,
  SupplierError,
  SupplierHttpError,
  SupplierNetworkError,
  SupplierParseError,
  SupplierRateLimitError,
  SupplierRequestLimitError,
  SupplierResponseError,
  SupplierResponseFormatError,
  SupplierTimeoutError,
  SupplierUnexpectedError,
} from '@/helpers/supplierErrors';
import { assertNotEmptyResponse } from '@/helpers/supplierErrors';
import { describe, expect, it, vi } from 'vitest';

const CLASSES = [
  [SupplierNetworkError, 'SupplierNetworkError', 'network', 'error', true],
  [SupplierTimeoutError, 'SupplierTimeoutError', 'timeout', 'warn', true],
  [SupplierHttpError, 'SupplierHttpError', 'http', 'error', false],
  [SupplierRateLimitError, 'SupplierRateLimitError', 'rate_limited', 'warn', true],
  [SupplierChallengeError, 'SupplierChallengeError', 'challenge', 'warn', true],
  [SupplierAuthError, 'SupplierAuthError', 'auth', 'error', false],
  [SupplierUnavailableError, 'SupplierUnavailableError', 'unavailable', 'warn', true],
  [SupplierResponseError, 'SupplierResponseError', 'bad_response', 'error', false],
  [SupplierEmptyResponseError, 'SupplierEmptyResponseError', 'empty_response', 'error', false],
  [SupplierParseError, 'SupplierParseError', 'parse', 'error', false],
  [SupplierResponseFormatError, 'SupplierResponseFormatError', 'unexpected_format', 'error', false],
  [SupplierRequestLimitError, 'SupplierRequestLimitError', 'request_limit', 'warn', false],
  [ProductUnavailableError, 'ProductUnavailableError', 'product_unavailable', 'debug', false],
  [SearchAbortedError, 'SearchAbortedError', 'aborted', 'debug', false],
  [SupplierUnexpectedError, 'SupplierUnexpectedError', 'unexpected', 'error', false],
] as const;

describe('SupplierError subclasses', () => {
  it.each(CLASSES)('%o has its name, code, level and retryability', (...row) => {
    const [ErrorClass, name, code, level, retryable] = row;
    const error = new ErrorClass('boom');
    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(SupplierError);
    expect(error.name).toBe(name);
    expect(error.code).toBe(code);
    expect(error.level).toBe(level);
    expect(error.retryable).toBe(retryable);
    expect(error.message).toBe('boom');
  });

  it('gives every class its own code, except the abstract base', () => {
    const codes = CLASSES.map(([, , code]) => code);
    expect(new Set(codes).size).toBe(codes.length);
    expect([...codes].sort()).toEqual(Object.values(SUPPLIER_ERROR_CODE).sort());
  });

  it('starts the stack with the class name, not "Error"', () => {
    expect(new SupplierParseError('bad json').stack).toMatch(/^SupplierParseError: bad json/);
  });

  it('keeps the inheritance chain for instanceof checks', () => {
    expect(new SupplierRateLimitError('x')).toBeInstanceOf(SupplierHttpError);
    expect(new SupplierChallengeError('x')).toBeInstanceOf(SupplierHttpError);
    expect(new SupplierAuthError('x')).toBeInstanceOf(SupplierHttpError);
    expect(new SupplierTimeoutError('x')).toBeInstanceOf(SupplierNetworkError);
    expect(new SupplierParseError('x')).toBeInstanceOf(SupplierResponseError);
    expect(new SupplierResponseFormatError('x')).toBeInstanceOf(SupplierResponseError);
    expect(new SupplierEmptyResponseError('x')).toBeInstanceOf(SupplierResponseError);
    expect(new SupplierParseError('x')).not.toBeInstanceOf(SupplierHttpError);
  });
});

describe('SupplierError fields', () => {
  it('stores the context, the cause and a timestamp', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-02T03:04:05.000Z'));
    const cause = new TypeError('Failed to fetch');
    const error = new SupplierNetworkError('Could not reach the supplier', {
      supplier: 'Ambeed',
      query: 'sodium OR potassium',
      sentQuery: 'sodium',
      url: 'https://www.ambeed.com/search',
      method: 'GET',
      cause,
    });
    vi.useRealTimers();

    expect(error.supplier).toBe('Ambeed');
    expect(error.query).toBe('sodium OR potassium');
    expect(error.sentQuery).toBe('sodium');
    expect(error.url).toBe('https://www.ambeed.com/search');
    expect(error.method).toBe('GET');
    expect(error.cause).toBe(cause);
    expect(error.timestamp).toBe(Date.parse('2026-01-02T03:04:05.000Z'));
    expect(error.status).toBeUndefined();
  });

  it('lets a throw override the level and retryability', () => {
    const error = new SupplierHttpError('gone', { level: 'warn', retryable: true });
    expect(error.level).toBe('warn');
    expect(error.retryable).toBe(true);
  });

  it('carries the response details on HTTP errors', () => {
    const error = new SupplierRateLimitError('slow down', {
      status: 429,
      statusText: 'Too Many Requests',
      body: 'slow down',
      headers: { 'retry-after': '30' },
      retryAfterMs: 30_000,
    });
    expect(error.status).toBe(429);
    expect(error.statusText).toBe('Too Many Requests');
    expect(error.body).toBe('slow down');
    expect(error.headers).toEqual({ 'retry-after': '30' });
    expect(error.retryAfterMs).toBe(30_000);
    expect(new SupplierHttpError('x').headers).toEqual({});
  });

  it('carries the abort reason', () => {
    expect(new SearchAbortedError('stopped', { reason: 'user_aborted' }).reason).toBe(
      'user_aborted',
    );
  });
});

describe('SupplierError.withContext', () => {
  it('fills in missing fields and keeps the ones already set', () => {
    const error = new SupplierParseError('bad json', { url: 'https://a.example/search' });
    const returned = error.withContext({
      supplier: 'Ambeed',
      query: 'acetone',
      url: 'https://other.example',
      status: 200,
    });
    expect(returned).toBe(error);
    expect(error.supplier).toBe('Ambeed');
    expect(error.query).toBe('acetone');
    expect(error.url).toBe('https://a.example/search');
    expect(error.status).toBe(200);
  });
});

describe('SupplierError.toString', () => {
  it('describes the error with every known detail', () => {
    const error = new SupplierChallengeError('Blocked by a bot check', {
      supplier: 'Ambeed',
      method: 'GET',
      url: 'https://www.ambeed.com/search',
      status: 403,
      responseSize: 5123,
      query: 'sodium OR potassium',
      sentQuery: 'sodium',
    });
    expect(String(error)).toBe(
      'SupplierChallengeError [challenge] Ambeed: Blocked by a bot check ' +
        '(GET https://www.ambeed.com/search, status 403, 5123 B, sent "sodium")',
    );
  });

  it('leaves out what is unknown', () => {
    expect(String(new SupplierParseError('bad json'))).toBe('SupplierParseError [parse]: bad json');
    expect(String(new SupplierParseError('bad json', { url: 'https://a.example' }))).toBe(
      'SupplierParseError [parse]: bad json (https://a.example)',
    );
  });
});

describe('SupplierError.toJSON', () => {
  it('returns a plain object that survives JSON.stringify', () => {
    const error = new SupplierRateLimitError('Too many requests', {
      supplier: 'VWR',
      status: 429,
      cause: new Error('HTTP Error: 429'),
    });
    const json = JSON.parse(JSON.stringify(error)) as Record<string, unknown>;
    expect(json).toMatchObject({
      name: 'SupplierRateLimitError',
      code: 'rate_limited',
      level: 'warn',
      message: 'Too many requests',
      retryable: true,
      supplier: 'VWR',
      status: 429,
      cause: 'Error: HTTP Error: 429',
      timestamp: error.timestamp,
      time: new Date(error.timestamp).toISOString(),
    });
    expect(typeof json.stack).toBe('string');
  });

  it('describes non-Error causes', () => {
    expect(new SearchAbortedError('x', { cause: 'user_aborted' }).toJSON().cause).toBe(
      'user_aborted',
    );
    expect(new SupplierParseError('x', { cause: { code: 1 } }).toJSON().cause).toBe('{"code":1}');
    expect(new SupplierParseError('x').toJSON().cause).toBeUndefined();
  });
});

describe('isSupplierError', () => {
  it('accepts supplier errors only', () => {
    expect(isSupplierError(new SupplierParseError('x'))).toBe(true);
    expect(isSupplierError(new TypeError('x'))).toBe(false);
    expect(isSupplierError('user_aborted')).toBe(false);
  });
});

describe('supplier assert functions', () => {
  it.each([
    ['assertResponse', 'SupplierResponseError'],
    ['assertNotEmptyResponse', 'SupplierEmptyResponseError'],
    ['assertParsed', 'SupplierParseError'],
    ['assertResponseFormat', 'SupplierResponseFormatError'],
    ['assertProductAvailable', 'ProductUnavailableError'],
    ['assertExpected', 'SupplierUnexpectedError'],
  ] as const)('%s throws %s only for a falsy condition', async (assertName, errorName) => {
    const errors = await import('@/helpers/supplierErrors');
    const assert: (condition: unknown, message: string, options?: object) => void =
      errors[assertName];

    expect(() => assert(true, 'fine')).not.toThrow();
    expect(() => assert({}, 'fine')).not.toThrow();
    for (const falsy of [false, undefined, null, 0, '']) {
      expect(() => assert(falsy, 'broken', { url: 'https://a.example' })).toThrow(
        errors[errorName],
      );
    }
    try {
      assert(false, 'broken', { url: 'https://a.example', status: 500 });
    } catch (error) {
      expect(error).toMatchObject({ message: 'broken', url: 'https://a.example', status: 500 });
    }
  });

  it('narrows the value it checked', () => {
    const value: string | undefined = ['body'].at(0);
    assertNotEmptyResponse(value, 'No body');
    expect(value.length).toBe(4);
  });
});
