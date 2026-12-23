// Error handling
export const MAX_CONSECUTIVE_ERRORS = 5;
export const MAX_CONSECUTIVE_DOWNGRADES = 3;
export const LLM_REGEN_MIN_ERRORS = 2;
export const LLM_REGEN_MIN_ERRORS_NO_FALLBACK = 1;
export const LLM_REGEN_COOLDOWN_MS = 24 * 60 * 60 * 1000;

// History caps
export const MAX_PRICE_HISTORY = 365;
export const MAX_STOCK_HISTORY = 100;
export const MAX_LOGS_PER_PRODUCT = 50;

// TTLs
export const FETCH_BLOCKED_TTL_MS = 24 * 60 * 60 * 1000;
export const REQUIRES_JS_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// Price intelligence
export const TREND_UP_PCT = 2;
export const TREND_DOWN_PCT = -2;
export const PRICE_EPSILON = 0.01;
export const DYNAMIC_PRICING_VOLATILITY_PCT = 15;
export const PRE_SALE_INFLATION_PCT = 10;
export const NEAR_HISTORIC_LOW_PCT = 5;
export const ABOVE_AVERAGE_PCT = 10;
export const MIN_OBSERVATIONS_FOR_HISTORIC_LOW = 7;
export const MIN_OBSERVATIONS_FOR_AVG_FLAGS = 3;
export const TREND_WINDOW_MAX = 5;

// Drops beyond this are treated as parse/data errors, not real discounts.
// Separator-shift / 1000x parse errors yield ≥99% drops (e.g. 1427.59 → 1.43, 623.99 → 1.44).
// The cap sits just under that band so the error class is caught while genuine deep discounts
// (liquidation, clearance, digital goods, open-box) up to ~98% still notify.
export const MAX_PLAUSIBLE_DROP_PCT = 98;

// Recipe promotion/demotion
export const RECIPE_DEMOTION_FAILURES = 2;
export const RECIPE_PROMOTION_MIN_PRODUCTS = 5;
export const RECIPE_PROMOTION_MIN_RUNS = 2;
export const RECIPE_PROMOTION_MIN_SIMILAR = 5;

// Check-run budget (MV3 background lifecycle: a single event must finish < 5 min)
export const CHECK_RUN_BUDGET_MS = 240_000; // 4 min hard deadline for a whole run
export const CHECK_RUN_POST_LOOP_RESERVE_MS = 30_000; // reserve for close + batch accumulation + log writes

// UI safety net: hide a "Checking…" indicator whose activeChecks entry is older
// than this. Sits above the worst-case bounded single-check duration (after the
// 20s/25s/30s per-operation timeouts and existing_tab → network →
// background_tab layering, ~110–120s) yet below recoverOrphans's 5-min/300s
// background sweep, so the UI clears first without prematurely hiding a
// slow-but-legitimate check. Read-time filter only — does not write storage.
export const STALE_CHECKING_UI_MS = 180_000; // 3 min

// Time windows
export const ONE_DAY_MS = 24 * 60 * 60 * 1000;
export const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
export const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
export const MIN_HISTORY_SPAN_MS = 24 * 60 * 60 * 1000;
