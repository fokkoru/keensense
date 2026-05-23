#!/usr/bin/env bash
set -euo pipefail
ROOT="$(dirname "$(dirname "$(realpath "$0")")")"
SRC="$ROOT/src"

# 1. No platform-name string comparisons outside platforms/ — the registry owns identity.
if grep -rEn "platform === '" "$SRC" | grep -v "/platforms/"; then
  echo "ERROR: hard-coded platform string comparison outside platforms/" >&2
  exit 1
fi

# 2. SiteTechnicalProfile.platform stays an opaque string.
if grep -nE "^\s+platform:\s*'(shopify|woocommerce|magento|bigcommerce|squarespace|prestashop|bazaar)'" "$SRC/shared/types.ts"; then
  echo "ERROR: SiteTechnicalProfile.platform must be string|null, not an inline union" >&2
  exit 1
fi

# 3. The PlatformId union/type cannot reappear; only PlatformModule from the registry is allowed.
if grep -rnE "\\bPlatformId\\b" "$SRC"; then
  echo "ERROR: PlatformId union resurrected; use PlatformModule from registry" >&2
  exit 1
fi

echo "platform invariants OK"
