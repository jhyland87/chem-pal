/**
 * Vitest global setup for the Chrome e2e suites: builds the extension once per
 * run, so every suite loads the same `build/` instead of rebuilding it.
 * @module globalSetup
 */

import { execSync } from 'node:child_process';
import path from 'node:path';

/**
 * Builds the extension the way users get it (`--mode=production`), so the
 * suites exercise the minified bundle with dev-only branches tree-shaken out.
 * @example
 * ```ts
 * // configs/vitest.e2e.config.ts
 * test: { globalSetup: ['e2e/helpers/globalSetup.ts'] }
 * ```
 * @source
 */
export function setup(): void {
  execSync('pnpm build:e2e', { cwd: path.resolve(__dirname, '..', '..'), stdio: 'inherit' });
}
