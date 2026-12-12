import { supplierHealth as healthConfig } from '@/../config.json';
import {
  CACHE,
  type SupplierOutcome,
  type SupplierOutcomeStatus,
  type SupplierSearchTally,
} from '@/constants/common';
import { supplierDisplayNames } from '@/constants/supplierMeta';
import { SUPPLIER_CLASS_NAMES } from '@/constants/suppliers';
import { trackEvent } from '@/helpers/analytics';
import {
  applySearchOutcomes,
  autoDisabledSuppliers,
  classifySupplierRun,
  emptySupplierHealth,
  isSupplierHealthState,
  loadSupplierHealth,
  recordSearchHealth,
  reenableSupplier,
  retryDelayMs,
  suppliersToSkip,
  type SupplierHealthState,
} from '@/helpers/supplierHealth';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const VERSION = '1.0.0';
const MINUTE = 60_000;
const THRESHOLD = healthConfig.failureThreshold;
const [CLASS_A, CLASS_B, CLASS_C, CLASS_D] = SUPPLIER_CLASS_NAMES;
const NAMES = supplierDisplayNames();

/** Builds a request/parse tally, all zero unless overridden. */
const tally = (fields: Partial<SupplierSearchTally> = {}): SupplierSearchTally => ({
  requestsSucceeded: 0,
  requestsFailed: 0,
  parseErrors: 0,
  rateLimitedRequests: 0,
  ...fields,
});

/** Builds one supplier's outcome for a search. */
const outcome = (
  className: string,
  status: SupplierOutcomeStatus,
  resultCount: number,
  fields: Partial<SupplierSearchTally> = {},
): SupplierOutcome => ({ supplier: NAMES[className], status, resultCount, tally: tally(fields) });

/** A search in which the supplier's every request failed. */
const requestsFailed = (className: string) =>
  outcome(className, 'failed', 0, { requestsFailed: 2 });
/** A search in which the supplier answered and returned products. */
const worked = (className: string) => outcome(className, 'ok', 3, { requestsSucceeded: 2 });

/** Applies the same outcomes `times` searches in a row, a minute apart. */
function applyTimes(
  times: number,
  outcomes: SupplierOutcome[],
  start: SupplierHealthState = emptySupplierHealth(VERSION),
) {
  let update = { state: start, disabled: [], recovered: [] } as ReturnType<
    typeof applySearchOutcomes
  >;
  for (let i = 0; i < times; i++) {
    update = applySearchOutcomes(update.state, outcomes, {
      now: (i + 1) * MINUTE,
      version: VERSION,
    });
  }
  return update;
}

describe('classifySupplierRun', () => {
  it.for([
    ['products came back', 'ok', 3, { requestsSucceeded: 2 }, 'healthy'],
    ['no matches and no errors', 'empty', 0, { requestsSucceeded: 2 }, 'healthy'],
    ['every request failed', 'failed', 0, { requestsFailed: 3 }, 'requests_failed'],
    ['requests failed quietly', 'empty', 0, { requestsFailed: 3 }, 'requests_failed'],
    ['answered 429', 'rate_limited', 0, { requestsFailed: 1 }, 'throttled'],
    [
      'throttled without throwing',
      'empty',
      0,
      { requestsFailed: 2, rateLimitedRequests: 2 },
      'throttled',
    ],
    ['parsing threw', 'failed', 0, { requestsSucceeded: 1 }, 'parse_failed'],
    [
      'products failed to parse',
      'empty',
      0,
      { requestsSucceeded: 2, parseErrors: 4 },
      'parse_failed',
    ],
    [
      'parse errors but some products',
      'ok',
      2,
      { requestsSucceeded: 2, parseErrors: 1 },
      'healthy',
    ],
    ['stopped by the user', 'stopped', 0, { requestsFailed: 3 }, undefined],
    ['empty result served from the cache', 'empty', 0, {}, undefined],
    ['results served from the cache', 'ok', 5, {}, undefined],
  ] as const)('%s', ([, status, resultCount, fields, expected]) => {
    expect(classifySupplierRun(outcome(CLASS_A, status, resultCount, fields))).toBe(expected);
  });

  it('ignores an outcome saved without a tally', () => {
    expect(
      classifySupplierRun({ supplier: NAMES[CLASS_A], status: 'failed', resultCount: 0 }),
    ).toBe(undefined);
  });
});

