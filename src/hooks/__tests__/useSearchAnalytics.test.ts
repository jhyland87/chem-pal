import { emitSearchEvent, SearchEvent } from '@/events/searchEvents';
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const trackEvent = vi.fn();
vi.mock('@/helpers/analytics', () => ({ trackEvent: (...args: unknown[]) => trackEvent(...args) }));

const { useSearchAnalytics } = await import('@/hooks/useSearchAnalytics');

/** Outcome payload shared by the terminal-event cases. */
const OUTCOME = { count: 7, durationMs: 1240, suppliersQueried: 8, suppliersCompleted: 2 };

/** The PostHog properties {@link OUTCOME} maps to, for a search of "acetone". */
const OUTCOME_PARAMS = {
  search_term: 'acetone',
  result_count: 7,
  duration_ms: 1240,
  suppliers_queried: 8,
  suppliers_completed: 2,
  exception_count: 0,
  exceptions_by_type: {},
  exceptions_by_supplier: {},
};

/** What the suppliers threw during the search, as a terminal event carries it. */
const EXCEPTIONS = {
  total: 3,
  byType: { rate_limited: 2, parse: 1 },
  bySupplier: { Ambeed: { rate_limited: 2 }, VWR: { parse: 1 } },
};

/** The PostHog properties {@link EXCEPTIONS} maps to. */
const EXCEPTION_PARAMS = {
  exception_count: 3,
  exceptions_by_type: { rate_limited: 2, parse: 1 },
  exceptions_by_supplier: { Ambeed: { rate_limited: 2 }, VWR: { parse: 1 } },
};

describe('useSearchAnalytics', () => {
  afterEach(() => {
    trackEvent.mockReset();
  });

  it('maps STARTED to search_query and a clean COMPLETED to search_results', () => {
    renderHook(() => useSearchAnalytics());

    emitSearchEvent(SearchEvent.STARTED, { query: '  acetone  ' });
    expect(trackEvent).toHaveBeenCalledWith('search_query', { search_term: 'acetone' });

    emitSearchEvent(SearchEvent.COMPLETED, OUTCOME);
    expect(trackEvent).toHaveBeenCalledWith('search_results', OUTCOME_PARAMS);
  });

  it.each([
    {
      name: 'COMPLETED carrying an abortReason (the user stopped it)',
      emit: () =>
        emitSearchEvent(SearchEvent.COMPLETED, { ...OUTCOME, abortReason: 'user_aborted' }),
      expected: { ...OUTCOME_PARAMS, reason: 'user_aborted' },
    },
    {
      name: 'COMPLETED carrying an abortReason (the time budget elapsed)',
      emit: () =>
        emitSearchEvent(SearchEvent.COMPLETED, {
          ...OUTCOME,
          abortReason: 'time_budget_exceeded',
        }),
      expected: { ...OUTCOME_PARAMS, reason: 'time_budget_exceeded' },
    },
    {
      name: 'ABORTED',
      emit: () => emitSearchEvent(SearchEvent.ABORTED, { ...OUTCOME, reason: 'user_aborted' }),
      expected: { ...OUTCOME_PARAMS, reason: 'user_aborted' },
    },
    {
      name: 'ABORTED with no reason',
      emit: () => emitSearchEvent(SearchEvent.ABORTED, OUTCOME),
      expected: { ...OUTCOME_PARAMS, reason: 'unknown' },
    },
    {
      name: 'FAILED',
      emit: () => emitSearchEvent(SearchEvent.FAILED, { ...OUTCOME, error: 'boom' }),
      expected: { ...OUTCOME_PARAMS, reason: 'error', error_message: 'boom' },
    },
    {
      name: 'FAILED with no message',
      emit: () => emitSearchEvent(SearchEvent.FAILED, OUTCOME),
      expected: { ...OUTCOME_PARAMS, reason: 'error' },
    },
  ])('reports search_terminated for $name', ({ emit, expected }) => {
    renderHook(() => useSearchAnalytics());
    emitSearchEvent(SearchEvent.STARTED, { query: 'acetone' });
    trackEvent.mockReset();

    emit();

    expect(trackEvent).toHaveBeenCalledTimes(1);
    expect(trackEvent).toHaveBeenCalledWith('search_terminated', expected);
  });

  it.each([
    {
      name: 'a finished search',
      emit: () => emitSearchEvent(SearchEvent.COMPLETED, { ...OUTCOME, exceptions: EXCEPTIONS }),
      event: 'search_results',
      extra: {},
    },
    {
      name: 'a stopped search',
      emit: () =>
        emitSearchEvent(SearchEvent.ABORTED, {
          ...OUTCOME,
          exceptions: EXCEPTIONS,
          reason: 'user_aborted',
        }),
      event: 'search_terminated',
      extra: { reason: 'user_aborted' },
    },
    {
      name: 'a failed search',
      emit: () =>
        emitSearchEvent(SearchEvent.FAILED, { ...OUTCOME, exceptions: EXCEPTIONS, error: 'boom' }),
      event: 'search_terminated',
      extra: { reason: 'error', error_message: 'boom' },
    },
  ])('sends the exception counts with $name', ({ emit, event, extra }) => {
    renderHook(() => useSearchAnalytics());
    emitSearchEvent(SearchEvent.STARTED, { query: 'acetone' });
    trackEvent.mockReset();

    emit();

    expect(trackEvent).toHaveBeenCalledWith(event, {
      ...OUTCOME_PARAMS,
      ...EXCEPTION_PARAMS,
      ...extra,
    });
  });

  it('does not report search_results for a terminated search', () => {
    renderHook(() => useSearchAnalytics());
    emitSearchEvent(SearchEvent.STARTED, { query: 'acetone' });

    emitSearchEvent(SearchEvent.COMPLETED, { ...OUTCOME, abortReason: 'user_aborted' });

    expect(trackEvent).not.toHaveBeenCalledWith('search_results', expect.anything());
  });

  it('unsubscribes on unmount', () => {
    const { unmount } = renderHook(() => useSearchAnalytics());
    unmount();
    trackEvent.mockReset();

    emitSearchEvent(SearchEvent.STARTED, { query: 'salt' });
    emitSearchEvent(SearchEvent.COMPLETED, OUTCOME);
    emitSearchEvent(SearchEvent.ABORTED, { ...OUTCOME, reason: 'user_aborted' });
    emitSearchEvent(SearchEvent.FAILED, { ...OUTCOME, error: 'boom' });
    expect(trackEvent).not.toHaveBeenCalled();
  });
});
