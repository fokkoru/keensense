# keensense.app

> A keen sense for price.

This repository is the **design source** for the keensense.app Chrome
extension: the marketing landing page, in-product mocks (popup + dashboard),
the unified design system, brand and naming work, and the Chrome Web Store
screenshot composition.

It does **not** contain the extension code itself. Everything here is
static HTML, CSS, and React-via-Babel components — open any `.html` file in
a browser and it works.

## Pages

Three kinds of page. Statuses are explicit.

### Reference — the live spec

| File | What it is |
| --- | --- |
| `design-system.html` | **Live reference.** Brand, color, type, spacing, components, motion, voice. How to read the system today. |
| `styles/theme.css` | **The source of truth for values.** Tokens (color, type, radius, shadow). Everything else reads from here. |

### Surfaces — applied mocks

| File | What it is |
| --- | --- |
| `index.html` | Marketing landing page |
| `popup.html` | Extension popup mock |
| `dashboard.html` | Full-page dashboard mock |
| `chrome-store.html` | Chrome Web Store screenshot composition (5 × 1280×800) |
| `logo.html` | Logomark spec — colorways, scale, animation, lockups |
| `promo-tile.html` | Chrome Web Store 440×280 promo tile composition |

### Decision records — frozen rationale

Dated, immutable explanations of *why* the system landed where it did. Read these to
understand context; do not edit them.

| File | Decision |
| --- | --- |
| `naming-brief.html` | **Decided 2026.** Why the product is keensense.app (not sense.app). |
| `palette.html` | **Decided 2026.** Why Toxic Mint — two semantic roles, four utility tags. |
| `typography.html` | **Decided 2026.** Geist Mono + sentence-case kickers. |

## Folders

- `assets/` — logo PNGs (`icon48.png`, `icon128.png`)
- `components/` — shared React components (loaded via Babel standalone)
- `styles/` — CSS, split per surface; `theme.css` is the design-token layer
- `chrome-store-exports/` — final PNGs for Chrome Web Store upload:
    - `keensense-screenshot-01..05.png` — five 1280×800 marketing tiles
    - `keensense-promo-tile-a/b/c-440x280.png` — three small-tile options (A is the primary)

## Running

Open any `.html` file directly in a browser, or serve the folder:

```bash
python3 -m http.server 8000
```

Then visit <http://localhost:8000/>.

## Source of truth

**Values** live in `styles/theme.css` (tokens — color, type, radius, shadow). Every
surface reads from those tokens; change a hex there and the popup, dashboard, landing
and store screenshots all update.

**Rules** live in `design-system.html` (the live reference). It explains how to
compose with the tokens — what mono is for, how kickers are set, what each color
means semantically.

**Rationale** lives in the decision records (`naming-brief.html`,
`palette.html`, `typography.html`). Read these to understand *why* the system landed
here; they are frozen and dated.

If something does not fit the system, the reference grows — deliberately, and only
in `design-system.html` + `styles/theme.css`. The decision records do not get
rewritten; new ones get added.