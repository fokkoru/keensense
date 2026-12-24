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

<!-- impeccable:design-map -->
Name: KeenSense
Colors: brand: brand #ffdf1b; ink: ink #0b1437; deal: deal #3df0cf; alert: alert #ff5fa8; ground: ground #fffae0; sunken: sunken #fff0a3; text: text #0b1437; muted: muted #474d66 (+8 more in the sidecar)
Fonts: Sofia Sans Condensed (price-hero, price-large, price); Sofia Sans (page-title, popup-title, section-title, body, hint)
Type sizes: price-hero 92px, price-large 52px, price 26px, page-title 34px, popup-title 30px, section-title 20px, body 15px, hint 14px
Radius: control 4px
North Star: "The Shop Leaflet"
Rules:
- The Mint Rule. Mint on a price means "cheaper than when you added it, and checks still confirm it".
- The Pink Rule. Pink means "look at this".
- The Bright Field Rule. What stands on yellow, mint or pink gets the class `on-bright`.
- The Plain Rise Rule. A higher price and an empty shelf are facts, not errors.
Don't:
- Don't use mint for anything but a lower price, or pink for anything but what the user should look at.
- Don't put coloured or white text on yellow, mint or pink. It is always ink.
- Don't add amounts in different currencies, or say anything about future prices.
- Don't use emoji or characters such as ✓ and ↓ as icons; `extension/src/ui/icons.tsx` has the set.
Do:
- Do show the date and the first price next to a price.
- Do put the way out beside a problem: "Allow access", "Check again", "Pick the price again".
- Do give an empty state the next step, and a whole empty page a picture.
Components (9): Price label, Chart, Buttons, Choices, Notice, Undo bar, Pictures, Attention tag, Header
Map: extension/static/theme.css
Map: extension/src/ui/icons.tsx
Full: .impeccable/design-full.md (read a section when you need its detail)
