# Changelog

All notable changes to ChemPal are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Each released section below is what users see in the extension's update prompt
and on the GitHub release page — the release workflow extracts the section
matching the tag being built (see `tools/extractChangelog.js`). Write entries for
users, not for the commit log: describe what changed for someone using ChemPal,
one line per change, grouped under **Added** / **Changed** / **Fixed** /
**Removed**.

## [Unreleased]

## [1.22.0] - 2026-12-17

### Added

- Nine new interface languages: Chinese (Simplified), Czech, French, Italian, Japanese,
  Korean, Latvian, Lithuanian, and Portuguese (Brazil). Pick one under Settings → Language.

### Changed

- When a supplier blocks ChemPal, is down, or keeps failing during a search, ChemPal now stops
  sending it requests for the rest of that search. Products it had already found still show, and
  other suppliers carry on as normal.

## [1.21.0] - 2026-12-12

### Added

- New supplier: Aus Chem Source.
- New supplier: Biomus.
- New supplier: Bonnymans.
- New supplier: Chemiekontor.
- New supplier: Fichema.
- New supplier: Fischar.
- New supplier: Home Science Tools (chemicals only).
- New supplier: Lab Supply.

### Changed

- Result rows now get a light highlight when you hover over them, in both light and dark mode.
- The keyboard shortcut help shows Backspace as ⌫, Enter as ⮐ and Escape as ␛.

### Fixed

- While a search is running, the "Found n results from s suppliers" message now counts every
  result, even when a table filter from the previous search is still on.

## [1.20.0] - 2026-12-12

### Added

- A supplier that keeps failing is now switched off automatically after three failed searches in a
  row, so it no longer slows down every search. A search that just finds no matches doesn't count.
  ChemPal tries the supplier again later by itself, and you can switch it back on at any time in
  **Settings → Supplier Status**, which also shows why it was switched off.
- Usage statistics now record when a supplier is switched off for failing and when it comes back,
  with the supplier name and the kind of failure. Turn them off with **Share usage data** in Settings.
- **Reset to defaults** in the results table's column menu restores the default set of columns.
- New supplier: ArtCraft Chemicals.
- New supplier: ASIS Scientific.
- New supplier: ChemMarkt.
- New supplier: CQ Concepts.
- New supplier: Duda Diesel (chemicals only).
- New supplier: DutchChems.
- New supplier: Mistral.
- New supplier: Seattle Pottery Supply.
- New supplier: Skylighter.
- New supplier: Stellar Chemical.
- New supplier: United Nuclear (chemicals and metals only).

### Changed

- The PubChem column and product details now link to the PubChem page for any product with a CAS
  number.
- Clicking the empty space in a results row expands or collapses it.
- The **Supplier Status** list in Settings now scrolls inside its own section.

### Fixed

- Product names from some suppliers showed codes such as `&#8211;` in place of dashes and other
  symbols.
- The "something went wrong" screen could itself fail and leave a blank page.

## [1.19.0] - 2026-12-06

### Added

- Price reduction alerts: right-click a product in the results and choose **Enable price reduction
  alerts**. ChemPal checks the product in the background and shows a notification when its price
  drops. The toolbar icon also flashes, then shows how many products dropped (for example **↓2**)
  until you look at them. Manage your alerts in **Settings → Price Alerts**.
- **Settings → Advanced** now has a check interval and a minimum price drop for price alerts.
- Usage statistics now count price alerts added, removed and triggered, with the supplier and the size
  of the drop but never the product. Turn them off with **Share usage data** in Settings.
- New supplier: ChemicalShop.

### Changed

