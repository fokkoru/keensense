---
version: 1
slug: "extension-src-dashboard-dashboard-tsx"
primary_target: "extension/src/dashboard/Dashboard.tsx"
related_targets: ["extension/src/popup/App.tsx","extension/src/dashboard/components/SettingsPanel.tsx","extension/src/content/content-styles.ts"]
---

Scope: popup, dashboard, settings, in-page panel and picker. Mode: Operate. Path: code-led.
Audience and job: a shopper deciding "buy now or wait" in seconds (popup), and reviewing everything tracked (dashboard).
Constraints: 360 px popup; light and dark; MV3, no remote assets; WCAG 2.2 AA; recorded facts only; mint logo stays.
The owner chose this direction (K2, "the shop leaflet") out of several and asked for its details to be finished.

THESIS: A shop leaflet prints the price larger than anything else, in ink on bright paper. KeenSense does the same, and its colours mean something: mint is "cheaper than when you added it", pink is "look at this".
OWN-WORLD: A printed sale leaflet. Yellow and navy ink, raised cents, pointed price tags, halftone pictures, printer's dots in the large fields, graphite paper in the dark theme, tickets with a bar code, till receipts. Sofia Sans with its condensed cut for prices. Red only for deletion.
STORY: Read the price, see what it is compared with and how old it is, decide; then set a target or fix what is broken.
FIRST VIEWPORT: Popup: a field of yellow, mint or pink with the product and a 92px price, then the step chart, the target and the lists. Dashboard: yellow header with navigation and search; lists at left; filters over a dense product list; product at right.
FORM: Standard web controls. Rows with rules, not cards. Signature move: the colour of the popup is the news, and the price becomes a pointed mint tag only when it is below the first one.
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
