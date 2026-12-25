# Security Policy

## Supported Versions

| Version | Supported |
| ------- | --------- |
| Latest  | Yes       |
| Older   | No        |

## Scope

KeenSense is a browser extension that:
- Reads page content on visited tabs (for price extraction)
- Stores its data locally via `chrome.storage.local`
- Makes HTTP requests to product URLs from the user's browser to check prices
- Optionally uses on-device Chrome AI (Gemini Nano) — data never leaves the device
- Optionally sends HTML from tracked product pages to the OpenAI API with the user's own key (off by default)

**Out of scope:**
- Vulnerabilities in Chromium, Firefox, or other browser engines
- Issues with extension store review processes
- Retailer website behavior or content

## Reporting a Vulnerability

**Please do NOT open a public GitHub issue for security vulnerabilities.**

Email: fokko@mail.com
Expected response time: within 7 days

Please include:
- Description of the vulnerability
- Steps to reproduce
- Potential impact
- Extension version and browser

I will acknowledge receipt, investigate, and coordinate a fix
before any public disclosure.
