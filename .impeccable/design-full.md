---
name: KeenSense
description: A price tracker that looks like a shop's sale leaflet.
colors:
  brand: "#ffdf1b"
  ink: "#0b1437"
  deal: "#3df0cf"
  alert: "#ff5fa8"
  ground: "#fffae0"
  surface: "#ffffff"
  sunken: "#fff0a3"
  hover: "#ffec8f"
  line: "#e6dfba"
  input-line: "#6b7288"
  text: "#0b1437"
  muted: "#474d66"
  danger: "#b3261e"
  primary: "#0b1437"
  primary-hover: "#2a3568"
  on-primary: "#ffdf1b"
typography:
  price-hero:
    fontFamily: "Sofia Sans Condensed, Sofia Sans, system-ui, sans-serif"
    fontSize: "92px"
    fontWeight: 900
    lineHeight: 0.9
  price-large:
    fontFamily: "Sofia Sans Condensed, Sofia Sans, system-ui, sans-serif"
    fontSize: "52px"
    fontWeight: 900
    lineHeight: 0.9
  price:
    fontFamily: "Sofia Sans Condensed, Sofia Sans, system-ui, sans-serif"
    fontSize: "26px"
    fontWeight: 900
    lineHeight: 1.15
  page-title:
    fontFamily: "Sofia Sans, system-ui, sans-serif"
    fontSize: "34px"
    fontWeight: 900
  popup-title:
    fontFamily: "Sofia Sans, system-ui, sans-serif"
    fontSize: "30px"
    fontWeight: 900
    lineHeight: 1.02
    letterSpacing: "-0.02em"
  section-title:
    fontFamily: "Sofia Sans, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 900
  body:
    fontFamily: "Sofia Sans, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.4
  hint:
    fontFamily: "Sofia Sans, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
rounded:
  control: "4px"
components:
  price-label:
    textColor: "{colors.text}"
    typography: "{typography.price}"
  price-label-lower:
    backgroundColor: "{colors.deal}"
    textColor: "{colors.ink}"
  button:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.control}"
    height: "40px"
  button-hover:
    backgroundColor: "{colors.primary-hover}"
  button-secondary:
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    height: "40px"
  tag-attention:
    backgroundColor: "{colors.alert}"
    textColor: "{colors.ink}"
  header:
    backgroundColor: "{colors.brand}"
    textColor: "{colors.ink}"
---

# Design System: KeenSense

The colours above are the light theme. `brand`, `ink`, `deal` and `alert` are the same in the dark theme. The others have other values there. All are in `extension/static/theme.css`.

## Overview

**Creative North Star: "The Shop Leaflet"**

A leaflet from a shop prints the price larger than anything else, in ink on bright paper, with a few strong colours that mean something. KeenSense does the same. The price is the largest thing on screen, and beside it stand the first price and its date.

The owner chose this direction (K2) out of several.

**Key Characteristics:**
- Bright fields of flat colour, and everything on them is ink.
- The colour of the popup is the news: yellow, mint or pink.
- Raised cents, as on a shelf label.
- Halftone pictures in one ink.
- Rows with rules between them, not cards.

## Colors

Navy ink on yellow and its pale shades, and two colours with one meaning each.

### Primary
- **Yellow** (`brand`): the header, the popup while there is no other news, empty pages, the panel and the price tag of the picker in a shop's page.
- **Ink** (`ink`): text on every bright field, pictures, main buttons in the light theme. In the dark theme main buttons are yellow with ink on them.

### Signals
- **Mint** (`deal`): the price is lower than at the start. It fills the price tag, the popup, and the part of the chart below the first price.
- **Pink** (`alert`): something the user should look at, always with an icon and words.
- **Red** (`danger`): deleting. Nothing else.

### Neutral
- **Ground, sunken, hover** (`ground`, `sunken`, `hover`): the page, a darker yellow well in it, and the row under the pointer. The bright fields end at the page, so it is a pale shade of them and not pure white: pale yellow in the dashboard, and in the popup a quarter of the colour of its field, mixed in `popup.css`.
- **Surface** (`surface`): white, for the product pane, menus and inputs, so that the dashboard is not yellow all over.
- In the dark theme these are graphite greys without a hue. Bright colours glow like neon on a nearly black page. A dark blue looks violet next to the yellow, and a dark shade of mint or yellow looks muddy.

