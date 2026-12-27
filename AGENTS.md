# AGENTS.md

Guidance for AI coding agents working in this repository. Humans: see
[README.md](README.md) and [RELEASING.md](RELEASING.md).

## What this is

ChemPal is a **Manifest V3 browser extension** (Chrome and Firefox) that searches ~30
chemical suppliers from one interface and normalizes their prices and quantities into a
comparable table. React 19 + MUI 7, TypeScript, Vite, pnpm, Node ≥ 22.15.0.

Entry points: `index.html` → `src/main.tsx` (popup and full-tab UI),
`options.html` → `src/options.tsx` (options page), `src/service-worker.ts` (background).

## Commands

Run these from the repo root with `pnpm`.

| Task | Command | Notes |
| --- | --- | --- |
| Typecheck | `pnpm type-check` | `tsc -b`. **`tsc --noEmit -p tsconfig.json` silently checks nothing** — don't use it. |
| Lint | `pnpm lint` | ESLint over `src`, excluding test/fixture/mock files. |
| Unit tests | `pnpm test:run` | **Always via this script.** Bare `vitest` skips `configs/vitest.config.ts` and disables the no-network fetch guard. |
| Coverage | `pnpm test:coverage` | Fails below `coverage.thresholds` in `configs/vitest.config.ts`. Raise them when coverage improves; never lower them to pass. |
| E2E (Chrome) | `pnpm test:e2e:chrome` | Prefix `E2E_HEADED=1` to watch it. |
| E2E (Firefox) | `pnpm test:e2e:firefox` | Load smoke test only — see below. |
| Dev build | `pnpm build` | Output in `build/`. `build:firefox` for `build-firefox/`. |
| Prod build + pack | `pnpm build:prod` | Produces the signed `.crx`. |
| API docs | `pnpm run docs` | TypeDoc into `docs/`. `pnpm docs:www` serves them. |
| Codegen | `pnpm run generate` | Logos. Runs automatically as `prebuild`. |

Two script names collide with pnpm's own subcommands and **must** be run as
`pnpm run docs` and `pnpm run pack` — plain `pnpm docs` / `pnpm pack` invoke pnpm's
builtins and fail with a usage error.

Two commits are pure reformatting and would otherwise dominate `git blame`. Skip them once
per clone:

```bash
git config blame.ignoreRevsFile .git-blame-ignore-revs
```

`pnpm run generate` produces two checked-in artifacts:

- `public/static/images/logo/*`, from the logo template, supplier list, and plugin version.
- `src/constants/supplierMeta.generated.ts`, the supplier display/shipping metadata the UI
  reads at mount. `tools/generate-supplier-meta.js` extracts it from the supplier classes'
  `static` fields via the TypeScript AST — the modules are never evaluated — so the classes
  stay the single source of truth while the popup avoids loading the supplier layer. Never
  hand-edit it; `src/suppliers/__tests__/supplierMeta.test.ts` fails if it goes stale.

Both fingerprint their inputs and **skip** when nothing changed (stamps in
`node_modules/.cache/chempal/`), so repeated builds no-op instead of regenerating. Force with `FORCE_LOGO_GEN=1` /
`FORCE_SUPPLIER_META=1`, or `pnpm run generate-logo-files --force` /
`pnpm run generate-supplier-meta --force`. Both outputs are deterministic, so a genuine
regeneration normally produces no `git` churn; if it does, an input actually changed and the
diff is real.

## Layout

- `src/suppliers/` — one class per supplier plus shared `SupplierBase*` platform bases.
  `index.ts` is the barrel that decides which suppliers are live. A supplier's response types,
  type guards and helpers are exported from its own module, above the class — not from
  `src/types/` or `src/utils/typeGuards/`, which hold only shared ones.
  A supplier whose products can be refetched sets `public static readonly supportsPriceAlerts:
  boolean = true` literally on the concrete class, overrides `queryProductsById` (platform bases
  already do), and is exported from `priceAlertSuppliers.ts` (bundled into the service worker;
  guarded by `supplierMeta.test.ts`). Then run `pnpm run generate`.
- `src/background/` — service worker jobs (price alerts).
- `src/events/` — typed event buses: `searchEvents.ts` (search lifecycle, on `window`) and
  `supplierEvents.ts` (what a supplier did: requests, products, errors). Suppliers emit these and
  never call the stats store; `src/utils/statsRecorder.ts` maps events to its counters, started
  from `src/main.tsx`.
- `src/utils/` — `ProductBuilder`, `Logger`, `search-query/` (AST parsing), `typeGuards/`.
- `src/helpers/` — domain parsing: currency, quantity, CAS, SMILES, purity/grade; plus the typed
  supplier errors (`supplierErrors.ts`) and the normalizer (`toSupplierError.ts`).
