import type { PriceEntry, PriceIntelligence, PriceFlag, ProductEnrichment } from './types';
import {
  TREND_UP_PCT,
  TREND_DOWN_PCT,
  PRICE_EPSILON,
  DYNAMIC_PRICING_VOLATILITY_PCT,
  PRE_SALE_INFLATION_PCT,
  NEAR_HISTORIC_LOW_PCT,
  ABOVE_AVERAGE_PCT,
  MIN_OBSERVATIONS_FOR_HISTORIC_LOW,
  TREND_WINDOW_MAX,
  THIRTY_DAYS_MS,
  SEVEN_DAYS_MS,
  ONE_DAY_MS,
} from '../domain/constants';
import { hasMeaningfulHistory } from '../domain/predicates';

export function computePriceIntelligence(
  priceHistory: PriceEntry[],
  currentPrice: number,
  enrichment?: ProductEnrichment | null
): PriceIntelligence {
  if (priceHistory.length === 0) {
    return emptyIntelligence(currentPrice);
  }

  const prices = priceHistory.map((e) => e.price);
  const timestamps = priceHistory.map((e) => e.timestamp);

  const sum = prices.reduce((a, b) => a + b, 0);
  const averagePrice = sum / prices.length;

  let lowestIdx = 0;
  let highestIdx = 0;
  for (let i = 1; i < prices.length; i++) {
    if (prices[i] < prices[lowestIdx]) lowestIdx = i;
    if (prices[i] > prices[highestIdx]) highestIdx = i;
  }

  const currentVsAvgPct = ((currentPrice - averagePrice) / averagePrice) * 100;

  const thirtyDaysAgo = Date.now() - THIRTY_DAYS_MS;
  const recent = priceHistory.filter((e) => e.timestamp >= thirtyDaysAgo);
  let priceChanges30d = 0;
  for (let i = 1; i < recent.length; i++) {
    if (recent[i].price !== recent[i - 1].price) priceChanges30d++;
  }

  const recentPrices = recent.map((e) => e.price);
  const volatilityPct = recentPrices.length >= 2 ? computeVolatility(recentPrices) : 0;

  let daysSinceLastChange = 0;
  for (let i = prices.length - 2; i >= 0; i--) {
    if (prices[i] !== currentPrice) {
      daysSinceLastChange = Math.floor((Date.now() - timestamps[i + 1]) / ONE_DAY_MS);
      break;
    }
  }

  let daysAtCurrentPrice = 0;
  for (let i = prices.length - 1; i >= 0; i--) {
    if (prices[i] !== currentPrice) {
      const firstAtCurrent = i + 1 < timestamps.length ? timestamps[i + 1] : timestamps[i];
      daysAtCurrentPrice = Math.floor((Date.now() - firstAtCurrent) / ONE_DAY_MS);
      break;
    }
  }
  if (daysAtCurrentPrice === 0 && prices.length > 0) {
    daysAtCurrentPrice = Math.floor((Date.now() - timestamps[0]) / ONE_DAY_MS);
  }

  const trendDirection = computeTrend(prices);

  const flags = computeFlags(
    priceHistory,
    currentPrice,
    averagePrice,
    prices[lowestIdx],
    volatilityPct,
    enrichment
  );

  return {
    averagePrice,
    lowestPrice: prices[lowestIdx],
    lowestPriceDate: timestamps[lowestIdx],
    highestPrice: prices[highestIdx],
    highestPriceDate: timestamps[highestIdx],
    currentVsAvgPct,
    priceChanges30d,
    volatilityPct,
    daysSinceLastChange,
    trendDirection,
    daysAtCurrentPrice,
    flags,
  };
}

function computeVolatility(prices: number[]): number {
  const mean = prices.reduce((a, b) => a + b, 0) / prices.length;
  if (mean === 0) return 0;
  const variance = prices.reduce((sum, p) => sum + (p - mean) ** 2, 0) / prices.length;
  return (Math.sqrt(variance) / mean) * 100;
}

