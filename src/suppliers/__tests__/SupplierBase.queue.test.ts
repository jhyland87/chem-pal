// ProductBuilder must be imported before SupplierBase (module-init cycle).
import { HttpError } from '@/helpers/exceptions';
import type { ProductRef } from '@/helpers/productRef';
import { Logger } from '@/utils/Logger';
import { ProductBuilder } from '@/utils/ProductBuilder';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SEARCH_ABORT_REASON } from '@/constants/common';
import { SupplierBase } from '../SupplierBase';

const net = vi.hoisted(() => ({ fetchDecorator: vi.fn() }));

vi.mock('@/helpers/fetch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/helpers/fetch')>()),
  fetchDecorator: (...args: unknown[]) => net.fetchDecorator(...args),
}));
vi.mock('@/helpers/excludedProducts', () => ({
  countExcludedProductsForSupplier: async () => 0,
  loadExcludedProductKeys: async () => new Set<string>(),
}));

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const OK = { status: 200, data: '{}', requestHash: 'h' };

/** A supplier with `count` search results, each needing one detail request. */
class TestSupplier extends SupplierBase<unknown, Product> {
  public static readonly supplierName = 'QueueTestSupplier';
  public static readonly baseURL = 'https://example.invalid';
  public static readonly shipping = 'worldwide' as ShippingRange;
  public static readonly country = 'US' as CountryCode;
  public static readonly paymentMethods = [] as PaymentMethod[];

  public override maxConcurrentRequests = 1;
  public override minConcurrentCycle = 0;
  public count = 5;
  /** Products the detail cache already has, by title. */
  public cached = new Set<string>();

  protected titleSelector(): Maybe<string> {
    return '';
  }
  protected getUniqueProductKey(): string {
    return '';
  }
  protected async queryProducts(): Promise<ProductBuilder<Product>[]> {
    return [];
  }
  protected override async queryProductsWithCache(): Promise<ProductBuilder<Product>[]> {
    return Array.from({ length: this.count }, (_, i) =>
      new ProductBuilder<Product>(this.baseURL).setBasicInfo(`P${i}`, `/p/${i}`, 'Test'),
    );
  }
  protected override async getProductData(
    product: ProductBuilder<Product>,
  ): Promise<ProductBuilder<Product> | void> {
    const title = String(product.get('title'));
    if (this.cached.has(title)) return product.setDescription('from cache');
    try {
      await this.fetch(`https://example.invalid/${title}`);
      return product.setDescription('detailed');
    } catch {
      return undefined;
    }
  }
  protected override async finishProduct(product: ProductBuilder<Product>): Promise<Product> {
    return product.dump() as Product;
  }
  public limited<R>(items: readonly number[], task: (item: number) => Promise<R>) {
    return this.runLimited(items, task);
  }
  public refresh(keys: string[]) {
    return this.refreshViaDetail(
      keys.map((cacheKey) => ({ cacheKey, title: cacheKey, url: '/p' }) as unknown as ProductRef),
      async (builder, ref) => {
        await this.fetch(`https://example.invalid/${ref.cacheKey}`);
        return builder;
      },
    );
  }
}

const makeSupplier = (controller = new AbortController()) => {
  const supplier = new TestSupplier('acetone', 10, controller);
  supplier.initCache();
  return supplier;
};

/** Runs a search, returning each product as `title:description`. */
async function search(supplier: TestSupplier): Promise<string[]> {
  const received: string[] = [];
  await supplier.execute((product) => {
    received.push(`${product.title}:${product.description ?? 'basic'}`);
  });
  return received;
}

beforeEach(() => {
  net.fetchDecorator.mockReset().mockResolvedValue(OK);
  for (const level of ['debug', 'warn', 'error'] as const) {
    vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
  }
});

afterEach(() => vi.restoreAllMocks());

describe('SupplierBase.runLimited', () => {
  it('keeps to the concurrency limit and returns results in order', async () => {
    const supplier = makeSupplier();
    supplier.maxConcurrentRequests = 2;
    let running = 0;
    let most = 0;
    const results = await supplier.limited([30, 10, 20, 5], async (ms) => {
      running += 1;
      most = Math.max(most, running);
      await sleep(ms);
      running -= 1;
      return ms;
    });
    expect(results).toEqual([30, 10, 20, 5]);
    expect(most).toBe(2);
  });

  it('starts tasks at least minConcurrentCycle apart', async () => {
    const supplier = makeSupplier();
    supplier.maxConcurrentRequests = 3;
    supplier.minConcurrentCycle = 40;
    const starts: number[] = [];
    await supplier.limited([1, 2, 3, 4], async () => {
      starts.push(Date.now());
    });
    const gaps = starts.slice(1).map((start, i) => start - starts[i]);
    // A little under 40 allows for timer rounding.
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(35);
  });

  it('can be called from inside one of its own tasks', async () => {
    const supplier = makeSupplier();
    const results = await supplier.limited([1, 2], (n) =>
      supplier.limited([n * 10], async (inner) => inner),
    );
    expect(results).toEqual([[10], [20]]);
  });

  it('passes on what a task throws', async () => {
    const failure = new Error('boom');
    const supplier = makeSupplier();
    await expect(supplier.limited([1], async () => Promise.reject(failure))).rejects.toBe(failure);
  });

  it('never runs what is still waiting when the search is stopped', async () => {
    const controller = new AbortController();
    const supplier = makeSupplier(controller);
    const ran: number[] = [];
    const results = await supplier.limited([1, 2, 3], async (n) => {
      ran.push(n);
      controller.abort(SEARCH_ABORT_REASON.USER);
      return n;
    });
    expect(ran).toEqual([1]);
    expect(results).toEqual([1, undefined, undefined]);
  });
});