- The chemical details window (opened by clicking a chemical's name above the results) now shows
  each source's information as soon as it arrives. A slow or unavailable source no longer holds up
  the rest; it shows its own loading or "unavailable" note instead, and reopening the window is
  much faster.

### Fixed

- Sale prices are now used for suppliers that list them separately from the regular price (AladdinSci,
  Chemsavers, and the Wix-based stores). Price charts for discounted products may show a one-time step.
- AsesChem prices are shown in Indian rupees and converted correctly. They were previously read as
  US dollars.

## [1.18.0] - 2026-11-15

### Added

- The diagnostic logs now record how each supplier's search ended, so a supplier that keeps failing
  can be spotted sooner. Turning off **Share usage data** stops them.

### Changed

- Searches finish sooner: ChemPal now searches up to 8 suppliers at once instead of 3, and adds
  results to the table in small batches instead of one row at a time.
- Repeat searches hit the cache more often: it now keeps many more supplier results before
  discarding the oldest.

### Fixed

- One slow supplier no longer ends the whole search. A supplier that runs past the max search
  time is now stopped on its own, and the other suppliers keep going.

## [1.17.0] - 2026-10-09

### Changed

- ChemPal opens faster: the startup bundle is about 40% smaller. The interface now loads only the
  language you've selected (the other translations load on demand), and several unused pieces of
  third-party code were trimmed from startup.

### Added

- ChemPal now sends short diagnostic logs of warnings and errors to PostHog, the same service that
  receives the existing usage statistics, so problems like a supplier site changing its layout can
  be spotted and fixed sooner. Turning off **Share usage data** in Settings stops them. See
  the Privacy Policy for exactly what a log can contain.

### Fixed

- Alliance Chemical results now appear. Its website was missing from the extension's list of
  permitted sites, so the supplier was silently skipped on every search.
- Laballey results now appear again. Its search service had replaced the access key ChemPal used,
  so searches came back empty. ChemPal now looks the key up from the Laballey site itself and
  refreshes it automatically if it changes again.

## [1.16.0] - 2026-10-07

### Added

- Each searched chemical now appears as a clickable chip above the results. Click one for a details
  panel with its IUPAC name, synonyms, formula, SMILES, molar mass, structure, NFPA fire diamond,
  GHS hazard pictograms, solubility and exposure limits, with a link to PubChem. Searches like
  `(sodium OR potassium) hydroxide OR potassium carbonate` get one chip per reagent.
- Dutch (Nederlands) translation of the interface.
- A checkbox under the supplier filter in the search drawer turns the selected suppliers into an
  exclusion list, so you can search every supplier except the ones you pick. Suppliers you have
  disabled stay disabled.
- New supplier: LabStuff.

## [1.15.1] - 2026-10-05

### Changed

- ChemPal is now published to the Chrome Web Store automatically with each release, so Web Store
  users get updates as soon as they clear review. No behavior changes from 1.15.0.

## [1.15.0] - 2026-10-05

### Added

- New "Suggest advanced search" setting: when a basic search finds nothing, ChemPal suggests an
  advanced search combining the compound's three most common alternative names and its CAS
  number. Searches that were already advanced get a simpler-phrase hint instead.

## [1.14.2] - 2026-09-16

### Fixed

- DIY Chemicals: descriptions no longer show a stray "DOWNLOAD SDS" link — it's now a proper
  SDS download in its own column.
- DIY Chemicals: variants of the same product no longer show identical names in the results
  table — each now shows its actual size/option (e.g. "Size: 40 Pound Pail (40lbs), Item
  Form: Sodium Metasilicate (Anhydrous)").

## [1.14.1] - 2026-09-15

### Added

- New supplier: DIY Chemicals.

### Changed

- Crash reports sent to our anonymous analytics now also include the React component tree
  that was rendering when the error happened, making crashes easier to track down. Still
  covered by the same **Settings → Behavior → Share anonymous usage data** toggle, and still
  no user data or search terms are included.

## [1.13.0] - 2026-09-12

### Changed

- Crash reports sent to our anonymous analytics now include the stack trace and the file/line
  where the error happened, so bugs are easier to track down. Still covered by the same
  **Settings → Behavior → Share anonymous usage data** toggle, and still no user data or search
  terms are included.

## [1.12.0] - 2026-09-06

### Added

- The loading overlay now shows the molecule you searched for as a slowly rotating 3D
  structure, fetched from PubChem. Queries PubChem has no structure for keep the original
  spinning cubane loader.

### Changed

- The popup opens faster — supplier code, the results grid and the stats charts now load
  only when they're actually needed instead of on every open.

### Fixed

- Reloading the extension no longer records it as a version upgrade.

## [1.11.0] - 2026-08-25

### Added

- Anonymous search timing, so slow searches can be spotted and the suppliers behind them
  improved. Searches that end early — because you pressed Stop, or because they ran out of
  time — are now recorded separately, along with how many results had come back first.
  Covered by the same **Settings → Behavior → Share anonymous usage data** toggle as
  everything else — turn it off and nothing is sent.

## [1.10.0] - 2026-08-16

### Added

- Anonymous install and update events, so the number of people on each version is visible
  and problem releases can be spotted sooner. An update event records which version you
  upgraded from. Covered by the same **Settings → Behavior → Share anonymous usage data**
  toggle as everything else — turn it off and nothing is sent.

## [1.9.0] - 2026-08-16

### Changed

- Anonymous usage and error statistics now go to PostHog instead of Google Analytics. What
  gets collected is unchanged — which searches are run, how many results they return, and
  when the extension hits an error — and **Settings → Behavior → Share anonymous usage
  data** still turns it off. The old analytics identifier is discarded and replaced with a
  new random one.

## [1.8.0] - 2026-08-13

### Added

- **Address-bar search:** type `chem` then Space (or Tab) in the browser's address bar,
  followed by your search, to look up suppliers without opening ChemPal first.
- **Keyboard shortcut:** press `Ctrl+Shift+Y` (`⌘+Shift+Y` on Mac) to open ChemPal. You can
  change the keys from your browser's extension-shortcuts settings.
- Removing ChemPal now opens a short, optional feedback form so you can tell us what could
  be better — it helps shape what gets built next.
- A **Terms of Service** is now published alongside the Privacy Policy, covering how ChemPal
  works as a comparison tool and your responsibility for buying and handling chemicals safely
  and legally.

## [1.7.1] - 2026-08-04

### Added

- New supplier: **LabPro Services**.
- New supplier: **HyperFuels**.
- **Full Reset** in Settings → Actions: clears all stored data (settings, history, caches,
  price history, and saved exports) and reloads, after a confirmation prompt.

### Changed

- Cache and price-tracking sub-options are now disabled while their feature is turned off,
  so there are no settings that quietly do nothing.

### Fixed

- The Purity column now hides correctly when auto-hide is on and no result has a grade or
  purity value (previously it stayed visible even when empty).
- The price Trend and Change columns now auto-hide when a result set has no price-history
  data (e.g. a first-time search), and come back when it does — they no longer stay stuck
  visible-but-empty.

## [1.7.0] - 2026-08-01

### Added

- **Report a bug** from the About dialog, the quick-actions menu, and Settings. It opens a
  prefilled report — a GitHub issue, or an account-free Google form — with helpful diagnostics
  already filled in for you to review and edit. Nothing is sent until you submit it yourself.
- A **Report Error** option now appears if ChemPal hits an unexpected error, so you can send
  the details in a couple of clicks instead of hitting a dead end.
- Lightweight usage and error analytics (searches run, result counts, and crashes) to help
  prioritize fixes and improvements. No accounts and no personal data.

### Changed

- Updated the **privacy policy** to cover the new usage/error analytics and the bug‑reporting
  flow — what's sent, to whom, and what stays on your device.

## [1.6.1] - 2026-07-28

### Added

- New supplier: **Albo Chemicals**.
- A gentle **review prompt** for long-time, active users, with a one-click link to leave a
  review — and no repeat nagging once you've responded.
- New advanced setting to override each supplier's **search-time budget** (leave empty for
  the default, or set `0` to remove the limit).

### Changed

- Settings now show your cache lifetime in days and how many suppliers are excluded or
  disabled at a glance.

### Fixed

- Choosing **Later** on the "update available" prompt now keeps it hidden across popup
  reopens and refreshes, instead of reappearing right away. (The **✕** still dismisses a
  version for good.)

## [1.6.0] - 2026-07-26

### Added

- New **Price Trend** column in the results table (opt-in via the column menu): a small graph
  of a product's recorded price history, colored green when the price is trending down and red
  when up. Hover it for the exact change.
- New **Clear all filters** button in the advanced-search drawer.

### Changed

- Advanced-search filters now work together: choosing a shipping type or country greys out —
  and stops searching — suppliers that can't match, and selecting suppliers greys out shipping
  and country options they can't fulfill. Shipping scope is treated as a hierarchy, so a
  worldwide supplier also counts as international, domestic, and local.
- The advanced-search and column-filter buttons now highlight when filters are active and show
  how many on hover.

### Fixed

- The **Availability** search filter no longer hides every result.
- Your page and rows-per-page are now remembered when you reload.
- When a search or its filters return nothing, the table now explains why and offers a
  one-click way to retry without filters or clear the column filters.

## [1.5.0] - 2026-07-24

### Added

- New **Unit Price** column in the results table showing the price per base unit (e.g.
  `$0.08/g`, `$0.005/mL`, `$19.99/pcs`), so listings of different sizes can be compared at a
  glance. Always uses the same base unit per measure (grams, millilitres) so the column
  sorts correctly.
- New **Group product variants** display setting (on by default). Turn it off to give each
  product variant its own row in the results table, so sorting or filtering by price,
  quantity, or unit price ranks every variant across all suppliers at once — expanding a
  variant row links back to its main product.
- New supplier: ScienceLab.
- Improved the search by CAS number, molecular formula, or SMILES on suppliers that only
  search by product name: the identifier is looked up on PubChem and the resulting chemical
  name is searched instead, so e.g. "Na6O18P6" or "10124-56-8" now finds Sodium
  Hexametaphosphate.

### Changed

- Clicking a product image now opens an in-page gallery — a larger view with next/previous
  arrows and a thumbnail strip to jump between photos — instead of opening the image in a new
  browser tab.

## [1.4.0] - 2026-07-21

### Added

- Suppliers that restrict shipping on their own website but ship more freely through their eBay
  or Amazon store now say so in the expanded product row, with a link to the store.
- Suppliers that list extra products on their eBay or Amazon store now note it in the expanded
  product row, with a link to the store.
- New supplier: Daily Bio USA.
- New supplier: Orbit Natural Product Derivatives.
- New supplier: Consolidated Chemicals & Solvents
- Export search results to an Excel (.xlsx) file from the results right-click menu, with past exports saved to the History tab for re-download.

### Changed

- Search now matches product titles more leniently by default, so relevant products are less likely to be filtered out.
- Re-enabling Chemsavers as an Amazon restricted supplier

### Fixed

- Chemical grades written as a labeled field (for example `Grade: Reagent`) in a product
  description were not detected, so those products showed as **Ungraded**.
- Liter-sized products (for example `1 LITER`) were not always recognized, so their pack size
  could be dropped.

## [1.3.0] - 2026-07-19

### Added

- Update prompt: ChemPal now tells you when a newer version is available, with a
  **What's new** summary of the release. Web Store installs can apply the staged
  update straight from the prompt; manual installs get a link to the release.
- After updating, ChemPal shows what changed in the version you moved onto.

### Fixed

- The About panel's update check reported "up to date" when a newer version was
  actually available, and vice versa.
- Search logic: The search logic has been improved after rigorous testing and should
  yield more suitable results.
- I18n updates/fixes for multiple languages.
- Rendering issues for smaller screens resolved.

## [1.2.0] - 2026-07-18

### Added

- Options page for configuring ChemPal outside the popup.
- Demo mode assets for showcasing the extension.

### Changed

- Improved reagent-grade and purity parsing, so more products report a usable
  grade.
- Products with no detectable grade now show **Ungraded** instead of an empty
  purity column.
- Moved the active search query into the results table header to free up
  vertical space.
- Expanded and corrected the bundled translations.

### Fixed

- Search failing to return results in some cases.

### Removed

- The native side panel, in favor of the popup and full-tab views.

## [1.1.0] - 2026-07-14

Released before this changelog was introduced. See the
[1.1.0 release notes](https://github.com/jhyland87/chem-pal/releases/tag/v1.1.0).

## [1.0.0] - 2026-07-11

Released before this changelog was introduced. See the
[1.0.0 release notes](https://github.com/jhyland87/chem-pal/releases/tag/v1.0.0).
