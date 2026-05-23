import type { LlmSettings } from './types';
import { getLlmSpend, recordLlmSpend as recordLlmSpendCents } from './storage';

const MODEL_PRICING_PER_1K: Record<string, { input: number; output: number }> = {
  'gpt-4.1-nano': { input: 0.01, output: 0.04 },
  'gpt-4o-mini': { input: 0.015, output: 0.06 },
  'gpt-4.1-mini': { input: 0.04, output: 0.16 },
};

export class LlmBudgetExceededError extends Error {
  constructor(public budgetCents: number) {
    super(`Monthly LLM budget of ${budgetCents}¢ exceeded`);
  }
}

export async function getMonthlySpend(now: Date = new Date()): Promise<number> {
  return getLlmSpend(now);
}

export async function recordLlmSpend(
  model: string,
  inputTokens: number,
  outputTokens: number,
  now: Date = new Date()
): Promise<void> {
  const cents = estimateCostCents(model, inputTokens, outputTokens);
  if (cents <= 0) return;
  await recordLlmSpendCents(cents, now);
}

export function estimateCostCents(
  model: string,
  inputTokens: number,
  outputTokens: number
): number {
  const pricing = MODEL_PRICING_PER_1K[model];
  if (!pricing) return 0;
  return (inputTokens / 1000) * pricing.input + (outputTokens / 1000) * pricing.output;
}

export async function assertWithinBudget(
  settings: LlmSettings,
  now: Date = new Date()
): Promise<void> {
  const budget = settings.monthlyBudgetCents;
  if (!budget || budget <= 0) return;
  const spent = await getMonthlySpend(now);
  if (spent >= budget) {
    throw new LlmBudgetExceededError(budget);
  }
}