- `src/components/SearchPanel/` — the results table and search UI (the bulk of the app).
- `src/_locales/<lang>/messages.json` — 17 locales, Chrome i18n format.
- `configs/` — vitest, playwright, and typedoc configs. Tests need the config flags.
- `tools/` — build/codegen node scripts (`generate-logo-files.js`,
  `extractChangelog.js`, `pack-extension.js`).
- `plugins/` — local TypeDoc plugins, including the taxonomy index.
- `e2e/` — Playwright-driven extension tests. `demo/` — the scripted demo recording.
- `dev/` — **gitignored scratch**, not source. Don't read it for patterns or edit it.
- `docs/` — **generated** TypeDoc output. Never hand-edit; regenerate with `pnpm run docs`.

## Conventions and invariants

**TypeScript style lives in [STYLEGUIDE.md](STYLEGUIDE.md)** — the Google TypeScript style
guide plus ChemPal's deviations. Read its first table before writing code; the one that
catches people out is **no `as` / `!` assertions outside test files**.

Formatting is Prettier's job — `pnpm format`, or `pnpm format:check` in CI. Don't hand-fix
quotes or wrapping. `.prettierignore` deliberately excludes `src/_locales` and the `themes/`
submodule; leave those exclusions alone.

Project invariants beyond style, all of which have bitten before:

- **Every function gets a TSDoc block**, including non-exported private helpers — never a
  plain `//` note above a function. `tsdoc/syntax` is an ESLint **error**, so malformed
  blocks fail `pnpm lint`. Tag set and taxonomy: the `typedoc-comments` skill.
- **Declare all class properties at the top of the class**, above the methods. Don't
  interleave a field with the one method that uses it — supplier classes in particular
  keep their whole config block up top.
- **i18n changes hit all 17 locales.** Adding, renaming, or rewording a key in
  `src/_locales/en/messages.json` means the same edit, properly translated, in every other
  folder under `src/_locales` (`cs`, `de`, `es`, `fi`, `fr`, `hi`, `it`, `ja`, `ko`, `lt`, `lv`,
  `nl`, `pl`, `pt_BR`, `ru`, `zh_CN`). Edit them as text — never round-trip a whole `messages.json`
  through a JSON serializer, because placeholder formatting differs between files and a
  reserialize rewrites every key. See the `add-i18n-key` skill.
- **Quantity has two layers.** `quantity` + `uom` are the friendly-metric *display* pair
  (imperial input is converted at the store boundary via `toMetricQuantity`);
  `baseQuantity` is the *sort* scale (`toBaseQuantity`). There is no display-layer
  formatter — don't add one.
- **`ProductBuilder` optional-field setters take `unknown`** and guard internally, so
  suppliers can pass raw scraped values without pre-checking. Required and overloaded
  setters stay strictly typed.
- Named imports from `react` (`import { useState } from "react"`), not the default
  namespace import.
- **Suppliers throw typed errors.** Anything a supplier search throws is a `SupplierError`
  subclass from `@/helpers/supplierErrors` — never a bare `Error`, `TypeError` or `HttpError`.
  Throw the most specific one with just a message (the base class adds supplier, query and
  request): a type guard rejected the shape → `SupplierResponseFormatError`; nothing usable in
  the body → `SupplierEmptyResponseError`; bad JSON/HTML → `SupplierParseError`; a refetched
  product is gone → `ProductUnavailableError`. Network, HTTP, 429, bot-check and abort errors
  come from `SupplierBase.fetch`; don't construct them. Prefer the assert functions over an
  `if (...) throw`: `assertResponseFormat(isFoo(body), 'Invalid foo response')` narrows `body`
  (also `assertNotEmptyResponse`, `assertProductAvailable`, `assertParsed`, `assertResponse`,
  `assertExpected`). The `httpGet*` helpers always throw
  on failure; they never return `undefined`.
- **Logger calls are `(message, { details })`**: a message plus at most one details object, never
  a bare value as the second argument (ESLint `no-restricted-syntax` enforces it). For a caught
  error, put its text in the message and the error itself under `error`, and name the catch
  variable `error`, not `err`/`e`:
  `` logger.warn(`Failed to load: ${getErrorMessage(error)}`, { error }) ``. `getErrorMessage`
  is in `src/helpers/exceptions.ts` (a `catch` variable is `unknown`, so `error.message` doesn't
  compile). Remote logs read the stack trace from the `{ error }` property. Don't end a message
  with `:` (the details are in the object, so it just reads as cut off) and don't use a lone word or
  variable name (`'results'`); write a short phrase saying what happened (`'Received search
  response'`). Lint enforces both.
  Remote logs made during a search automatically carry a `search_query` attribute and a random
  per-search `trace_id` (also sent as the OpenTelemetry trace id), so logs can be grouped by query or
  by run. `useSearch` sets `Logger.setContext`; supplier and factory loggers snapshot it at
  construction. Don't add the query to the message. Per-step tracing (`Received search response`, per-request messages) belongs at
  `debug` or `trace`: the default remote levels are `log`/`warn`/`error`/`fatal`. Use `fatal`
  only when a whole page or the app can't continue (an uncaught exception, a crashed UI); `trace`
  is for very fine detail (each request or streamed product) and is off unless selected.

