# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

KeenSense is a Chrome/Firefox/Edge/Safari extension (Manifest V3) that tracks product prices across any website. Local-first — all data stays in `chrome.storage.local`.

## Build Commands

Use the `Makefile` from the repo root, or run `npm` scripts directly from `extension/`.

| Task | Make (repo root) | Direct (`extension/`) |
| --- | --- | --- |
| Production build (Chrome + Firefox + Edge + Safari) | `make build` | `npm run build` |
| Dev build with watch (Chrome) | `make watch` | `npm run watch` |
| Dev build with watch (Firefox) | `make watch-firefox` | `npm run watch:firefox` |
| Dev build with watch (Edge) | `make watch-edge` | `npm run watch:edge` |
| Dev build with watch (Safari) | `make watch-safari` | `npm run watch:safari` |
| Generate Xcode project (Safari) | `make safari-xcode` | — |
| Lint | `make lint` | `npm run lint` |
| Lint + autofix | `make lint-fix` | `npm run lint:fix` |
| Format | `make format` | `npm run format` |
| Format check | `make format-check` | `npm run format:check` |
| Tests | `make test` | `npm test` (== `vitest run`) |
| Tests (watch) | `make test-watch` | `npm run test:watch` |
| Format + lint:fix | `make fix-all` | `npm run format && npm run lint:fix` |
| Install deps | `make install` | `npm install` |
| Clean `dist/` | `make clean` | — |

Build output:
- `extension/dist/chrome/` — Load as unpacked extension in `chrome://extensions`
- `extension/dist/firefox/` — Load as temporary extension in `about:debugging`
- `extension/dist/edge/` — Load as unpacked extension in `edge://extensions`
- `extension/dist/safari/` — Input to `safari-web-extension-converter` for Xcode project

## Architecture

### Build System

esbuild bundles TypeScript/TSX with two output formats:
- **ESM** — service worker (Chrome/Edge), offscreen document (Chrome/Edge), popup, dashboard
- **IIFE** — content script, Firefox/Safari background event page

Static assets (`static/`) are copied into `dist/{chrome,firefox,edge,safari}/` before bundling. Manifests are merged from `manifest.base.json` + platform overlay (`manifest.chrome.json`, `manifest.firefox.json`, `manifest.edge.json`, or `manifest.safari.json`).

### Extension Components

**Background Core** (`src/background/background-core.ts`) — Central coordinator. Handles all message routing, product CRUD, scheduled price checks via `chrome.alarms` (every 3 hours by default), price drop notifications. Platform-agnostic — receives a `PlatformAdapter` via `registerBackground()`.

**Chrome Service Worker** (`src/background/service-worker.ts`) — Thin Chrome adapter. Manages the offscreen document lifecycle and delegates scraping via `chrome.runtime.sendMessage`. Check runs, store analysis and tracking overlap and share one offscreen document: it closes when the last of them releases it.

**Event Page Background** (`src/background/background-document.ts`) — Shared background entry for Firefox and Safari. Both use a non-persistent event page with direct DOMParser access. Delegates extraction to the shared pipeline (no offscreen document needed).

**Content Script** (`src/content/content.ts`) — Injected into the active tab when the user chooses to pick the price. `element-picker.ts` shows what KeenSense reads from the element under the pointer and saves the clicked one. The arrow keys and Enter do the same without a pointer. When the page has no price but says that the product is unavailable, `stock-offer.ts` offers to track the stock first. `panel.ts` draws the messages; a new run of the script closes the panel of an earlier one. The popup detects the price by itself, with `detect-probe.ts`.

**Offscreen Document** (`src/offscreen/offscreen.ts`) — Fetches product HTML and parses it with DOMParser. Runs all extraction methods with logging, falls back to CSS selector. Used for background price re-checks since service workers can't use DOMParser. Of the extension APIs Chrome gives it only `chrome.runtime`: the LLM functions of `shared/storage.ts` that run there send an `LLM_STORAGE` message to the service worker. Both `offscreen.ts` and `background-document.ts` are thin wrappers that delegate to `shared/extraction-pipeline.ts`.

