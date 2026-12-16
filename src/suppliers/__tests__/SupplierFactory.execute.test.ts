// ProductBuilder must be imported before SupplierBase (module-init cycle).
import '@/utils/ProductBuilder';
import {
  resetChromeStorageMock,
  setupChromeStorageMock,
} from '@/__fixtures__/helpers/chrome/storageMock';
import { SUPPLIER_OUTCOME } from '@/constants/common';
import { SupplierParseError } from '@/helpers/supplierErrors';
import { Logger } from '@/utils/Logger';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SupplierFactory } from '../SupplierFactory';

beforeAll(() => setupChromeStorageMock());

beforeEach(() => {
  resetChromeStorageMock();
  vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
});

afterEach(() => vi.restoreAllMocks());

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const product = (title: string) => ({ title }) as Product;

type Execute = (onProduct: (product: Product) => void) => Promise<void>;

/** A factory whose suppliers are replaced with these, skipping permissions and the network. */
function makeFactory(suppliers: Record<string, Execute>) {
  const factory = new SupplierFactory<Product>('acetone', { controller: new AbortController() });
  const instances = Object.entries(suppliers).map(([supplierName, execute]) => ({
    supplierName,
    execute,
    stoppedEarly: false,
    searchTally: { requestsSucceeded: 1, requestsFailed: 0, parseErrors: 0 },
  }));
  vi.spyOn(
    factory as unknown as { filterByPermissions: () => Promise<unknown[]> },
    'filterByPermissions',
  ).mockResolvedValue(instances);
  return factory;
}

describe('SupplierFactory.execute', () => {
  it('hands over products from every supplier as they arrive', async () => {
    const factory = makeFactory({
      Slow: async (onProduct) => {
        await sleep(250);
        onProduct(product('slow'));
      },
      Fast: async (onProduct) => onProduct(product('fast')),
    });
    const received: string[] = [];
    await factory.execute((item) => received.push(item.title), 2);

    expect(received).toEqual(['fast', 'slow']);
    expect(factory.suppliersQueried).toBe(2);
    expect(factory.suppliersCompleted).toBe(2);
  });

  it('records a failing supplier and keeps what it and the others found', async () => {
    const failure = new SupplierParseError('Bad JSON');
    const factory = makeFactory({
      Broken: async (onProduct) => {
        onProduct(product('partial'));
        throw failure;
      },
      Empty: async () => undefined,
      Fine: async (onProduct) => onProduct(product('fine')),
    });
    const received: string[] = [];
    await factory.execute((item) => received.push(item.title), 3);

    expect(received).toEqual(['partial', 'fine']);
    expect(factory.supplierOutcomes).toMatchObject([
      { supplier: 'Broken', status: SUPPLIER_OUTCOME.FAILED, resultCount: 1 },
      { supplier: 'Empty', status: SUPPLIER_OUTCOME.EMPTY, resultCount: 0 },
      { supplier: 'Fine', status: SUPPLIER_OUTCOME.OK, resultCount: 1 },
    ]);
    expect(factory.executionErrors.map(({ error }) => error)).toEqual([failure]);
  });

  it('runs no more suppliers at once than asked', async () => {
    let running = 0;
    let most = 0;
    const execute: Execute = async () => {
      running += 1;
      most = Math.max(most, running);
      await sleep(150);
      running -= 1;
    };
    await makeFactory({ A: execute, B: execute, C: execute }).execute(() => undefined, 1);
    expect(most).toBe(1);
  });

  it("rethrows the caller's own error without blaming the supplier", async () => {
    const fault = new TypeError('bad render');
    const factory = makeFactory({
      Fine: async (onProduct) => {
        onProduct(product('a'));
        onProduct(product('b'));
      },
    });
    const onProduct = vi.fn(() => {
      throw fault;
    });
    await expect(factory.execute(onProduct, 1)).rejects.toBe(fault);
    expect(onProduct).toHaveBeenCalledTimes(1);
    expect(factory.executionErrors).toEqual([]);
    expect(factory.supplierOutcomes).toMatchObject([{ status: SUPPLIER_OUTCOME.OK }]);
  });
});