### Tests that don't run

`configs/vitest.config.ts` has an `exclude` list. These files exist but **never run**, so a
green `pnpm test:run` says nothing about them:

- `src/helpers/__tests__/productBuilder.test.ts`
- `src/suppliers/__tests__/supplierMacklin.test.ts`
- `src/__tests__/**`

If you touch the code they cover, run them explicitly and expect breakage.

Tests that import `SupplierBase` must import `ProductBuilder` first — there is a
module-initialization cycle between them.

## Verifying a change

Order: `pnpm type-check` → `pnpm lint` → `pnpm test:run` → E2E if user-facing.
Details in the `verify-changes` skill.

Two hard limits worth knowing before you plan a verification:

- **The Vite dev server cannot verify extension behavior.** `chrome.*` is undefined there,
  so anything touching storage, messaging, or the service worker fails. To check by hand:
  `pnpm build`, then load `build/` unpacked in `chrome://extensions`.
- **Firefox E2E is a load smoke test only.** Playwright cannot drive `moz-extension://`
  UI pages, so `pnpm test:e2e:firefox` proves the extension loads and nothing more.

Prod builds strip MUI icon `data-testid` attributes — target results-header buttons by
`aria-label` or role instead. (`pnpm demo` builds prod.)

The extension console exposes `window.chempal` debug helpers from
`src/utils/debugConsole.ts` (`backgroundFetch`, `getProductById`, `storageBreakdown`,
`simulateUpdate`, …) and fuzzy-scorer probes from `src/utils/fuzzScorerLab.ts`
(`fuzzTest`, `astTest`, `getCachedTitles`) for testing filters offline against cached titles.

## Docs map

| File | Contents |
| --- | --- |
| [README.md](README.md) | Features, install, build prerequisites |
| [STYLEGUIDE.md](STYLEGUIDE.md) | TypeScript house style — modules, naming, types, classes, control flow, comments |
| [RELEASING.md](RELEASING.md) | The release workflow, signing key, version flow |
| [CHANGELOG.md](CHANGELOG.md) | Keep a Changelog format. Write entries **for users**. The release workflow extracts the tag's section via `tools/extractChangelog.js`, and it becomes the in-extension update prompt. **Never mention advanced mode** — leave out entries for advanced-mode-only features entirely, rather than describing them without the name. |
| `wiki_files/` | Source for the user-facing GitHub wiki |
| `pages/` | Long-form docs published into the TypeDoc site (privacy policy, cache migrations) |
| `STORE-LISTING.md` | Chrome Web Store listing copy |

## Skills

Repeating procedures live in `.claude/skills/`, and are worth reading before starting the
corresponding task even if you're not using Claude Code:

- `add-supplier` — the full checklist for adding a supplier (it touches more files than
  you'd guess).
- `typedoc-comments` — TSDoc tag set and order, `@example` formatting, the
  `@category`/`@group` taxonomy.
- `add-i18n-key` — adding or changing a message key across all 17 locales.
- `verify-changes` — what to run, and what each check does and doesn't prove.
- `cut-release` — cutting and publishing a release.
- `fix-supplier` — diagnosing and repairing a supplier whose storefront changed.
- `add-migration-step` — adding a cache migration step when a release changes the shape of
  data already cached in IndexedDB (vs. a `DB_VERSION` bump or a plain cache clear).

## Subagents and hooks

`.claude/agents/` holds two read-only helpers: `supplier-scout` (recon a storefront before
writing or repairing a supplier) and `invariant-reviewer` (checks a diff against the invariants
above). `.claude/settings.json` is shared: it formats edited `.ts`/`.tsx` files with Prettier and
blocks hand-edits to generated files (`docs/`, `supplierMeta.generated.ts`, the logo set).
Personal permissions go in the gitignored `.claude/settings.local.json`.

`.cursor/rules/` gives Cursor path-scoped pointers to this same guidance. Cursor has no
format hook, so its core rule says to run `pnpm format`. Change conventions in these docs and
skills, not in the `.mdc` files.