**Popup** (`src/popup/`) — Preact UI (360px) about the page that is open: the tracked product with its price, history, target and lists (`TrackedView`), a found price to track (`DetectedView`), or the products that are cheaper now (`IdleView`). When the page states another price than the saved one, the popup starts a check. It links to the dashboard.

**Dashboard** (`src/dashboard/`) — Full-page Preact UI with four tabs: Products (with the user's lists, filters, sorting and a product pane), Stores, Checks (`#logs`) and Settings. The hash holds the whole view, e.g. `#products?list=…&id=…`; `tabs.ts` reads and builds it. `chrome.runtime.openOptionsPage()` opens the dashboard at `#settings`.

**Shared UI** (`src/ui/`) — Components and texts that the popup and the dashboard both use: the price label, the price chart, menus, the target field, the list picker. `product-issue.ts` alone decides what is said about a product whose price may be out of date, and which button fixes it. `undo.ts` keeps what the user deleted in `chrome.storage.session`, so the popup and the dashboard offer the same undo, also after the popup was closed.

### Domain Layer

`src/domain/` contains pure business rules — no `chrome.*` imports, no side effects, no I/O.

- `constants.ts` — All numeric thresholds, TTLs, and caps (single source of truth)
- `predicates.ts` — Named business rules as pure functions (price drop detection, notification eligibility, product state checks)
- `product-status.ts` — Product status transition function (active/degraded/paused/error state machine)

**Import rule**: `domain/` imports only from `shared/types.ts`. Nothing in `domain/` imports from `shared/storage.ts`, `background/`, `popup/`, or any `chrome.*` API.

### Shared Modules

Do not name a shop in the code, tests, docs or `design/`. Recognise it by its page and address, and give its module a neutral name (`bazaar`, `style-color`). Tests use `shop.example.com`. Shop engines such as Shopify may be named.

- `shared/types.ts` — Core types: `TrackedProduct`, `ExtractionMethod`, `CheckLogEntry`
- `shared/messages.ts` — Message type constants and typed message interfaces
- `shared/storage.ts` — `chrome.storage.local` CRUD wrappers for products and check logs. All RMW writers are split into public locked entries (wrapped in `withStorageLock`) and private `*Unlocked` bodies; composite writers (e.g. `removeProduct`) call only the unlocked helpers to avoid reentrancy deadlock. Quota-exceeded writes trigger a prune-on-overflow retry via `withQuotaGuard` + `shared/storage-prune.ts`.
- `shared/storage-lock.ts` / `shared/storage-prune.ts` — Storage atomicity primitives (single global `navigator.locks` lock, quota-overflow pruner).
- `shared/logger.ts` — `createLogger(module)` for structured logging; set `globalThis.KEENSENSE_LOG_LEVEL = 'debug'` from the SW console to surface debug-level entries.
- `shared/extraction.ts` — Multi-method structured price extraction (JSON-LD, Open Graph, Microdata) with diagnostic logging via `extractWithLog()`. `extractStructuredAvailability()` reads the stock of the product or of the tracked variant. Pass both functions an `ExtractionContext` with the tracked variant's ID and attributes: without it they describe the product as a whole. `resolveVariant()` alone decides which variant is meant, so price, list price and stock come from the same one. When the product lists variants but not the tracked one, there is no price, and the stock is `unknown` unless every listed variant is sold out. When it lists none and states one price, that price counts even if the page words the option differently, but then the stock is `unknown` unless the product is sold out.
- `shared/availability.ts` — `normalizeAvailability()` maps schema.org and Open Graph values to a `StockStatus`; `classifyText()` does the same for visible text in nine languages; `splitStockNote()` takes the note off an option label ("M - Only 2 left"), but leaves names ("Discontinued Edition")
- `shared/size.ts` — `isSameSize()` tells that two labels name one size ("M" and "Medium", "EU 42" and "42", but not "UK 4" and "4"). `resolveVariant()` uses it for the `size` attribute only.
- `shared/platform-data.ts` — `withPlatformData()` combines the page's structured data with the platform's own. The content script (tracking) and `runExtraction()` (checks) both call it: a rule added to one of them only makes the first check report a change that never happened.
- `shared/extraction-pipeline.ts` — Split into `runExtraction()` (extraction from pre-fetched HTML) and `runExtractionPipeline()` (fetch + extraction). Both Chrome offscreen and Firefox background route pre-fetched HTML (tab acquisition) to `runExtraction()` and network acquisition to `runExtractionPipeline()`.
- `shared/price.ts` — Price parsing (handles US/European formats), currency detection, formatting, URL normalization
- `shared/platforms/` — Pluggable platform registry. Each retailer is a `PlatformModule` exporting `id`, `displayName`, `detect`, `constraints`, and optional `detectVariantState` / `extractVariantPrice` / `readProductId` / `canonicalizeUrl` / `detectChallenge` hooks. Adding a platform = one new file + one entry in `platforms/index.ts`. `chrome.storage` carries platform IDs as opaque strings; unknown IDs self-heal via `findPlatform()`. Variant strategies (`platforms/variant-strategies/index.ts`) live as a curated static array, not a pluggable registry; adding a new one is a one-file change with no automatic discovery.
- `shared/acquisition-policy.ts` — `computeAcquisitionPolicy()` combines three layered sources — platform constraints (static), per-domain learned signals (TTL'd), default — into a single `AcquisitionPolicy` consumed by `routeAcquisition`. `detectBotSignals()` runs the generic vendor matcher *and* the platform's `detectChallenge` hook; an HTTP 200 + challenge body flips `backgroundFetchBlocked`. Match only markers of the page a vendor serves *instead of* the shop: ordinary pages also load Cloudflare's `challenge-platform` and Turnstile scripts.
- `background/store-intelligence.ts` — Three-tier store analysis engine (Tier 1: deterministic heuristics in service worker, Tier 2a/2b: Chrome AI in offscreen document). Produces `StoreIntelligence` cached on `StoreProfile.intelligence`
- `shared/recipe-promotion.ts` — Domain recipe generalization from per-product DSL recipes (structural similarity, selector generalization, template fingerprinting)
- `utils/selector.ts` — CSS selector generation from clicked elements (id → data-* → itemprop → class → nth-of-type path). It takes the first that finds only this element, and skips attribute values and classes that repeat the price or tell the stock

### Acquisition Layers

The check orchestrator (`src/background/check-orchestrator.ts`) routes each product check through up to three acquisition layers:

1. **existing_tab** — If the product URL is already open in a browser tab, extract from the live DOM
2. **network** — Fetch the page via HTTP in the offscreen document (Chrome) or event page (Firefox)
3. **background_tab** — Open a new hidden tab, wait for page load, then extract

Routing is driven by an `AcquisitionPolicy` (see `shared/acquisition-policy.ts`) computed from three layered sources:
- **Platform** (static): a module with `acquisitionPreference: 'tab-first'` (e.g. large marketplaces) is always tab-first.
- **Learned** (TTL'd per-domain): `backgroundFetchBlocked=true` (TTL: 24h) or `requiresJsForPrice=true` (TTL: 7d) escalates to tab-first.
- **Default**: network-first with tab fallback.

Two answers need a background tab, on manual checks too: a platform with `siteCharacteristics.loadsVariantStockByScript` gave the price of the tracked variant but not its stock, or the page states only a price range and the product has a saved selector and variant actions. An open tab that gives such an answer does not replace the background tab.

Tab budget per run: conservative (3/1), balanced (5/2), aggressive (8/4) for regular/variant checks. A product that needed a tab when the budget was used up is marked `isTabCheckDeferred`, and `orderForRun()` puts it first in the next run. Tab-heavy marketplaces consume the budget more quickly — users with many such products may want the aggressive preset. Tab extraction uses a two-pass strategy: Pass 1 reads the selected options and the saved selector from the live DOM (`price-extractor.js`); its price counts only when the data is `unresolved`. Pass 2 captures `outerHTML` and routes through the full extraction engine.

### Storage Discipline

All writes to `chrome.storage.local` go through `shared/storage.ts` wrappers, which apply `withStorageLock` + `withQuotaGuard`. Internal cross-writer calls (e.g. `removeProduct` deleting recipes and check logs) call private `*Unlocked` helpers inside one lock acquisition — never the public locked entries — because `navigator.locks` is non-reentrant.

A check that ran without a connection (`navigator.onLine` is false) is dropped: it says nothing about the product. After five failures in a row the scheduled checks skip a product; "Check all prices" tries it again.

A check takes seconds, and the user may pause, change or delete the product meanwhile. Save its result with `changeProduct()`, which hands you the stored product inside the lock; never write back fields of the copy read before the check. `changeStoreProfile()` does the same for a store.

The only sanctioned bypasses are: `shared/storage-prune.ts` (prune runs inside `withQuotaGuard`, must do bare writes), and `background/migrations.ts` (one write of the data with its version and then the removal of old keys, without the quota guard, which deletes price history). Content-script reads of `storeProfiles` are allowed; writes must call `changeStoreProfile`.

#### Changing what is stored

`background/migrations.ts` brings saved data to the current schema version. It runs at every start of the background script and does nothing when the stored `schemaVersion` is current. Whatever reads products to write them back waits for it in `background-core.ts`.

- A new optional field needs no migration when its absence already means the right thing.
- Append a function to `MIGRATIONS` when a saved value would be invalid or mean something else to the new code: a renamed or required field, another unit, another form of a variant ID or option label. The version follows from the length of the list. Never edit or remove a function that has run on saved data.
- Put old field names and formats only in the migration, not in `TrackedProduct` or the code that reads it.
- To drop a top-level storage key, return it as `undefined`.
- Keep `TrackedProduct` flat: `updateProduct()` merges only the top level, so a partial update of a nested object would lose its other fields.

The default `historyRetentionDays` for new installs is 90 (down from 365). Existing users keep their stored value.

### Data Flow

1. User opens the popup → `detect-probe.ts` reads the page → the popup shows the price it found
2. User clicks "Track this price", or picks the price on the page → `ELEMENT_SELECTED` goes to the service worker
3. Service worker stores product in `chrome.storage.local`
4. Alarm triggers → check orchestrator routes each product through acquisition layers → extraction engine runs all methods on acquired HTML → updates storage → sends notification on price drop (for a product with a target price, only when the price reaches it)

### Domain Technical Profiling

`shared/site-profiler.ts` builds a `SiteTechnicalProfile` for each domain during extraction. Detects e-commerce platform via the `PlatformModule` registry (hosted-storefront, plugin-storefront, marketplace, etc. — extend by adding a module), JS framework (React, Vue, Angular, Next.js, Nuxt), CDN (Cloudflare, Akamai, Fastly, CloudFront), and bot protection. The bot-protection check combines a generic vendor matcher with each platform's `detectChallenge` hook, so vendor-specific challenge signatures live in their own module. Profiles are stored on `StoreProfile.technical` and drive acquisition routing. Profile flags have TTLs to prevent permanent stickiness from transient errors.

### Price Extraction Priority

Extraction methods are tried in order: Platform Data (variant extraction) → JSON-LD → Open Graph → Microdata → DSL Recipe → CSS Selector → Chrome AI → Cloud LLM. A product with `isPricePicked` is the exception: the user picked a price that the page's data did not state, so `runExtraction()` reads the selector first and never takes a price from that data, in a tab as in fetched HTML. When fetched HTML lacks the picked price, a tab is tried. When the page's data tells the tracked variant from the others (`ScrapePriceResponse.trackedVariant` is set), the later methods do not run: they would read the default variant. `not_listed` and `unresolved` (e.g. the page states only a price range) are not errors: the last price stays, checks go on, and `TrackedProduct.priceMissingReason` makes the popup and dashboard say that the price is not updated. The same goes for `other_currency`: a price in a currency that surely differs from the saved one is not compared with it, after a tab was tried. `isOtherCurrency()` lets one dollar pass for another, yen for yuan, and a bare "$" for anything. `unavailable` (sold out and without a price) only stops the old price from counting as a deal. For `unresolved`, a tab may supply the price through the saved selector, but only if the options selected in it (`selectedAttributes` from `price-extractor.js`) are the tracked ones. Neither AI runs for a sold-out product: it may have no price, and an AI would take one from another product. Each attempt is logged in `CheckLogEntry.attempts` with timing data for diagnostics. All acquisition paths (tab and network) feed into the same unified extraction engine.

### Cross-Browser Support

Chrome, Firefox, Edge, and Safari are built from shared source code via `esbuild.mjs`. The only platform divergence is in the background script:

- **Chrome/Edge** uses a service worker (`service-worker.ts`) + offscreen document for DOMParser
- **Firefox/Safari** uses an event page (`background-document.ts`) with direct DOMParser access
- **Safari** has no `chrome.notifications` (uses badge counter fallback), no `chrome.tabGroups`. Wrapped in a native macOS app via `safari-web-extension-converter`.

Both entry points call `registerBackground()` from `background-core.ts` with a platform-specific `PlatformAdapter`. The adapter interface has four methods: `openScrapeContext`, `closeScrapeContext`, `scrapePrice`, `enrichProduct`. Concurrent check runs are prevented via `navigator.locks` (auto-releases on service worker termination).

Firefox minimum version: 140 (required because the manifest declares `browser_specific_settings.gecko.data_collection_permissions`, recognized only by Firefox 140+). Firefox for Android is not supported.

Safari minimum version: 17.0. iOS is not supported.

### Safari Setup

Safari extensions must be wrapped in a native macOS app. After `make build` produces `dist/safari/`:

1. Run `make safari-xcode SAFARI_BUNDLE_ID=com.yourorg.keensense` (requires macOS + Xcode 16+)
2. Open the generated Xcode project
3. Set your Apple Developer Team in Signing & Capabilities
4. Build and run — Safari will prompt to enable the extension

The Xcode project is a local build artifact — do not commit it to git. Re-run the converter when the manifest version changes.

### Content Script Security

Content script renders inside a Shadow DOM. Use DOM element construction (`createElement`, `textContent`, `appendChild`) — never `innerHTML` with interpolated values. Numeric values from `parsePrice()` formatted via `toFixed(2)` are safe but still prefer DOM construction.

## Checks

There is no CI workflow. Run the checks locally:

```
make lint && make format-check && make test && make build && bash extension/scripts/check-platform-invariants.sh
```

## CSS Conventions

CSS files in `static/`: `theme.css` (tokens, buttons, icon buttons), `shared.css` (what the popup and the dashboard share), `popup.css`, and `dashboard/*.css`, which `esbuild.mjs` joins into `dashboard.css`. `theme.css` from its first `:root` on is also used by the panel in the shop's page, so keep `@font-face` above it. Do not use inline style overrides for sizing or spacing on shared components. `DESIGN.md` describes the design. Two colours have one meaning each: mint (`--deal`) is "cheaper than when the product was added", pink (`--alert`) is "the user should look at this". What stands on yellow, mint or pink gets the class `on-bright`, which turns it to ink in both themes. `static/art/` has the halftone pictures, shown by `ui/Art.tsx`, and the dots of the backgrounds (`screen-*.svg`), so set `background-color` on a field that has them: `background` removes them.

## Design Workspace

`design/` contains design references — HTML palette/logo studies, JSX component mockups (loaded via React CDN), and reference CSS under `design/styles/`. Not part of the extension build and not imported by any build script. Do not confuse `design/styles/*.css` (mockup input) with `extension/static/*.css` (shipped). Treat `design/` as read-only inspiration unless the user explicitly asks to update it.

## Tech Stack

- **TypeScript** (strict mode, ES2022 target)
- **Preact** with JSX (`jsxImportSource: preact`)
- **esbuild** for bundling
- **Chrome Extension Manifest V3** APIs
- **Prettier** configured (`.prettierrc`) — auto-formats TypeScript/TSX
- **Firefox Extension Manifest V3** (event page, Firefox 140+)
- **Edge Extension Manifest V3** (service worker, Edge 120+)
- **Safari Extension Manifest V3** (event page, Safari 17+, macOS only)