describe('applySearchOutcomes', () => {
  it('keeps searching a supplier below the failure threshold', () => {
    const { state, disabled } = applyTimes(THRESHOLD - 1, [requestsFailed(CLASS_A)]);
    expect(disabled).toEqual([]);
    expect(state.suppliers[CLASS_A]).toMatchObject({ failures: THRESHOLD - 1 });
    expect(suppliersToSkip(state, THRESHOLD * MINUTE, VERSION)).toEqual([]);
  });

  it('switches a supplier off once its failures in a row reach the threshold', () => {
    const { state, disabled } = applyTimes(THRESHOLD, [requestsFailed(CLASS_A), worked(CLASS_B)]);
    expect(disabled).toEqual([
      { supplier: CLASS_A, reason: 'requests_failed', failures: THRESHOLD },
    ]);
    expect(Object.keys(autoDisabledSuppliers(state))).toEqual([CLASS_A]);
    expect(suppliersToSkip(state, THRESHOLD * MINUTE + 1, VERSION)).toEqual([CLASS_A]);
  });

  it('never counts a search with no matches and no errors as a failure', () => {
    const empty = outcome(CLASS_A, 'empty', 0, { requestsSucceeded: 1 });
    const { state, disabled } = applyTimes(THRESHOLD * 3, [empty]);
    expect(disabled).toEqual([]);
    expect(state.suppliers).toEqual({});
  });

  it('switches off a supplier whose requests succeed but whose parsing yields nothing', () => {
    const broken = outcome(CLASS_A, 'empty', 0, { requestsSucceeded: 2, parseErrors: 5 });
    const { disabled } = applyTimes(THRESHOLD, [broken]);
    expect(disabled).toEqual([{ supplier: CLASS_A, reason: 'parse_failed', failures: THRESHOLD }]);
  });

  it('starts the run over after a search that works', () => {
    const almost = applyTimes(THRESHOLD - 1, [requestsFailed(CLASS_A)]);
    const reset = applyTimes(1, [worked(CLASS_A)], almost.state);
    expect(reset.state.suppliers).toEqual({});
    expect(applyTimes(THRESHOLD - 1, [requestsFailed(CLASS_A)], reset.state).disabled).toEqual([]);
  });

  it('leaves the run alone after a search that proves nothing', () => {
    const almost = applyTimes(THRESHOLD - 1, [requestsFailed(CLASS_A)]);
    const stopped = applyTimes(1, [outcome(CLASS_A, 'stopped', 0)], almost.state);
    expect(stopped.state.suppliers[CLASS_A]).toMatchObject({ failures: THRESHOLD - 1 });
  });

  it('does not blame the suppliers when nearly all of them fail at once', () => {
    const outage = [CLASS_A, CLASS_B, CLASS_C, CLASS_D].map(requestsFailed);
    const { state, disabled } = applyTimes(THRESHOLD, outage);
    expect(disabled).toEqual([]);
    expect(state.suppliers).toEqual({});
  });

  it('records nothing while the browser is offline', () => {
    const { state } = applySearchOutcomes(emptySupplierHealth(VERSION), [requestsFailed(CLASS_A)], {
      now: MINUTE,
      version: VERSION,
      offline: true,
    });
    expect(state.suppliers).toEqual({});
  });

  it('skips unknown suppliers', () => {
    const unknown: SupplierOutcome = { ...requestsFailed(CLASS_A), supplier: 'Not A Supplier' };
    expect(applyTimes(THRESHOLD, [unknown]).state.suppliers).toEqual({});
  });
});

describe('recovery', () => {
  const disabledAt = THRESHOLD * MINUTE;
  const off = () => applyTimes(THRESHOLD, [outcome(CLASS_A, 'rate_limited', 0)]).state;

  it('skips a switched-off supplier only until its retry time', () => {
    const wait = retryDelayMs('throttled', 0);
    expect(wait).toBe(healthConfig.retryAfterMinutes.throttled * MINUTE);
    expect(suppliersToSkip(off(), disabledAt + wait - 1, VERSION)).toEqual([CLASS_A]);
    expect(suppliersToSkip(off(), disabledAt + wait, VERSION)).toEqual([]);
  });

  it('switches the supplier back on when the retry works', () => {
    const retry = applySearchOutcomes(off(), [worked(CLASS_A)], {
      now: 99 * MINUTE,
      version: VERSION,
    });
    expect(retry.recovered).toEqual([CLASS_A]);
    expect(retry.state.suppliers).toEqual({});
  });

  it('waits twice as long after a retry that fails, without announcing it again', () => {
    const now = disabledAt + retryDelayMs('throttled', 0);
    const retry = applySearchOutcomes(off(), [outcome(CLASS_A, 'rate_limited', 0)], {
      now,
      version: VERSION,
    });
    expect(retry.disabled).toEqual([]);
    expect(retry.state.suppliers[CLASS_A]).toMatchObject({
      retries: 1,
      retryAt: now + 2 * retryDelayMs('throttled', 0),
    });
  });

  it('caps the wait between retries', () => {
    expect(retryDelayMs('parse_failed', 20)).toBe(healthConfig.maxRetryAfterMinutes * MINUTE);
  });

  it('forgets every record after an extension update', () => {
    expect(suppliersToSkip(off(), disabledAt + 1, '1.0.1')).toEqual([]);
    const next = applySearchOutcomes(off(), [], { now: disabledAt + 1, version: '1.0.1' });
    expect(next.state).toEqual(emptySupplierHealth('1.0.1'));
  });
});

