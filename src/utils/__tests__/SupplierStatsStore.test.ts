import {
  resetChromeStorageMock,
  restoreChromeStorageMock,
  setupChromeStorageMock,
} from '@/__fixtures__/helpers/chrome/storageMock';
import {
  SearchAbortedError,
  SupplierParseError,
  SupplierRateLimitError,
} from '@/helpers/supplierErrors';
import { emitSupplierEvent, SUPPLIER_EVENT } from '@/events/supplierEvents';
import { toDateKey } from '@/helpers/supplierStats';
import {
  clearSupplierStats,
  putRecentSupplierStatsRuns,
  putSupplierStatsEntry,
} from '@/utils/idbCache';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  beginStatsRun,
  clearStats,
  flushPendingStats,
  getRecentRuns,
  getStats,
  incrementException,
  incrementFailure,
  incrementParseError,
  incrementProductCount,
  incrementSearchQueryCount,
  incrementSuccess,
  startStatsRecording,
} from '../SupplierStatsStore';

describe('SupplierStatsStore', () => {
  beforeAll(() => {
    setupChromeStorageMock();
  });

  beforeEach(async () => {
    resetChromeStorageMock();
    await clearSupplierStats();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  afterAll(() => {
    restoreChromeStorageMock();
  });

  /** Helper: advance timers and flush microtasks to let the debounced flush complete */
  const flushStore = async () => {
    vi.advanceTimersByTime(600); // past the 500ms FLUSH_DELAY_MS
    // Allow promises in the flush chain to resolve
    await vi.runAllTimersAsync();
  };

  it('returns empty stats when nothing has been recorded', async () => {
    vi.useRealTimers();
    const stats = await getStats();
    expect(stats).toEqual({});
  });

  it('increments searchQueryCount for a supplier', async () => {
    incrementSearchQueryCount('Carolina');
    await flushStore();

    vi.useRealTimers();
    const stats = await getStats();
    // Local calendar day — the store keys buckets locally so "Today" in the
    // stats panel matches the user's day, not UTC's.
    const today = toDateKey(new Date());

    expect(stats[today]).toBeDefined();
    expect(stats[today]['Carolina']).toBeDefined();
    expect(stats[today]['Carolina'].searchQueryCount).toBe(1);
  });

  it('increments successCount for a supplier', async () => {
    incrementSuccess('Ambeed');
    incrementSuccess('Ambeed');
    incrementSuccess('Ambeed');
    await flushStore();

    vi.useRealTimers();
    const stats = await getStats();
    // Local calendar day — the store keys buckets locally so "Today" in the
    // stats panel matches the user's day, not UTC's.
    const today = toDateKey(new Date());

    expect(stats[today]['Ambeed'].successCount).toBe(3);
  });

  describe('recording from supplier events', () => {
    const emitAll = () => {
      emitSupplierEvent(SUPPLIER_EVENT.SEARCH_STARTED, { supplier: 'Ambeed' });
      emitSupplierEvent(SUPPLIER_EVENT.REQUEST_SUCCEEDED, { supplier: 'Ambeed' });
      emitSupplierEvent(SUPPLIER_EVENT.REQUEST_FAILED, { supplier: 'Ambeed' });
      emitSupplierEvent(SUPPLIER_EVENT.PRODUCT_FETCHED, { supplier: 'Ambeed' });
      emitSupplierEvent(SUPPLIER_EVENT.PARSE_FAILED, { supplier: 'Ambeed' });
      emitSupplierEvent(SUPPLIER_EVENT.ERROR, {
        supplier: 'Ambeed',
        error: new SupplierParseError('Bad JSON'),
      });
    };

    it('records nothing until recording is started', async () => {
      emitAll();
      vi.useRealTimers();

      expect(await getStats()).toEqual({});
    });

    it('counts each event once recording is started', async () => {
      const stop = startStatsRecording();
      emitAll();
      stop();
      vi.useRealTimers();

      const stats = await getStats();
      expect(stats[toDateKey(new Date())].Ambeed).toEqual({
        searchQueryCount: 1,
        successCount: 1,
        failureCount: 1,
        uniqueProductCount: 1,
        parseErrorCount: 1,
        exceptionCounts: { parse: 1 },
      });
    });

    it('stops counting when recording is stopped', async () => {
      startStatsRecording()();
      emitAll();
      vi.useRealTimers();

      expect(await getStats()).toEqual({});
    });

    it('subscribes only once however often it is started', async () => {
      const stop = startStatsRecording();
      expect(startStatsRecording()).toBe(stop);
      emitSupplierEvent(SUPPLIER_EVENT.REQUEST_SUCCEEDED, { supplier: 'Ambeed' });
      stop();
      vi.useRealTimers();

      const stats = await getStats();
      expect(stats[toDateKey(new Date())].Ambeed.successCount).toBe(1);
    });
  });

  it('increments failureCount for a supplier', async () => {
    incrementFailure('LibertySci');
    incrementFailure('LibertySci');
    await flushStore();

    vi.useRealTimers();
    const stats = await getStats();
    // Local calendar day — the store keys buckets locally so "Today" in the
    // stats panel matches the user's day, not UTC's.
    const today = toDateKey(new Date());

    expect(stats[today]['LibertySci'].failureCount).toBe(2);
  });

  it('increments uniqueProductCount for a supplier', async () => {
    incrementProductCount('Macklin');
    incrementProductCount('Macklin');
    incrementProductCount('Macklin');
    incrementProductCount('Macklin');
    incrementProductCount('Macklin');
    await flushStore();

    vi.useRealTimers();
    const stats = await getStats();
    // Local calendar day — the store keys buckets locally so "Today" in the
    // stats panel matches the user's day, not UTC's.
    const today = toDateKey(new Date());

    expect(stats[today]['Macklin'].uniqueProductCount).toBe(5);
  });

  it('increments parseErrorCount for a supplier', async () => {
    incrementParseError('Himedia');
    await flushStore();

    vi.useRealTimers();
    const stats = await getStats();
    // Local calendar day — the store keys buckets locally so "Today" in the
    // stats panel matches the user's day, not UTC's.
    const today = toDateKey(new Date());

    expect(stats[today]['Himedia'].parseErrorCount).toBe(1);
  });

  describe('incrementException', () => {
    /** Flushes and reads back one supplier's stats for today. */
    const readToday = async (supplier: string) => {
      await flushStore();
      vi.useRealTimers();
      const stats = await getStats();
      return stats[toDateKey(new Date())]?.[supplier];
    };

    it('counts errors under their code, alongside the plain counters', async () => {
      incrementFailure('Ambeed');
      incrementException('Ambeed', new SupplierRateLimitError('429'));
      incrementException('Ambeed', new SupplierRateLimitError('429'));
      incrementException('Ambeed', new SupplierParseError('bad json'));

      const day = await readToday('Ambeed');
      expect(day?.failureCount).toBe(1);
      expect(day?.exceptionCounts).toEqual({ rate_limited: 2, parse: 1 });
    });

    it('counts the same error instance only once', async () => {
      const error = new SupplierParseError('bad json');
      incrementException('Ambeed', error);
      incrementException('Ambeed', error);
      incrementException('Ambeed', error);

      expect((await readToday('Ambeed'))?.exceptionCounts).toEqual({ parse: 1 });
    });

    it('does not count a stopped search', async () => {
      incrementException('Ambeed', new SearchAbortedError('stopped'));

      expect(await readToday('Ambeed')).toBeUndefined();
    });

    it('adds to a day that was stored before exceptions were counted', async () => {
      const today = toDateKey(new Date());
      // The IndexedDB mock resolves on real timers.
      vi.useRealTimers();
      await putSupplierStatsEntry(today, {
        Ambeed: {
          searchQueryCount: 4,
          successCount: 3,
          failureCount: 1,
          uniqueProductCount: 2,
          parseErrorCount: 0,
        },
      });
      vi.useFakeTimers();
      incrementException('Ambeed', new SupplierParseError('bad json'));

      const day = await readToday('Ambeed');
      expect(day?.searchQueryCount).toBe(4);
      expect(day?.exceptionCounts).toEqual({ parse: 1 });
    });
  });

  describe('recent runs', () => {
    it('records each search run separately, alongside the day totals', async () => {
      const now = Date.now();
      vi.setSystemTime(now - 10 * 60_000);
      beginStatsRun();
      incrementSuccess('Ambeed');
      incrementSuccess('Ambeed');
      vi.setSystemTime(now);
      beginStatsRun();
      incrementSuccess('Ambeed');
      incrementException('Ambeed', new SupplierParseError('Bad JSON'));
      vi.useRealTimers();

      const runs = await getRecentRuns();
      const stats = await getStats();

      expect(runs.map((run) => run.suppliers.Ambeed.successCount)).toEqual([2, 1]);
      expect(runs[1].suppliers.Ambeed.exceptionCounts).toEqual({ parse: 1 });
      expect(runs[0].startedAt).toBeLessThan(runs[1].startedAt);
      const total = Object.values(stats).reduce(
        (sum, dayStats) => sum + (dayStats.Ambeed?.successCount ?? 0),
        0,
      );
      expect(total).toBe(3);
    });

    it('keeps the recent-runs row out of the day stats', async () => {
      beginStatsRun();
      incrementSuccess('Ambeed');
      vi.useRealTimers();

      expect(Object.keys(await getStats())).toEqual([toDateKey(new Date())]);
    });

    it('drops runs older than the window but always keeps the newest', async () => {
      vi.useRealTimers();
      const now = Date.now();
      await putRecentSupplierStatsRuns([
        { startedAt: now - 3 * 3_600_000, suppliers: {} },
        { startedAt: now - 2 * 3_600_000, suppliers: {} },
      ]);
      beginStatsRun();
      incrementSuccess('Ambeed');
      const afterNewRun = await getRecentRuns();
      expect(afterNewRun).toHaveLength(1);
      expect(afterNewRun[0].suppliers.Ambeed.successCount).toBe(1);
    });

    it('clearStats removes the recent runs', async () => {
      beginStatsRun();
      incrementSuccess('Ambeed');
      vi.useRealTimers();
      await flushPendingStats();

      await clearStats();

      expect(await getRecentRuns()).toEqual([]);
    });
  });

  it('tracks multiple suppliers independently', async () => {
    incrementSuccess('Carolina');
    incrementSuccess('Carolina');
    incrementSuccess('Ambeed');
    incrementFailure('Ambeed');
    incrementParseError('LibertySci');
    await flushStore();

    vi.useRealTimers();
    const stats = await getStats();
    // Local calendar day — the store keys buckets locally so "Today" in the
    // stats panel matches the user's day, not UTC's.
    const today = toDateKey(new Date());

    expect(stats[today]['Carolina'].successCount).toBe(2);
    expect(stats[today]['Carolina'].failureCount).toBe(0);
    expect(stats[today]['Ambeed'].successCount).toBe(1);
    expect(stats[today]['Ambeed'].failureCount).toBe(1);
    expect(stats[today]['LibertySci'].parseErrorCount).toBe(1);
  });

  it('initializes all fields to zero for new supplier entries', async () => {
    incrementSuccess('NewSupplier');
    await flushStore();

    vi.useRealTimers();
    const stats = await getStats();
    // Local calendar day — the store keys buckets locally so "Today" in the
    // stats panel matches the user's day, not UTC's.
    const today = toDateKey(new Date());
    const entry = stats[today]['NewSupplier'];

    expect(entry.searchQueryCount).toBe(0);
    expect(entry.successCount).toBe(1);
    expect(entry.failureCount).toBe(0);
    expect(entry.uniqueProductCount).toBe(0);
    expect(entry.parseErrorCount).toBe(0);
  });

  it('clearStats removes all data', async () => {
    incrementSuccess('Carolina');
    await flushStore();

    vi.useRealTimers();
    await clearStats();
    const stats = await getStats();

    expect(stats).toEqual({});
  });

  it('batches rapid concurrent increments correctly', async () => {
    // Simulate many rapid increments that would cause race conditions
    // with a naive read-modify-write approach
    for (let i = 0; i < 20; i++) {
      incrementSuccess('RapidTest');
    }
    await flushStore();

    vi.useRealTimers();
    const stats = await getStats();
    // Local calendar day — the store keys buckets locally so "Today" in the
    // stats panel matches the user's day, not UTC's.
    const today = toDateKey(new Date());

    expect(stats[today]['RapidTest'].successCount).toBe(20);
  });

  it('stores data keyed by date in IndexedDB', async () => {
    incrementSuccess('TestSupplier');
    await flushStore();

    vi.useRealTimers();
    const stats = await getStats();
    // Local calendar day — the store keys buckets locally so "Today" in the
    // stats panel matches the user's day, not UTC's.
    const today = toDateKey(new Date());

    // Verify the date key is in YYYY-MM-DD format
    expect(stats[today]).toBeDefined();
    expect(today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(stats[today]['TestSupplier'].successCount).toBe(1);
  });

  it('flushPendingStats writes buffered increments without waiting for the debounce timer', async () => {
    incrementSuccess('EagerFlush');
    // Real timers so fake-indexeddb's internal scheduling can actually run;
    // the point under test is that flushPendingStats doesn't need the 500ms
    // FLUSH_DELAY_MS timer advanced to take effect.
    vi.useRealTimers();
    await flushPendingStats();

    const stats = await getStats();
    const today = toDateKey(new Date());

    expect(stats[today]['EagerFlush'].successCount).toBe(1);
  });

  it('flushes buffered increments when the document becomes hidden', async () => {
    incrementSuccess('HiddenFlush');
    vi.useRealTimers();
    // No debounce wait — this simulates the popup closing before the timer fires.
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    try {
      document.dispatchEvent(new Event('visibilitychange'));
      // The listener's flush is fire-and-forget; give its promise chain a tick to settle.
      await new Promise((resolve) => setTimeout(resolve, 50));
    } finally {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    }

    const stats = await getStats();
    const today = toDateKey(new Date());

    expect(stats[today]['HiddenFlush'].successCount).toBe(1);
  });
});