describe('SupplierBase.execute', () => {
  it('hands over each product as soon as it is ready', async () => {
    const supplier = makeSupplier();
    supplier.maxConcurrentRequests = 3;
    supplier.count = 3;
    net.fetchDecorator.mockImplementation(async (url: string) => {
      await sleep(url.endsWith('P0') ? 40 : 1);
      return OK;
    });
    expect(await search(supplier)).toEqual(['P1:detailed', 'P2:detailed', 'P0:detailed']);
  });

  it('keeps every product when halted, using cached details where there are any', async () => {
    const supplier = makeSupplier();
    supplier.cached.add('P3');
    net.fetchDecorator.mockResolvedValueOnce(OK).mockRejectedValue(new HttpError(522, ''));

    expect(await search(supplier)).toEqual([
      'P0:detailed',
      'P1:basic',
      'P2:basic',
      'P3:from cache',
      'P4:basic',
    ]);
    expect(net.fetchDecorator).toHaveBeenCalledTimes(2);
  });

  it('keeps every product when halted by a supplier whose getProductData throws', async () => {
    // As SupplierAmbeed does: its override requests directly and catches nothing.
    class ThrowingSupplier extends TestSupplier {
      protected override async getProductData(
        product: ProductBuilder<Product>,
      ): Promise<ProductBuilder<Product>> {
        await this.fetch(`https://example.invalid/${product.get('title')}`);
        return product.setDescription('detailed');
      }
    }
    const supplier = new ThrowingSupplier('acetone', 10, new AbortController());
    supplier.initCache();
    supplier.count = 3;
    net.fetchDecorator.mockResolvedValueOnce(OK).mockRejectedValue(new HttpError(522, ''));

    expect(await search(supplier)).toEqual(['P0:detailed', 'P1:basic', 'P2:basic']);
    expect(net.fetchDecorator).toHaveBeenCalledTimes(2);
    expect(supplier.searchTally.exceptions).toEqual({ unavailable: 1 });
  });

  it('halts only the supplier that failed', async () => {
    const blocked = makeSupplier();
    const healthy = makeSupplier();
    net.fetchDecorator.mockRejectedValueOnce(new HttpError(522, '')).mockResolvedValue(OK);

    const [first, second] = await Promise.all([search(blocked), search(healthy)]);
    expect(first.every((product) => product.endsWith(':basic'))).toBe(true);
    expect(second).toHaveLength(5);
    expect(second.every((product) => product.endsWith(':detailed'))).toBe(true);
  });

  it('drops a product whose details fail without halting the supplier', async () => {
    const supplier = makeSupplier();
    supplier.count = 3;
    net.fetchDecorator
      .mockResolvedValueOnce(OK)
      .mockRejectedValueOnce(new HttpError(500, ''))
      .mockResolvedValue(OK);
    expect(await search(supplier)).toEqual(['P0:detailed', 'P2:detailed']);
  });

  it('drops what is still waiting when the user stops the search', async () => {
    const controller = new AbortController();
    const supplier = makeSupplier(controller);
    const received: string[] = [];
    await supplier.execute((product) => {
      received.push(product.title);
      controller.abort(SEARCH_ABORT_REASON.USER);
    });
    expect(received).toEqual(['P0']);
    expect(net.fetchDecorator).toHaveBeenCalledTimes(1);
  });

  it('does not hand a product over twice when its details land after the time budget', async () => {
    const supplier = makeSupplier();
    supplier.count = 2;
    supplier.setSupplierSearchTimeBudgetSec(0.05);
    net.fetchDecorator.mockImplementation(async () => {
      await sleep(80);
      return OK;
    });
    const received: string[] = [];
    await supplier.execute((product) => received.push(product.title));
    await sleep(80);
    expect(received).toEqual(['P0', 'P1']);
  });
});

describe('SupplierBase.refreshViaDetail', () => {
  it('reports products it never asked about as failed, not as unavailable', async () => {
    const supplier = makeSupplier();
    net.fetchDecorator
      .mockResolvedValueOnce(OK)
      .mockRejectedValueOnce(new HttpError(404, 'Not Found'))
      .mockRejectedValue(new HttpError(522, ''));

    const { builders, failed } = await supplier.refresh(['ok', 'gone', 'down', 'waiting']);

    expect(builders).toHaveLength(1);
    expect([...(failed ?? [])]).toEqual(['down', 'waiting']);
    expect(net.fetchDecorator).toHaveBeenCalledTimes(3);
  });
});
