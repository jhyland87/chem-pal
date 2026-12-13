import { expect as playwrightExpect } from '@playwright/test';
import { execSync } from 'node:child_process';
import path from 'node:path';
import type { BrowserContext, Page } from 'playwright';
import { afterAll, beforeAll, describe, it, expect as vitestExpect } from 'vitest';
import { launchExtensionContext } from './helpers/launchOptions';
import { enablePosthog, isPosthogRequest, mockPosthog } from './helpers/posthog';

/**
 * Translator mode end to end: unlock it from advanced mode, Alt-click a piece of
 * UI text, edit it in place, see the edit survive a reload, and send the bundle.
 */
const repoRoot = path.resolve(__dirname, '..');
const buildDir = path.resolve(repoRoot, 'build');

/** The Konami sequence bound to the advanced-mode toggle in config.json. */
const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

const SHIPPED = 'Szukaj produktów...';
/** Polish label of the button that closes the first-time advanced mode intro. */
const INTRO_DISMISS = 'Rozumiem';
const EDITED = 'Wyszukaj odczynniki...';

describe('Chem-Pal translator mode', () => {
  let context: BrowserContext;
  let extensionId: string;
  const suggestions: Array<Record<string, unknown>> = [];

  beforeAll(async () => {
    execSync('pnpm build:e2e', { cwd: repoRoot, stdio: 'inherit' });
    context = await launchExtensionContext(buildDir);
    // Never reach PostHog; just record what would have been sent.
    await mockPosthog(context);
    context.on('request', (request) => {
      if (!isPosthogRequest(request.url())) return;
      const { event, properties } = JSON.parse(request.postData() ?? '{}');
      if (event === 'translation_suggestion') suggestions.push(properties);
    });
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    extensionId = worker.url().split('/')[2];

    // Translate into Polish, and opt out of usage sharing: Send must still work.
    const seed = await context.newPage();
    await seed.goto(`chrome-extension://${extensionId}/index.html`);
    // This file asserts on the suggestion event, so let the build send it.
    await enablePosthog(seed);
    await seed.evaluate(
      () =>
        new Promise<void>((resolve) => {
          chrome.storage.local.get(['user_settings'], (existing) => {
            const merged = {
              ...(existing.user_settings ?? {}),
              language: 'pl',
              shareUsageData: false,
            };
            chrome.storage.local.set({ user_settings: merged }, () => resolve());
          });
        }),
    );
    await seed.close();
  }, 180_000);

  afterAll(async () => {
    await context?.close();
  });

  /** Opens the popup page and waits for the Polish UI. */
  async function openPopup(): Promise<Page> {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/index.html`);
    return page;
  }

  /** Types the Konami sequence, toggling advanced mode. */
  async function toggleAdvancedMode(page: Page): Promise<void> {
    await page.locator('body').click();
    for (const key of KONAMI) {
      await page.keyboard.press(key);
      await page.waitForTimeout(60);
    }
  }

  /** Turns advanced mode on and waits for its badge. */
  async function unlockAdvancedMode(page: Page): Promise<void> {
    await toggleAdvancedMode(page);
    await playwrightExpect(page.getByText('ADVANCED MODE')).toBeVisible();
  }

  it('inspects, edits in place, persists, and sends a translation', async () => {
    const page = await openPopup();
    await playwrightExpect(page.getByPlaceholder(SHIPPED)).toBeVisible({ timeout: 10_000 });

    // The hotkey does nothing until advanced mode is unlocked.
    await page.locator('body').click();
    await page.keyboard.press('Alt+Shift+T');
    await playwrightExpect(page.getByText('TRANSLATOR MODE')).toHaveCount(0);

    await unlockAdvancedMode(page);
    // The first unlock ever shows the advanced mode intro; dismiss it for good.
    await page.getByRole('button', { name: INTRO_DISMISS }).click();
    await playwrightExpect(page.getByRole('button', { name: INTRO_DISMISS })).toHaveCount(0);
    await page.keyboard.press('Alt+Shift+T');
    await playwrightExpect(page.getByText('TRANSLATOR MODE')).toBeVisible();

    // A plain click still just focuses the field; Alt-click opens the editor.
    await page.getByPlaceholder(SHIPPED).click();
    await playwrightExpect(page.getByLabel('Tłumaczenie')).toHaveCount(0);
    await page.getByPlaceholder(SHIPPED).click({ modifiers: ['Alt'] });

    const field = page.getByLabel('Tłumaczenie');
    await playwrightExpect(field).toHaveValue(SHIPPED);
    // The English source and the key's description are shown for context.
    await playwrightExpect(page.getByText('Search for products...')).toBeVisible();
    await playwrightExpect(page.getByText(/placeholder/i).first()).toBeVisible();

    await field.fill(EDITED);
    await page.getByRole('button', { name: 'Zapisz' }).click();
    await playwrightExpect(page.getByPlaceholder(EDITED)).toBeVisible();

    // A reload drops advanced mode, so translator mode is dormant until it is
    // unlocked again; then the mode and the edit both come back.
    await page.reload();
    await playwrightExpect(page.getByPlaceholder(SHIPPED)).toBeVisible({ timeout: 10_000 });
    await playwrightExpect(page.getByText('TRANSLATOR MODE')).toHaveCount(0);
    await unlockAdvancedMode(page);
    // Already dismissed once, so the intro stays away after a reload.
    await playwrightExpect(page.getByRole('button', { name: INTRO_DISMISS })).toHaveCount(0);
    await playwrightExpect(page.getByPlaceholder(EDITED)).toBeVisible();
    await playwrightExpect(page.getByText('TRANSLATOR MODE')).toBeVisible();

    await page.getByRole('button', { name: 'Przejrzyj (1)' }).click();
    await page.getByRole('button', { name: 'Wyślij' }).click();
    await playwrightExpect.poll(() => suggestions.length, { timeout: 5_000 }).toBe(1);
    vitestExpect(suggestions[0]).toMatchObject({
      locale: 'pl',
      change_count: 1,
      changes: [{ from: SHIPPED, to: EDITED }],
    });
    await playwrightExpect(
      page.getByRole('button', { name: 'Wysłano, dziękujemy!' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Zamknij' }).click();

    // Leaving advanced mode switches translator mode off with it, restoring the
    // shipped text; the edit is kept for next time.
    await toggleAdvancedMode(page);
    await playwrightExpect(page.getByText('ADVANCED MODE')).toHaveCount(0);
    await playwrightExpect(page.getByText('TRANSLATOR MODE')).toHaveCount(0);
    await playwrightExpect(page.getByPlaceholder(SHIPPED)).toBeVisible();

    // Back in advanced mode it stays off until toggled, and the edit returns.
    await unlockAdvancedMode(page);
    await playwrightExpect(page.getByText('TRANSLATOR MODE')).toHaveCount(0);
    await page.keyboard.press('Alt+Shift+T');
    await playwrightExpect(page.getByPlaceholder(EDITED)).toBeVisible();

    // The clear hotkey discards the edit for good.
    await page.keyboard.press('Alt+Shift+X');
    await playwrightExpect(page.getByPlaceholder(SHIPPED)).toBeVisible();
    await page.reload();
    await unlockAdvancedMode(page);
    await playwrightExpect(page.getByText('TRANSLATOR MODE')).toBeVisible();
    await playwrightExpect(page.getByPlaceholder(SHIPPED)).toBeVisible();

    await page.close();
  }, 120_000);
});
