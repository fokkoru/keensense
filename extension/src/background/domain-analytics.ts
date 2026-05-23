import { getStoreProfile, saveStoreProfile, getProducts, getRecipes } from '../shared/storage';
import { isStructurallySimilar, generalizeRecipe } from '../shared/recipe-promotion';
import { parsePrice, extractDomain } from '../shared/price';
import type { TrackedProduct, ExtractionMethod, ExtractionRecipe } from '../shared/types';
import type { ScrapePriceResponse } from '../shared/messages';
import {
  RECIPE_DEMOTION_FAILURES,
  RECIPE_PROMOTION_MIN_PRODUCTS,
  RECIPE_PROMOTION_MIN_RUNS,
  RECIPE_PROMOTION_MIN_SIMILAR,
} from '../domain/constants';
import { createLogger } from '../shared/logger';

const log = createLogger('domain-analytics');

export interface DomainCheckResult {
  method: ExtractionMethod | null;
  succeeded: boolean;
  recipeUsed: boolean;
  recipeFailed: boolean;
  domainRecipeUsed: boolean;
  domainRecipeFailed: boolean;
  productId: string;
}

export function buildDomainCheckResult(
  product: TrackedProduct,
  response: ScrapePriceResponse,
  hadDomainRecipe: boolean
): DomainCheckResult {
  const method = response.extractionMethod;
  const succeeded = response.price !== null && parsePrice(response.price) !== null;
  const recipeUsed = method === 'recipe';
  const recipeFailed =
    !recipeUsed && response.attempts.some((a) => a.method === 'recipe' && !a.success);
  return {
    method,
    succeeded,
    recipeUsed,
    recipeFailed,
    domainRecipeUsed: hadDomainRecipe && recipeUsed,
    domainRecipeFailed: hadDomainRecipe && recipeFailed,
    productId: product.id,
  };
}

const METHOD_WINDOW_SIZE = 20;

async function updateMethodSuccessRates(
  domain: string,
  results: DomainCheckResult[]
): Promise<void> {
  const profile = await getStoreProfile(domain);
  if (!profile?.intelligence) return;

  const rates = { ...profile.intelligence.methodSuccessRates };
  for (const result of results) {
    if (!result.method) continue;
    if (!rates[result.method]) rates[result.method] = { results: [], success: 0, total: 0 };
    const entry = rates[result.method]!;

    entry.results.push(result.succeeded);
    if (entry.results.length > METHOD_WINDOW_SIZE) {
      entry.results = entry.results.slice(-METHOD_WINDOW_SIZE);
    }

    entry.total = entry.results.length;
    entry.success = entry.results.filter(Boolean).length;
  }
  profile.intelligence.methodSuccessRates = rates;
  await saveStoreProfile(domain, profile);
}

async function evaluateDomainRecipePromotion(
  domain: string,
  results: DomainCheckResult[]
): Promise<void> {
  // Demotion check first: 2 consecutive failures for ANY product → demote
  for (const result of results) {
    if (result.domainRecipeFailed) {
      const profile = await getStoreProfile(domain);
      if (!profile) return;
      profile.domainRecipeFailureCount = (profile.domainRecipeFailureCount ?? 0) + 1;
      if (profile.domainRecipeFailureCount >= RECIPE_DEMOTION_FAILURES) {
        delete profile.domainRecipe;
        delete profile.domainRecipeConfidence;
        profile.domainRecipeFailureCount = 0;
        log.info('demoted domain recipe', { domain });
      }
      await saveStoreProfile(domain, profile);
      return;
    }
  }

  // Reset failure count on success
  const profile = await getStoreProfile(domain);
  if (!profile) return;
  if (profile.domainRecipe && profile.domainRecipeFailureCount) {
    const anyDomainRecipeSuccess = results.some((r) => r.domainRecipeUsed && r.succeeded);
    if (anyDomainRecipeSuccess) {
      profile.domainRecipeFailureCount = 0;
      await saveStoreProfile(domain, profile);
    }
  }

  // Skip promotion if domain recipe already exists
  if (profile.domainRecipe) return;

  // Promotion check: 5+ products with structurally similar recipes, each with 2+ successful runs
  const allProducts = await getProducts();
  const domainProducts = allProducts.filter((p) => extractDomain(p.url) === domain);
  if (domainProducts.length < RECIPE_PROMOTION_MIN_PRODUCTS) return;

  const allRecipes = await getRecipes();
  const eligibleRecipes: ExtractionRecipe[] = [];
  for (const product of domainProducts) {
    const recipe = allRecipes[product.id];
    if (!recipe) continue;
    if ((product.recipeSuccessfulCheckRuns ?? 0) < RECIPE_PROMOTION_MIN_RUNS) continue;
    eligibleRecipes.push(recipe);
  }
  if (eligibleRecipes.length < RECIPE_PROMOTION_MIN_SIMILAR) return;

  // Check structural similarity across all eligible recipes
  const reference = eligibleRecipes[0];
  const similar = eligibleRecipes.filter((r) => isStructurallySimilar(reference, r));
  if (similar.length < RECIPE_PROMOTION_MIN_SIMILAR) return;

  // Generalize and save domain recipe
  const domainRecipe = generalizeRecipe(similar);
  profile.domainRecipe = domainRecipe;
  profile.domainRecipeConfidence = Math.round((similar.length / eligibleRecipes.length) * 100);
  profile.domainRecipeFailureCount = 0;
  await saveStoreProfile(domain, profile);
  log.info('promoted domain recipe', { domain, similarRecipes: similar.length });
}

function logDomainFailurePattern(domain: string, results: DomainCheckResult[]): void {
  if (results.length >= 3 && results.every((r) => !r.succeeded)) {
    log.info('all checks failed — possible store change', {
      domain,
      checkCount: results.length,
    });
  }
}

export async function runBatchAccumulation(
  domainResults: Map<string, DomainCheckResult[]>
): Promise<void> {
  for (const [domain, results] of domainResults) {
    try {
      await updateMethodSuccessRates(domain, results);
      await evaluateDomainRecipePromotion(domain, results);
      logDomainFailurePattern(domain, results);
    } catch (e) {
      log.warn('batch processing failed for domain', { domain, error: String(e) });
    }
  }
}
