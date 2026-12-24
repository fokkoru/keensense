# Product

<!-- impeccable:product-schema 1 -->

Facts marked _(inferred)_ come from the code and docs. The owner has not confirmed them.

## Platform

web

## Users

People who shop online and wait for a better price before they buy _(inferred)_. They use the extension in two situations:

- On a product page, deciding whether to buy now or wait. They open the popup for a few seconds.
- Away from any shop, looking over everything they track. They open the dashboard in a tab.

## Product Purpose

KeenSense saves the price of a product on any website, checks it again on a schedule, and notifies the user when the price drops or the product is back in stock.

It succeeds when a user can trust the number on screen: what the price is, when it was read, what it was before, and whether checks still work _(inferred)_.

## Positioning

It tracks a product on any website, not only on supported shops, and it tracks the exact variant (size, colour) the user chose. There is no KeenSense server: tracked data stays in the browser.

## Operating Context

- A browser popup 360 px wide, and a full-page dashboard in a tab.
- A panel and an element picker drawn over the shop's own page.
- System notifications and a badge on the toolbar icon.
- Some shops block background checks or need the user to grant site access. A check can fail for reasons the user can fix, and for reasons they cannot.

## Capabilities and Constraints

- Tracks a price, or stock alone when a page shows no price.
- Keeps price history, for 90 days by default on new installs.
- Groups variants of one product. Users sort products into their own lists.
- Pauses tracking by the user's choice, when the page is gone, or when the product is discontinued.
- Can hold a target price for a product.
- Optional AI extraction. With the user's own OpenAI key, it sends page HTML to OpenAI. Copy must never say that nothing leaves the device without this exception.
- Runs in Chrome, Firefox 140+, Edge and Safari 17+. Safari has no system notifications for extensions, only the badge.
- Prices come in many currencies. Amounts in different currencies cannot be added or averaged.
- UI copy is in English.

## Brand Commitments

- The name is KeenSense. The logo is the mint "S" mark in `extension/static/icons/`.
- Voice: plain and factual _(inferred)_.

## Evidence on Hand

- No store listing, testimonials, user counts or savings figures exist. Do not invent them.
- Any prediction of a future price has no evidence behind it. Show recorded facts only.

## Product Principles

1. Show the evidence with the number: the price, its age and the price it is compared with.
2. Say what went wrong and what the user can do. If they can do nothing, say that.
3. Never state more than the extension has recorded.
4. Losing tracked history is the worst mistake a user can make here, so make deletion reversible.

## Accessibility & Inclusion

No standard is on record. This work aims at WCAG 2.2 AA _(inferred)_.
