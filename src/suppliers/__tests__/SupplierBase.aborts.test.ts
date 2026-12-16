// ProductBuilder must be imported before SupplierBase/SupplierLabStuff (module-init cycle).
import '@/utils/ProductBuilder';
import { HttpError, isExpectedAbort } from '@/helpers/exceptions';
import {
  SearchAbortedError,
  SupplierHttpError,
  SupplierNetworkError,
  SupplierParseError,
  SupplierRateLimitError,
} from '@/helpers/supplierErrors';
import { Logger } from '@/utils/Logger';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SupplierLabStuff } from '../SupplierLabStuff';

/** The protected request methods under test. */
type Internals = {
  fetch: (url: string, init: unknown) => Promise<unknown>;
  httpGet: (options: { path: string }) => Promise<unknown>;
  httpGetHtml: (options: { path: string }) => Promise<unknown>;
  httpGetJson: (options: { path: string }) => Promise<unknown>;
};

/** A supplier with its own controller, plus the internals the tests drive. */
function makeSupplier() {
  const controller = new AbortController();
  const supplier = new SupplierLabStuff('acetone', 5, controller);
  return { controller, internals: supplier as unknown as Internals };
}

describe('SupplierBase abort handling', () => {
  let debug: ReturnType<typeof vi.spyOn>;
  let error: ReturnType<typeof vi.spyOn>;
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    // jsdom's AbortSignal isn't the one Node's Request accepts, and httpGet only reads `.url`
    // from the request it builds, so a minimal stand-in keeps these tests off the network layer.
    vi.stubGlobal(
      'Request',
      class FakeRequest {
        constructor(
          public readonly url: string,
          public readonly init?: unknown,
        ) {}
      },
    );
    debug = vi.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('httpGet', () => {
    it.each([
      ['the time budget elapsing', 'time_budget_exceeded'],
      ['the user stopping the search', 'user_aborted'],
      ['an AbortError', new DOMException('stop', 'AbortError')],
    ])('rethrows %s as a SearchAbortedError without logging an error', async (_label, thrown) => {
      const { controller, internals } = makeSupplier();
      vi.spyOn(internals, 'fetch').mockRejectedValue(thrown);

      const failure = await internals.httpGet({ path: '/x' }).catch((caught: unknown) => caught);

      expect(failure).toBeInstanceOf(SearchAbortedError);
      expect(isExpectedAbort(failure)).toBe(true);
      expect(controller.signal.aborted).toBe(false);
      expect(error).not.toHaveBeenCalled();
    });

    it('rethrows a failed request as a network error carrying the supplier, query and URL', async () => {
      const { internals } = makeSupplier();
      const cause = new TypeError('socket closed');
      vi.spyOn(internals, 'fetch').mockRejectedValue(cause);

      const failure = await internals.httpGet({ path: '/x' }).catch((caught: unknown) => caught);

      expect(failure).toBeInstanceOf(SupplierNetworkError);
      expect(failure).toMatchObject({
        message: 'socket closed',
        supplier: 'LabStuff',
        query: 'acetone',
        cause,
      });
      expect((failure as SupplierNetworkError).url).toContain('/x');
    });

    it('skips the request entirely once the search has been aborted', async () => {
      const { controller, internals } = makeSupplier();
      const fetchSpy = vi.spyOn(internals, 'fetch');
      controller.abort('user_aborted');

      const failure = await internals.httpGet({ path: '/x' }).catch((caught: unknown) => caught);

      expect(fetchSpy).not.toHaveBeenCalled();
      expect(failure).toBeInstanceOf(SearchAbortedError);
      expect(failure).toMatchObject({ reason: 'user_aborted', method: 'GET' });
    });
  });

  describe('rate limiting', () => {
    it('warns once about a 429 and rethrows it as a SupplierRateLimitError', async () => {
      const { internals } = makeSupplier();
      vi.spyOn(internals, 'fetch').mockRejectedValue(new HttpError(429, 'Too Many Requests'));

      await expect(internals.httpGet({ path: '/x' })).rejects.toBeInstanceOf(
        SupplierRateLimitError,
      );

      expect(warn).toHaveBeenCalledWith(
        'Rate limited during fetch: HTTP Error: 429 Too Many Requests',
        { error: expect.any(SupplierRateLimitError) },
      );
      expect(error).not.toHaveBeenCalled();
    });

    it('rethrows other HTTP failures, such as a 403, with their status', async () => {
      const { internals } = makeSupplier();
      vi.spyOn(internals, 'fetch').mockRejectedValue(new HttpError(403, 'Forbidden'));

      const failure = await internals.httpGet({ path: '/x' }).catch((caught: unknown) => caught);

      expect(failure).toBeInstanceOf(SupplierHttpError);
      expect(failure).toMatchObject({ status: 403, statusText: 'Forbidden', code: 'http' });
      expect(warn).not.toHaveBeenCalled();
    });
  });

  describe('httpGetHtml', () => {
    it('throws a SupplierParseError when the response is not HTML', async () => {
      const { internals } = makeSupplier();
      vi.spyOn(internals, 'httpGet').mockResolvedValue(
        new Response('{}', { headers: { 'Content-Type': 'application/json' } }),
      );

      const failure = await internals
        .httpGetHtml({ path: '/x' })
        .catch((caught: unknown) => caught);

      expect(failure).toBeInstanceOf(SupplierParseError);
      expect(failure).toMatchObject({
        message: 'GET response is not HTML',
        supplier: 'LabStuff',
        method: 'GET',
        status: 200,
      });
    });
  });

  describe('httpGetJson', () => {
    it('throws a SupplierParseError when the response is not JSON', async () => {
      const { internals } = makeSupplier();
      vi.spyOn(internals, 'httpGet').mockResolvedValue(
        new Response('<html></html>', {
          headers: { 'Content-Type': 'text/html', 'Content-Length': '13' },
        }),
      );

      const failure = await internals
        .httpGetJson({ path: '/x' })
        .catch((caught: unknown) => caught);

      expect(failure).toBeInstanceOf(SupplierParseError);
      expect(failure).toMatchObject({
        message: 'GET response is not JSON',
        status: 200,
        responseSize: 13,
      });
      expect(error).not.toHaveBeenCalled();
    });

    it('lets an abort from httpGet through unchanged', async () => {
      const { internals } = makeSupplier();
      const aborted = new SearchAbortedError('Search aborted: user_aborted');
      vi.spyOn(internals, 'httpGet').mockRejectedValue(aborted);

      await expect(internals.httpGetJson({ path: '/x' })).rejects.toBe(aborted);
    });
  });
});
