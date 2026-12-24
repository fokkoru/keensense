interface LanguageModelExpectedIO {
  type: string;
  languages?: string[];
}

interface LanguageModelApi {
  availability: (opts: {
    expectedInputs: LanguageModelExpectedIO[];
    expectedOutputs?: LanguageModelExpectedIO[];
  }) => Promise<string>;
  create: (opts: {
    expectedInputs: LanguageModelExpectedIO[];
    expectedOutputs?: LanguageModelExpectedIO[];
  }) => Promise<{ prompt: (text: string) => Promise<string>; destroy: () => void }>;
}

/** Whether the model is on the device: Chrome downloads it only after a click. */
export async function isChromeAiAvailable(): Promise<boolean> {
  const LM = (globalThis as Record<string, unknown>).LanguageModel as LanguageModelApi | undefined;
  if (!LM || typeof LM.availability !== 'function') return false;
  try {
    const status = await LM.availability({
      expectedInputs: [{ type: 'text', languages: ['en'] }],
      expectedOutputs: [{ type: 'text', languages: ['en'] }],
    });
    return status === 'available';
  } catch {
    return false;
  }
}

export interface ChromeAiExtractionResult {
  price: string | null;
  currency: string | null;
  originalPrice: string | null;
  discountPercent: string | null;
}

// Self-contained cap on session.prompt(). It runs in the offscreen document, so
// the orchestrator's run signal (ctx.signal) cannot reach it across the
// chrome.runtime.sendMessage boundary. This is the binding cap on both the
// network and tab paths: extractFromTab bounds only its executeScript capture,
// not the scrapePrice pipeline this runs inside, so AI extraction gets its full
// budget on tab-acquired HTML (the case bot-protected sites depend on).
const CHROME_AI_PROMPT_TIMEOUT_MS = 25_000;

export async function extractViaChromeAi(html: string): Promise<ChromeAiExtractionResult> {
  const LM = (globalThis as Record<string, unknown>).LanguageModel as LanguageModelApi;
  const session = await LM.create({
    expectedInputs: [{ type: 'text', languages: ['en'] }],
    expectedOutputs: [{ type: 'text', languages: ['en'] }],
  });

  try {
    const response = await Promise.race([
      session.prompt(
        `Extract pricing from this product page HTML. ` +
          `Respond with ONLY a JSON object like: ` +
          `{"price": "29.99", "currency": "$", "original_price": "49.99", "discount_percent": "40"}. ` +
          `If there is no discount, set original_price and discount_percent to null. ` +
          `If you cannot find a price, respond with {"price": null, "currency": null, "original_price": null, "discount_percent": null}.\n\n${html}`
      ),
      new Promise<string>((_, reject) =>
        setTimeout(
          () => reject(new DOMException('Chrome AI prompt timeout', 'TimeoutError')),
          CHROME_AI_PROMPT_TIMEOUT_MS
        )
      ),
    ]);

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(response);
    } catch {
      return { price: null, currency: null, originalPrice: null, discountPercent: null };
    }
    return {
      price: parsed.price ? String(parsed.price) : null,
      currency: parsed.currency ? String(parsed.currency) : null,
      originalPrice: parsed.original_price ? String(parsed.original_price) : null,
      discountPercent: parsed.discount_percent ? String(parsed.discount_percent) : null,
    };
  } catch (e) {
    // A self-contained timeout becomes the all-null failure shape so the caller
    // records a failed attempt and falls through. Real prompt errors re-throw,
    // preserving the pipeline's existing catch-and-continue behavior.
    if (e instanceof DOMException && e.name === 'TimeoutError') {
      return { price: null, currency: null, originalPrice: null, discountPercent: null };
    }
    throw e;
  } finally {
    session.destroy();
  }
}