### Named Rules
**The Mint Rule.** Mint on a price means "cheaper than when you added it, and checks still confirm it". A button, a tab or a badge is never mint. The logo is the one exception: it stands on its own ink tile.

**The Pink Rule.** Pink means "look at this". A paused, discontinued or sold-out product is not pink, because the user has nothing to fix.

**The Bright Field Rule.** What stands on yellow, mint or pink gets the class `on-bright`, which turns text, lines and buttons to ink in both themes.

**The Plain Rise Rule.** A higher price and an empty shelf are facts, not errors. They stand in plain text, with an arrow or in words.

## Typography

**Prices:** Sofia Sans Condensed, weight 900. **All else:** Sofia Sans. Both ship with the extension, with Latin letters only; other scripts use the system font. The panel in a shop's page uses the system font too, because Chrome ignores `@font-face` in a shadow tree.

Cents stand raised at about half the size (`extension/src/ui/Price.tsx`). A screen reader gets the price in one piece. The 92px price of the popup shrinks when it does not fit.

Prices, counts and dates in columns use tabular figures. Monospace is only for raw data of a check.

## Layout

- The popup is 360px wide and has one column. A browser shows 600px of it at most, so what is needed at once stands above that line, and lists are folded.
- The dashboard has lists (200px), products, and a pane for the open product (420px). Below 1181px the pane takes the place of the products. Below 861px the lists become a row.
- Settings are one column, 720px at most: the name and its explanation on the left, the control on the right.

## Elevation & Depth

Flat. Large fields of colour have printer's dots instead of gradients, drawn in two files of `extension/static/art/`:

- `screen-field.svg`: white dots that grow towards the right edge of a field. They are in the coloured part of the popup, behind the large price of the product pane, and on the yellow leaflet of an empty list. They are lighter than the field, so ink on them keeps its contrast.
- `screen-edge.svg`: dots that shrink downwards. The yellow header of the dashboard ends in them, and so does the yellow of an empty page.

Rows, notices, buttons and tags stay plain.

Only what floats has a shadow (`--shadow`): a menu, the undo bar of the dashboard, the panel in a shop's page.

## Shapes

Corners are square, or 4px on controls. Three shapes come from paper: the lower price is a tag with a point on its left, a product without a picture is a ticket with a cut corner and a bar code, and the checks of a day are a receipt with a torn edge.

## Components

### Price label
Plain, or a pointed mint tag while the price is lower. A price that checks no longer confirm loses the mint. The large price adds the difference, the first price with its date, and when the price was read. Without a price it says the stock.

### Chart
A line in steps, because a price holds until a check finds another one. The lowest and the highest price are written under it, with dates. The target is a dashed line with its price. A square marks the price now. Pointing at the chart shows the price of that day. There is no chart while the price has never changed.

### Buttons
Main (`.button`), outlined (`.is-secondary`), red outline for deleting (`.is-danger`), 32px high in dense places (`.is-small`). An icon alone is `.icon-button`, always with a name for screen readers.

### Choices
Outlined, filled when pressed (`.choice`, `.segments`). Filters are links with their count, and the open one is underlined.

### Notice
What is wrong with a product, why, and the button that fixes it. Pink only when the user has to act.

### Undo bar
A slip with a dashed line before "Undo": ink in the light theme, grey in the dark one. Deleting a product or a list happens at once and can be undone, also after the popup was closed, until the browser quits. What cannot be undone asks once more, in place.

### Pictures
`extension/static/art/` has halftone pictures in ink on a clear ground, twice as large as shown. They stand on yellow, in the dark theme too. An image model drew the originals; the prompt is in the metadata of each file. A picture is only for a page or a popup with nothing else to show.

## Do's and Don'ts

### Do:
- **Do** show the date and the first price next to a price.
- **Do** put the way out beside a problem: "Allow access", "Check again", "Pick the price again".
- **Do** give an empty state the next step, and a whole empty page a picture.

### Don't:
- **Don't** use mint for anything but a lower price, or pink for anything but what the user should look at.
- **Don't** put coloured or white text on yellow, mint or pink. It is always ink.
- **Don't** add amounts in different currencies, or say anything about future prices.
- **Don't** use emoji or characters such as ✓ and ↓ as icons; `extension/src/ui/icons.tsx` has the set.
