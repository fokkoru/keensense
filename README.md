# KeenSense — Price Tracker Extension

A Chrome/Firefox/Edge/Safari extension (Manifest V3) that tracks product prices across any website. Local-first — all data stays in `chrome.storage.local`, with no KeenSense server.

## Install

Install KeenSense for Chrome from the [Chrome Web Store](https://chromewebstore.google.com/detail/kaabpaogpiofhinbnineeejmdmcggcip). To run the extension locally, build it first (see [Develop](#develop)), then load the unpacked build:

- **Chrome** — open `chrome://extensions`, enable Developer mode, "Load unpacked" → `extension/dist/chrome/`
- **Edge** — open `edge://extensions`, enable Developer mode, "Load unpacked" → `extension/dist/edge/`
- **Firefox** — open `about:debugging` → This Firefox → "Load Temporary Add-on" → any file in `extension/dist/firefox/`
- **Safari** — wrap `extension/dist/safari/` in an Xcode project (`make safari-xcode`), then build and run (macOS + Xcode 16+)

## Develop

Run from the repo root via the `Makefile` (the underlying `npm` scripts live in `extension/`):

```bash
make install     # install dependencies
make build       # production build → extension/dist/{chrome,firefox,edge,safari}/
make watch       # dev build with watch (Chrome)
make test        # run the test suite
make lint        # lint
make format      # format with Prettier
```

See [`CLAUDE.md`](CLAUDE.md) for the full build matrix and architecture notes.

## Architecture

```mermaid
graph TB
  subgraph "Browser UI"
    Popup[Popup UI]
    Dashboard[Dashboard UI]
    Content[Content Script]
  end
  subgraph "Background"
    Core[background-core.ts<br/>Coordinator]
    SW[service-worker.ts<br/>Chrome Adapter]
    FF[background-document.ts<br/>Firefox + Safari Adapter]
  end
  subgraph "Extraction"
    Offscreen[offscreen.ts<br/>Chrome DOMParser]
    Pipeline[extraction-pipeline.ts<br/>Shared Pipeline]
  end
  subgraph StorageLayer["Storage"]
    Storage[(chrome.storage.local)]
  end

  Popup --> Core
  Dashboard --> Core
  Dashboard --> Storage
  Content --> Core
  Core --> SW
  Core --> FF
  SW --> Offscreen
  Offscreen --> Pipeline
  FF --> Pipeline
  Core --> Storage
```

## Component Map

| Component             | File(s)                                 | Responsibility                                                                           |
| --------------------- | --------------------------------------- | ---------------------------------------------------------------------------------------- |
| Background Core       | `src/background/background-core.ts`     | Message routing, product CRUD, alarm scheduling, price drop notifications                |
| Chrome Service Worker | `src/background/service-worker.ts`      | Chrome adapter — offscreen document lifecycle, delegates scraping via messages           |
| Document Background   | `src/background/background-document.ts` | Firefox + Safari adapter (event-page background) — delegates to shared pipeline directly |
| Extraction Pipeline   | `src/shared/extraction-pipeline.ts`     | Shared extraction logic: fetch → parse → run all extraction methods                      |
| Content Script        | `src/content/content.ts`                | Injected into the active tab to pick the price, or to offer tracking of the stock        |
| Offscreen Document    | `src/offscreen/offscreen.ts`            | Chrome-only; provides DOMParser for background price re-checks                           |
| Popup                 | `src/popup/`                            | Preact UI — track the product of the open page, or see its price, history and target     |
| Dashboard             | `src/dashboard/`                        | Full-page Preact UI — Products (with lists), Stores, Checks and Settings                |

## Data Flow

```mermaid
sequenceDiagram
  participant U as User
  participant C as Content Script
  participant B as Background Core
  participant P as Platform Adapter
  participant S as Storage

  U->>C: Click price element
  C->>B: ELEMENT_SELECTED
  B->>S: Save TrackedProduct
  Note over B: Alarm fires (every 3 hours by default)
  B->>P: scrapePrice(url)
  P->>P: Run extraction pipeline
  P-->>B: ScrapePriceResponse
  B->>S: Update price + CheckLogEntry
  B->>U: Notification (if price drop)
```

## Extraction Pipeline

All extraction methods run in order. The first successful method wins. A price that the user picked on the page, and that differs from the one in the page's data, is read from its element first:

```mermaid
flowchart LR
  Fetch[Fetch HTML] --> Parse[DOMParser]
  Parse --> JLD[JSON-LD]
  JLD --> OG[Open Graph]
  OG --> MD[Microdata]
  MD --> DSL[DSL Recipe]
  DSL --> CSS[CSS Selector]
  CSS --> AI[Chrome AI]
  AI --> LLM[Cloud LLM]

  JLD -->|found| Done[Return Price]
  OG -->|found| Done
  MD -->|found| Done
  DSL -->|found| Done
  CSS -->|found| Done
  AI -->|found| Done
  LLM -->|found| Done
```

| Method       | Source              | Notes                                                           |
| ------------ | ------------------- | --------------------------------------------------------------- |
| JSON-LD      | `extraction.ts`     | Parses `<script type="application/ld+json">` for Product schema |
| Open Graph   | `extraction.ts`     | Reads `product:price:amount` / `og:price:amount` meta tags      |
| Microdata    | `extraction.ts`     | Reads `[itemprop="price"]` elements                             |
| DSL Recipe   | `llm-extraction.ts` | Executes a stored extraction recipe (generated by LLM)          |
| CSS Selector | pipeline            | Selector of the price element that the user picked              |
| Chrome AI    | `chrome-ai.ts`      | Chrome Built-in AI (LanguageModel API), free and local          |
| Cloud LLM    | `llm-extraction.ts` | OpenAI API — generates a DSL recipe, then executes it           |

## Observability

Every price check produces a `CheckLogEntry` with:

- `attempts[]` — each extraction method tried, with `durationMs` and success/failure
- `durationMs` — total check duration
- `triggeredBy` — `'alarm'` | `'manual_one'` | `'manual_all'`
- `acquisitionLayer` — how the HTML was obtained (`existing_tab` | `network` | `background_tab`)

LLM attempts additionally include `llmModel` and `llmTokens` (input/output token counts).

The dashboard's **Checks** tab shows, for each check, the result, how the page was loaded, how long it took, who started it and what each attempt found.

## Cross-Browser Support

Chrome, Firefox, Edge, and Safari are built from shared source code. The only platform divergence is in the background script:

- **Chrome / Edge**: service worker (`service-worker.ts`) + offscreen document for DOMParser access
- **Firefox / Safari**: event-page background (`background-document.ts`) with direct DOMParser access

Both adapters implement `PlatformAdapter` (`platform.ts`) and delegate extraction to `runExtractionPipeline()` in `extraction-pipeline.ts`.

Minimum versions: Firefox 140, Edge 120, Safari 17 (macOS only).

## Build System

esbuild bundles TypeScript/TSX with two output formats:

- **ESM** — service worker (Chrome/Edge), offscreen document (Chrome/Edge), popup, dashboard
- **IIFE** — content script, Firefox/Safari background event page

The `npm` scripts below run from `extension/` (or use the `make` targets from the repo root, see [Develop](#develop)):

```bash
npm run build              # Production build → dist/{chrome,firefox,edge,safari}/
npm run watch              # Dev build with watching (Chrome)
npm run watch:firefox      # Dev build with watching (Firefox)
```

Static assets (`static/`) are copied into `dist/{chrome,firefox,edge,safari}/` before bundling. Manifests are merged from `manifest.base.json` + platform overlay.

## Tech Stack

- **TypeScript** (strict mode, ES2022 target)
- **Preact** with JSX
- **esbuild** for bundling
- **Chrome Extension Manifest V3** APIs
- **Firefox Extension Manifest V3** (event page, Firefox 140+)
- **Edge Extension Manifest V3** (service worker, Edge 120+)
- **Safari Extension Manifest V3** (event page, Safari 17+, macOS only)

## Docs

- [`LICENSE`](LICENSE) — GPL-3.0-only
- [`PRIVACY.md`](PRIVACY.md) — privacy policy (your data stays in your browser; page HTML goes to OpenAI only if you turn that on)
- [`TERMS.md`](TERMS.md) — terms of use
- [`SECURITY.md`](SECURITY.md) — responsible disclosure
- [`CONTRIBUTING.md`](CONTRIBUTING.md) — how to contribute
- [`CLAUDE.md`](CLAUDE.md) — full architecture and build reference

## License

[GPL-3.0-only](LICENSE). Copyright © 2026.
