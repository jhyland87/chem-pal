import type { BrowserContext, Page } from 'playwright';
import { analytics } from '../../config.json';
import captureFixture from '../mock-requests/responses/us.i.posthog.com/capture.json';

/** Storage key the e2e build checks before sending analytics (`CACHE.E2E_ANALYTICS`). */
const E2E_ANALYTICS_KEY = 'e2e_analytics';

/** Every PostHog URL the app can post to. */
export const POSTHOG_URL_GLOB = `${analytics.host}/**`;

/**
 * Whether a request URL is a PostHog capture request.
 * @param url - The request URL.
 * @returns `true` when the URL is on the configured PostHog host.
 */
export function isPosthogRequest(url: string): boolean {
  return url.startsWith(analytics.host);
}

/**
 * Lets the e2e build send analytics. It sends nothing by default, so only a test
 * that asserts on capture requests calls this. Storage is per browser profile, and
 * a test that clears `chrome.storage.local` has to call it again.
 * @param page - Any page on the extension's origin.
 */
export async function enablePosthog(page: Page): Promise<void> {
  await page.evaluate((key) => chrome.storage.local.set({ [key]: true }), E2E_ANALYTICS_KEY);
}

/**
 * Answers every PostHog request in the context, the service worker's included,
 * with the recorded capture response, so no event reaches PostHog.
 * @param context - The browser context the extension runs in.
 */
export async function mockPosthog(context: BrowserContext): Promise<void> {
  const body = decodeURIComponent(Buffer.from(captureFixture.content, 'base64').toString('utf-8'));
  await context.route(POSTHOG_URL_GLOB, (route) =>
    route.fulfill({ status: 200, contentType: captureFixture.contentType, body }),
  );
}
