import { emitSupplierEvent, SUPPLIER_EVENT } from '@/events/supplierEvents';
import { SupplierParseError } from '@/helpers/supplierErrors';
import { toDateKey } from '@/helpers/supplierStats';
import { startStatsRecording } from '@/utils/statsRecorder';
import { clearStats, getStats } from '@/utils/SupplierStatsStore';
import { beforeEach, describe, expect, it } from 'vitest';

describe('startStatsRecording', () => {
  beforeEach(async () => {
    await clearStats();
  });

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

    expect(await getStats()).toEqual({});
  });

  it('counts each event once recording is started', async () => {
    const stop = startStatsRecording();
    emitAll();
    stop();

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

    expect(await getStats()).toEqual({});
  });

  it('subscribes only once however often it is started', async () => {
    const stop = startStatsRecording();
    expect(startStatsRecording()).toBe(stop);
    emitSupplierEvent(SUPPLIER_EVENT.REQUEST_SUCCEEDED, { supplier: 'Ambeed' });
    stop();

    const stats = await getStats();
    expect(stats[toDateKey(new Date())].Ambeed.successCount).toBe(1);
  });
});