describe('isSupplierHealthState', () => {
  it.for([
    [{ version: VERSION, suppliers: {} }, true],
    [
      {
        version: VERSION,
        suppliers: { [CLASS_A]: { failures: 1, reason: 'throttled', lastFailureAt: 1 } },
      },
      true,
    ],
    [
      {
        version: VERSION,
        suppliers: { [CLASS_A]: { failures: 1, reason: 'nope', lastFailureAt: 1 } },
      },
      false,
    ],
    [{ suppliers: {} }, false],
    [undefined, false],
  ] as const)('%j -> %s', ([value, expected]) => {
    expect(isSupplierHealthState(value)).toBe(expected);
  });
});

describe('stored records', () => {
  const data = new Map<string, unknown>();

  beforeEach(() => {
    data.clear();
    vi.mocked(trackEvent).mockClear();
    const get = async (keys: string[]) =>
      Object.fromEntries(keys.filter((key) => data.has(key)).map((key) => [key, data.get(key)]));
    const set = async (items: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(items)) data.set(key, structuredClone(value));
    };
    vi.stubGlobal('chrome', { storage: { local: { get, set } } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** Runs `times` failing searches for supplier A through the stored records. */
  async function failTimes(times: number) {
    let update = await recordSearchHealth([], 0);
    for (let i = 0; i < times; i++) {
      update = await recordSearchHealth([requestsFailed(CLASS_A)], (i + 1) * MINUTE);
    }
    return update;
  }

  it('persists the run across searches and reports the switch-off to PostHog once', async () => {
    const update = await failTimes(THRESHOLD);
    expect(update.disabled.map(({ supplier }) => supplier)).toEqual([CLASS_A]);
    expect(Object.keys(autoDisabledSuppliers(await loadSupplierHealth()))).toEqual([CLASS_A]);
    expect(trackEvent).toHaveBeenCalledTimes(1);
    expect(trackEvent).toHaveBeenCalledWith('supplier_auto_disabled', {
      supplier: CLASS_A,
      reason: 'requests_failed',
      failures: THRESHOLD,
    });
  });

  it('reports a supplier that recovers on its own', async () => {
    await failTimes(THRESHOLD);
    const { recovered } = await recordSearchHealth([worked(CLASS_A)], 999 * MINUTE);
    expect(recovered).toEqual([CLASS_A]);
    expect(trackEvent).toHaveBeenLastCalledWith('supplier_auto_reenabled', {
      supplier: CLASS_A,
      trigger: 'recovered',
    });
  });

  it('clears the failure record when the user switches the supplier back on', async () => {
    await failTimes(THRESHOLD);
    await reenableSupplier(CLASS_A);

    const state = await loadSupplierHealth();
    expect(state.suppliers).toEqual({});
    expect(suppliersToSkip(state, THRESHOLD * MINUTE + 1, state.version)).toEqual([]);
    expect(trackEvent).toHaveBeenLastCalledWith('supplier_auto_reenabled', {
      supplier: CLASS_A,
      trigger: 'manual',
    });
    // The run starts from zero again.
    expect((await failTimes(THRESHOLD - 1)).disabled).toEqual([]);
  });

  it('ignores records stored by another version', async () => {
    data.set(CACHE.SUPPLIER_HEALTH, {
      version: 'older',
      suppliers: {
        [CLASS_A]: { failures: 9, reason: 'throttled', lastFailureAt: 1, disabledAt: 1 },
      },
    });
    expect((await loadSupplierHealth()).suppliers).toEqual({});
  });
});
