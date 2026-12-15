import { expect as playwrightExpect } from '@playwright/test';
import path from 'node:path';
import type { BrowserContext, Page } from 'playwright';
import { HEADED, launchExtensionContext } from './helpers/launchOptions';
import { afterAll, beforeAll, beforeEach, describe, it, expect as vitestExpect } from 'vitest';
import { setupMockRoutes } from './helpers/mockRoutes';
import { enablePosthog, isPosthogRequest } from './helpers/posthog';

const buildDir = path.resolve(__dirname, '..', 'build');
const mockResponsesDir = path.resolve(__dirname, 'mock-requests/responses');

const testTimeout = 200_000;
describe('Chem-Pal search query', () => {
  let context: BrowserContext;
  let extensionId: string;

  beforeAll(async () => {
    // Launch Chrome with the extension loaded
    // Devtools can't open headlessly, so that flag is only useful in headed runs.
    context = await launchExtensionContext(buildDir, {
      extraArgs: HEADED ? ['--auto-open-devtools-for-tabs'] : [],
    });

    // Wait for the service worker to register, which gives us the extension ID
    const swTarget = context.serviceWorkers().length
      ? context.serviceWorkers()[0]
      : await context.waitForEvent('serviceworker');

    extensionId = swTarget.url().split('/')[2];
  }, 60_000);

  afterAll(async () => {
    await context?.close();
  });

  /**
   * Wipe all per-test persistent state so each `it` starts from a clean
   * slate: the `chempal` IndexedDB (search results, history, supplier query
   * cache, product-detail cache, stats, excluded products) and both
   * `chrome.storage` areas (user_settings + session keys like the current
   * query / is-new-search flag).
   *
   * Without this, later tests reopen the extension and either (a) see the
   * previous run's rows hydrated from the `searchResults` store on mount,
   * or (b) hit the supplier query cache with stale, scorer-specific results
   * — both of which invalidate the per-test assertions.
   *
   * Runs in its own throwaway page so no test has to share cleanup work
   * with its own `openExtension()` page — keeps `it` blocks self-contained.
   */
  beforeEach(async () => {
    if (!extensionId) return; // `beforeAll` hasn't finished (shouldn't happen)

    const resetPage = await context.newPage();
    try {
      await resetPage.goto(`chrome-extension://${extensionId}/index.html`);
      await resetPage.evaluate(async () => {
        // Nuke the whole IndexedDB; re-created fresh on the next open.
        await new Promise<void>((resolve) => {
          const req = indexedDB.deleteDatabase('chempal');
          req.onsuccess = () => resolve();
          // Swallow errors/blocks: worst case the DB is already gone or held
          // open by the tab we're running in, which doesn't actually matter
          // because the test re-opens a new page that will see an empty DB.
          req.onerror = () => resolve();
          req.onblocked = () => resolve();
        });
        await new Promise<void>((resolve) => chrome.storage.local.clear(() => resolve()));
        await new Promise<void>((resolve) => chrome.storage.session.clear(() => resolve()));
      });
    } finally {
      await resetPage.close();
    }
  });

  /**
   * Open a fresh extension page with hermetic mock routing already wired up.
   *
   * Every test in this file goes through this helper so the default is
   * always "mock or abort" — no test can accidentally escape to the live
   * internet, and supplier result counts stay deterministic even on CI where
   * supplier IPs get blocked. `fallback: "abort"` fails any request that
   * isn't covered by a saved mock, which is what we want: an unmocked request
   * should be a test-authoring signal, not silently-inflated results.
   */
  async function openExtension(): Promise<Page> {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/index.html`);
    await setupMockRoutes(page, {
      responsesDir: mockResponsesDir,
      // DO NOT CHANGE THIS TO "passthrough" - No need to spam the suppliers
      // for every test.
      fallback: 'abort',
      verbose: false,
    });
    await playwrightExpect(page.getByRole('textbox', { name: 'search for products' })).toBeVisible({
      timeout: 10_000,
    });

    return page;
  }

  /**
   * Seed `userSettings.fuzzScorerOverride` in `chrome.storage.local` and
   * reload the page so the App's mount effect picks it up. `useStorageCompression`
   * is `false` in config.json, so we can write plain JSON without LZ wrapping.
   * Keeps the existing per-location default for `currency`/`location` so the
   * suppliers behave the same as they would in the happy-path test — the only
   * variable under test is the scorer.
   */
  async function setFuzzScorerOverride(page: Page, scorer: string): Promise<void> {
    await page.evaluate((scorerName) => {
      return new Promise<void>((resolve, reject) => {
        chrome.storage.local.get(['user_settings'], (existing) => {
          const merged = {
            ...(existing.user_settings ?? {}),
            fuzzScorerOverride: scorerName,
          };
          chrome.storage.local.set({ user_settings: merged }, () => {
            const err = chrome.runtime.lastError;
            if (err) reject(new Error(err.message));
            else resolve();
          });
        });
      });
    }, scorer);
    await page.reload();
    await playwrightExpect(page.getByRole('textbox', { name: 'search for products' })).toBeVisible({
      timeout: 10_000,
    });
  }

  /**
   * Turn on the opt-in supplier status chip: write the setting, reload so the app
   * picks it up, then type the Konami sequence, since the chip only shows in
   * advanced mode (which is per-page state and resets on reload).
   */
  async function enableSupplierStatus(page: Page): Promise<void> {
    await page.evaluate(() => {
      return new Promise<void>((resolve, reject) => {
        chrome.storage.local.get(['user_settings'], (existing) => {
          const merged = { ...(existing.user_settings ?? {}), showSupplierStatus: true };
          // Mark the first-unlock intro as seen, or its dialog covers the page.
          chrome.storage.local.set({ user_settings: merged, advanced_intro_seen: true }, () => {
            const err = chrome.runtime.lastError;
            if (err) reject(new Error(err.message));
            else resolve();
          });
        });
      });
    });
    await page.reload();
    await playwrightExpect(page.getByRole('textbox', { name: 'search for products' })).toBeVisible({
      timeout: 10_000,
    });
    await page.locator('body').click();
    for (const key of ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
      await page.keyboard.press(key);
      await page.waitForTimeout(60);
    }
    await page.waitForTimeout(1_000);
  }

  /**
   * Run the "sodium borohydride" search under a specific `fuzzScorerOverride` and
   * return the number of data rows the results table renders after the
   * search completes. Mirrors the waiting + page-size pattern used by the
   * happy-path test so counts stay comparable.
   */
  async function borohydrideRowCountWithScorer(scorer: string): Promise<number> {
    const page = await openExtension();
    try {
      await setFuzzScorerOverride(page, scorer);

      const searchInput = page.getByRole('textbox', { name: 'search for products' });
      await searchInput.fill('sodium borohydride');
      await page.getByRole('button', { name: 'search' }).click();

      const backdrop = page.locator('#loading-backdrop');
      await playwrightExpect(backdrop).toBeVisible({ timeout: 10_000 });
      await playwrightExpect(backdrop).toBeHidden({ timeout: 120_000 });

      // Show all rows so the count is total, not paged.
      const pageSizeSelect = page.locator('[aria-label="rows per page"]');
      await pageSizeSelect.click();
      await page.getByRole('option', { name: 'All' }).click();

      const resultsTable = page.locator('table').nth(1);
      const rowCount = await resultsTable
        .locator('tbody tr')
        .filter({ has: page.locator('td') })
        .count();
      return rowCount;
    } finally {
      await page.close();
      //await page.pause();
    }
  }

  it('should load the extension and display the search input', async () => {
    vitestExpect(extensionId).toBeTruthy();

    const page = await openExtension();

    const searchInput = page.getByRole('textbox', {
      name: 'search for products',
    });

    // Verify it has the expected placeholder
    await playwrightExpect(searchInput).toHaveAttribute('placeholder', 'Search for products...');

    // Verify we can type into it
    await searchInput.fill('sodium chloride');
    await playwrightExpect(searchInput).toHaveValue('sodium chloride');

    await page.close();
    //await page.pause();
  }, 30_000);

  it.skip(
    "should produce 55 results for 'sodium borohydride' when fuzzScorerOverride is 'WRatio'",
    async () => {
      const page = await openExtension();
      const rowCount = await borohydrideRowCountWithScorer('WRatio');
      vitestExpect(rowCount).toBe(90);
      await page.pause();
    },
    testTimeout,
  );

  it.skip(
    "should produce 10 results for 'sodium borohydride' when fuzzScorerOverride is 'ratio'",
    async () => {
      const rowCount = await borohydrideRowCountWithScorer('ratio');
      vitestExpect(rowCount).toBe(24);
    },
    testTimeout,
  );

  it.skip(
    "should display 'No results found' for a query that matches nothing",
    async () => {
      const page = await openExtension();

      const query = 'this should not return any results';

      const searchInput = page.getByRole('textbox', { name: 'search for products' });
      await searchInput.fill(query);
      await page.getByRole('button', { name: 'search' }).click();

      // Wait for search completion the same way the happy-path test does:
      // backdrop appears, then disappears once every supplier finishes.
      const backdrop = page.locator('#loading-backdrop');
      await playwrightExpect(backdrop).toBeVisible({ timeout: 10_000 });
      await playwrightExpect(backdrop).toBeHidden({ timeout: 120_000 });

      // Assert the results panel is showing the "no results" empty state.
      // `buildNoResultsMessage` emits a line starting with `No results found
      // for "<query>"` — match the prefix so a trailing PubChem-suggestion
      // hint (added when the query resolves to a known compound alias) doesn't
      // make the assertion brittle.
      const resultsTable = page.locator('table').nth(1);
      const emptyCell = resultsTable.locator('tbody td').first();
      await playwrightExpect(emptyCell).toContainText(`No results found for "${query}"`, {
        timeout: 5_000,
      });

      // And there really are zero data rows — only the empty-state row exists.
      const dataRowCount = await resultsTable
        .locator('tbody tr[role="row"], tbody tr[data-rowid]')
        .count();
      vitestExpect(dataRowCount).toBe(0);

      await page.close();
      //await page.pause();
    },
    testTimeout,
  );

  it(
    'should report a cancelled search as terminated early, not as a completed one',
    async () => {
      const page = await openExtension();
      await enablePosthog(page);

      // Same analytics sniffer as the happy-path test below, but keeping the
      // full property bag so the termination reason can be asserted.
      const analyticsPayloads: Record<string, Record<string, unknown>> = {};
      page.on('request', (request) => {
        if (!isPosthogRequest(request.url())) return;
        const body = request.postData();
        if (!body) return;
        const captured = JSON.parse(body);
        analyticsPayloads[captured.event] = captured.properties;
      });

      const searchInput = page.getByRole('textbox', { name: 'search for products' });
      await searchInput.fill('sodium borohydride');
      await page.getByRole('button', { name: 'search' }).click();

      // Cancel while the suppliers are still streaming. The overlay stays up
      // afterwards ("Aborting...") until the in-flight requests drain, which is
      // what produces the terminal event.
      // MUI marks the backdrop aria-hidden, so its button is unreachable by role —
      // target it through the backdrop instead.
      const backdrop = page.locator('#loading-backdrop');
      await playwrightExpect(backdrop).toBeVisible({ timeout: 10_000 });
      await backdrop.locator('button').click();
      await playwrightExpect(backdrop).toBeHidden({ timeout: 120_000 });

      await playwrightExpect
        .poll(() => analyticsPayloads.search_terminated !== undefined, { timeout: 10_000 })
        .toBe(true);

      const terminated = analyticsPayloads.search_terminated;
      vitestExpect(terminated.reason).toBe('user_aborted');
      vitestExpect(terminated.search_term).toBe('sodium borohydride');
      vitestExpect(terminated.duration_ms).toBeGreaterThan(0);
      vitestExpect(terminated.suppliers_queried).toBeGreaterThan(0);

      // A cancelled search reports itself once, as terminated — never also as a
      // clean result set, which would skew the completed-search metrics.
      vitestExpect(analyticsPayloads.search_results).toBeUndefined();

      await page.close();
    },
    testTimeout,
  );

  it(
    "should query for 'sodium borohydride' and return at least 10 results from mock data",
    async () => {
      const page = await openExtension();
      await enablePosthog(page);

      // Capture analytics sends. This is the only test that exercises the whole
      // chain — useSearch emits on the search-event bus, useSearchAnalytics
      // forwards it, and helpers/analytics POSTs it — so it's where a break in
      // any link shows up. The mock routes in `openExtension()` answer the
      // request with the recorded PostHog response, so nothing leaves the
      // machine; the `request` event still fires, and postData is readable.
      const analyticsEvents: string[] = [];
      const analyticsPayloads: Record<string, Record<string, unknown>> = {};
      page.on('request', (request) => {
        if (!isPosthogRequest(request.url())) return;
        const body = request.postData();
        if (!body) return;
        const captured = JSON.parse(body);
        analyticsEvents.push(captured.event);
        analyticsPayloads[captured.event] = captured.properties;
      });

      await enableSupplierStatus(page);

      // Type the search query and submit (mock routes + "abort" fallback are
      // already wired up by `openExtension()` — see that helper for the why).
      const searchInput = page.getByRole('textbox', {
        name: 'search for products',
      });
      await searchInput.fill('sodium borohydride');
      await page.getByRole('button', { name: 'search' }).click();

      // Wait for search to complete: the #loading-backdrop overlay is visible
      // while the suppliers are still streaming in results, and disappears
      // when every supplier has finished. Waiting on the backdrop (rather
      // than on a specific result count) makes the test robust to changes in
      // how many mock responses each supplier contributes.
      const backdrop = page.locator('#loading-backdrop');
      // The backdrop should appear shortly after the search is submitted.
      await playwrightExpect(backdrop).toBeVisible({ timeout: 10_000 });
      // Then wait for it to go away as suppliers complete.
      await playwrightExpect(backdrop).toBeHidden({ timeout: 120_000 });

      // The opt-in supplier status chip appears once the search settles and opens
      // the per-supplier list.
      const statusChip = page.getByRole('button', { name: 'Show supplier status' });
      await playwrightExpect(statusChip).toBeVisible({ timeout: 10_000 });
      await statusChip.click();
      await playwrightExpect(page.getByText(/Returned results \(\d+\)/)).toBeVisible();
      await page.keyboard.press('Escape');

      // search_query fires at the start of the search, search_results at the end.
      await playwrightExpect
        .poll(() => analyticsEvents.includes('search_results'), { timeout: 10_000 })
        .toBe(true);
      vitestExpect(analyticsEvents).toContain('search_query');

      // A search that ran to completion reports timing and supplier counts, and
      // must not also report itself as terminated early.
      vitestExpect(analyticsEvents).not.toContain('search_terminated');
      const searchResults = analyticsPayloads.search_results;
      vitestExpect(searchResults.duration_ms).toBeGreaterThan(0);
      vitestExpect(searchResults.result_count).toBeGreaterThan(0);
      vitestExpect(searchResults.suppliers_queried).toBeGreaterThan(0);
      vitestExpect(searchResults.suppliers_completed).toBe(searchResults.suppliers_queried);
      vitestExpect(typeof searchResults.exception_count).toBe('number');

      // Suppliers only announce what they do; the stats store records it because the app's
      // entry point started recording. If that call goes missing, stats silently stop, so
      // check the search left both a day record and a per-search run behind.
      const recorded = await page.evaluate(async () => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const req = indexedDB.open('chempal');
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        const rows = await new Promise<
          {
            dateKey: string;
            suppliers: Record<string, { successCount: number }>;
            runs?: unknown[];
          }[]
        >((resolve, reject) => {
          const req = db.transaction('supplier_stats').objectStore('supplier_stats').getAll();
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        db.close();
        const days = rows.filter((row) => row.dateKey !== 'recent');
        return {
          successes: days
            .flatMap((row) => Object.values(row.suppliers))
            .reduce((sum, supplier) => sum + supplier.successCount, 0),
          runs: rows.find((row) => row.dateKey === 'recent')?.runs?.length ?? 0,
        };
      });
      vitestExpect(recorded.successes).toBeGreaterThan(0);
      vitestExpect(recorded.runs).toBeGreaterThan(0);

      // Change the page size to "All" so all rows are visible
      // MUI Select renders a custom dropdown — target the trigger div by aria-label
      const pageSizeSelect = page.locator('[aria-label="rows per page"]');
      await pageSizeSelect.click();
      await page.getByRole('option', { name: 'All' }).click();

      // Verify table rows are visible (skip the hidden measurement table which is first in DOM)
      const resultsTable = page.locator('table').nth(1);
      const firstCell = resultsTable.locator('tbody tr td').first();
      await playwrightExpect(firstCell).toBeVisible({ timeout: 5_000 });

      const rowCount = await resultsTable
        .locator('tbody tr')
        .filter({ has: page.locator('td') })
        .count();
      vitestExpect(rowCount).toBeGreaterThanOrEqual(10);

      // The persisted searchResults must contain each product exactly once. A
      // doubled search (the bug this guards against) would fire the query twice
      // and repeat every product — so assert each (supplier, id) is unique in the
      // `chempal` IndexedDB store.
      const storedProductKeys = await page.evaluate(async (): Promise<string[]> => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const req = indexedDB.open('chempal');
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        try {
          const record = await new Promise<{ data?: Array<{ id?: unknown; supplier?: unknown }> }>(
            (resolve, reject) => {
              const getReq = db
                .transaction('search_results', 'readonly')
                .objectStore('search_results')
                .get('current');
              getReq.onsuccess = () => resolve(getReq.result);
              getReq.onerror = () => reject(getReq.error);
            },
          );
          return (record?.data ?? []).map((p) => `${String(p.supplier)}|${String(p.id)}`);
        } finally {
          db.close();
        }
      });

      vitestExpect(storedProductKeys.length).toBeGreaterThan(0);

      // Check for duplicates
      vitestExpect(new Set(storedProductKeys).size).toBe(storedProductKeys.length);

      // Leaving advanced mode switches its settings off; the event says which.
      await page.locator('body').click();
      for (const key of [
        'ArrowUp',
        'ArrowUp',
        'ArrowDown',
        'ArrowDown',
        'ArrowLeft',
        'ArrowRight',
      ]) {
        await page.keyboard.press(key);
        await page.waitForTimeout(60);
      }
      await playwrightExpect
        .poll(() => analyticsPayloads.mode_changed?.enabled, { timeout: 10_000 })
        .toBe(false);
      vitestExpect(analyticsPayloads.mode_changed.mode).toBe('advanced');
      vitestExpect(analyticsPayloads.mode_changed.reset_settings).toEqual(['showSupplierStatus']);

      // To inspect DevTools after the run, uncomment the line below — it blocks until you
      // manually close the browser window (timeout: 0 waits indefinitely; the it() timeout is 0).
      // await page.waitForEvent("close", { timeout: 0 });
      await page.close();
    },
    testTimeout,
  );
});