function computeTrend(prices: number[]): 'up' | 'down' | 'stable' {
  if (prices.length < 3) return 'stable';
  const n = Math.min(TREND_WINDOW_MAX, Math.floor(prices.length / 2));
  const recentAvg = prices.slice(-n).reduce((a, b) => a + b, 0) / n;
  const prevAvg = prices.slice(-(n * 2), -n).reduce((a, b) => a + b, 0) / n;
  const changePct = ((recentAvg - prevAvg) / prevAvg) * 100;
  if (changePct > TREND_UP_PCT) return 'up';
  if (changePct < TREND_DOWN_PCT) return 'down';
  return 'stable';
}

function computeFlags(
  history: PriceEntry[],
  currentPrice: number,
  avgPrice: number,
  lowestPrice: number,
  volatilityPct: number,
  enrichment?: ProductEnrichment | null
): PriceFlag[] {
  const flags: PriceFlag[] = [];

  if (enrichment?.listPrice && enrichment.listPrice > currentPrice) {
    const wasEverAtListPrice = history.some(
      (e) => Math.abs(e.price - enrichment.listPrice!) < PRICE_EPSILON
    );
    if (!wasEverAtListPrice) {
      flags.push({
        type: 'fake_was_price',
        message: '"Was price" never observed in tracking history',
        severity: 'warning',
      });
    }
  }

  if (enrichment?.listPrice && enrichment.listPrice > currentPrice) {
    const thirtyDaysAgo = Date.now() - THIRTY_DAYS_MS;
    const recentAtDiscount = history.filter(
      (e) => e.timestamp >= thirtyDaysAgo && e.price < enrichment.listPrice!
    );
    const recentTotal = history.filter((e) => e.timestamp >= thirtyDaysAgo);
    if (recentTotal.length > 0 && recentAtDiscount.length === recentTotal.length) {
      flags.push({
        type: 'perpetual_discount',
        message: 'On "sale" for 30+ consecutive days — this may be the real price',
        severity: 'warning',
      });
    }
  }

  if (volatilityPct > DYNAMIC_PRICING_VOLATILITY_PCT) {
    flags.push({
      type: 'dynamic_pricing',
      message: `High price volatility (${volatilityPct.toFixed(0)}%) — possible dynamic pricing`,
      severity: 'warning',
    });
  }

  let hasPreSaleInflation = false;
  const sevenDaysAgo = Date.now() - SEVEN_DAYS_MS;
  const recentHistory = history.filter((e) => e.timestamp >= sevenDaysAgo);
  if (recentHistory.length >= 2) {
    const weekStart = recentHistory[0].price;
    const peakInWeek = Math.max(...recentHistory.map((e) => e.price));
    if (peakInWeek > weekStart * (1 + PRE_SALE_INFLATION_PCT / 100) && currentPrice < peakInWeek) {
      flags.push({
        type: 'pre_sale_inflation',
        message: 'Price was raised before discount — net savings may be smaller',
        severity: 'alert',
      });
      hasPreSaleInflation = true;
    }
  }

  // Price assessment flags — skip if pre_sale_inflation fired (contradictory)
  if (!hasPreSaleInflation && hasMeaningfulHistory(history)) {
    const hasEnoughHistory =
      history.length >= MIN_OBSERVATIONS_FOR_HISTORIC_LOW || lowestPrice !== currentPrice;
    if (hasEnoughHistory && currentPrice <= lowestPrice * (1 + NEAR_HISTORIC_LOW_PCT / 100)) {
      flags.push({
        type: 'near_historic_low',
        message: 'Near historic low price',
        severity: 'info',
      });
    } else if (currentPrice <= avgPrice) {
      flags.push({
        type: 'below_average',
        message: `${Math.abs(((currentPrice - avgPrice) / avgPrice) * 100).toFixed(0)}% below average`,
        severity: 'info',
      });
    } else if (currentPrice > avgPrice * (1 + ABOVE_AVERAGE_PCT / 100)) {
      flags.push({
        type: 'above_average',
        message: 'Above average — consider waiting',
        severity: 'warning',
      });
    }
  }

  return flags;
}

function emptyIntelligence(currentPrice: number): PriceIntelligence {
  return {
    averagePrice: currentPrice,
    lowestPrice: currentPrice,
    lowestPriceDate: Date.now(),
    highestPrice: currentPrice,
    highestPriceDate: Date.now(),
    currentVsAvgPct: 0,
    priceChanges30d: 0,
    volatilityPct: 0,
    daysSinceLastChange: 0,
    trendDirection: 'stable',
    daysAtCurrentPrice: 0,
    flags: [],
  };
}
