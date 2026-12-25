import { useEffect, useRef, useState } from 'preact/hooks';
import type { LlmSettings } from '../../shared/types';
import { isChromeAiAvailable } from '../../shared/chrome-ai';
import { generateObject, listModels, requestApiAccess } from '../../shared/llm';
import { getLlmSettings, getLlmTokensUsed, updateLlmSettings } from '../../shared/storage';
import { isLlmActive } from '../../domain/predicates';
import { Field, NumberField, SwitchField } from './fields';

type Test = { state: 'running' | 'passed' } | { state: 'failed'; error: string };

export function AiSettings() {
  const [llm, setLlm] = useState<LlmSettings>();
  const [tokensUsed, setTokensUsed] = useState(0);
  const [hasChromeAi, setHasChromeAi] = useState(false);
  const [isKeyShown, setIsKeyShown] = useState(false);
  const [test, setTest] = useState<Test>();
  const testedLlm = useRef<LlmSettings | null>(null);
  const [modelList, setModelList] = useState<{ apiKey: string; ids: string[]; error?: string }>();
  const modelListKey = useRef('');

  useEffect(() => {
    void getLlmSettings().then(setLlm);
    void getLlmTokensUsed().then(setTokensUsed);
    void isChromeAiAvailable().then(setHasChromeAi);
  }, []);

  if (!llm) return null;

  async function update(updates: Partial<LlmSettings>) {
    setLlm((current) => current && { ...current, ...updates });
    testedLlm.current = null;
    setTest(undefined);
    await updateLlmSettings(updates);
  }

  async function loadModels() {
    const { apiKey } = llm!;
    if (!apiKey || modelListKey.current === apiKey) return;
    modelListKey.current = apiKey;
    let list: typeof modelList;
    try {
      list = { apiKey, ids: await listModels(apiKey) };
    } catch (e) {
      list = { apiKey, ids: [], error: e instanceof Error ? e.message : String(e) };
    }
    // An answer for an older key can arrive after the one for the current key.
    if (modelListKey.current !== apiKey) return;
    setModelList(list);
    if (list.error) modelListKey.current = '';
  }

  async function runTest() {
    const tested = llm!;
    testedLlm.current = tested;
    setTest({ state: 'running' });
    await requestApiAccess();
    let result: Test = { state: 'passed' };
    try {
      await generateObject<{ ok: boolean }>({
        settings: tested,
        systemPrompt: 'Respond with the provided JSON schema.',
        userPrompt: 'Test connection.',
        jsonSchema: {
          type: 'object',
          properties: { ok: { type: 'boolean' } },
          required: ['ok'],
          additionalProperties: false,
        },
      });
    } catch (e) {
      result = { state: 'failed', error: e instanceof Error ? e.message : String(e) };
    }
    setTokensUsed(await getLlmTokensUsed());
    if (testedLlm.current === tested) setTest(result);
  }

  const listed = modelList?.apiKey === llm.apiKey ? modelList : undefined;
  const missing = [!llm.apiKey && 'an API key', !llm.model && 'a model'].filter(Boolean);

  return (
    <section class="settings-section">
      <h2>AI</h2>
      <p class="hint">
        AI reads the price where nothing else finds it. With OpenAI on, the text of those product
        pages goes to api.openai.com under your key. The page of a product may also go there once,
        when you add it.
      </p>
      {hasChromeAi && (
        <SwitchField
          label="Use the AI built into Chrome"
          hint="Runs on this computer and is asked before OpenAI."
          isOn={llm.chromeAiEnabled}
          onChange={(chromeAiEnabled) => void update({ chromeAiEnabled })}
        />
      )}
      <SwitchField
        label="Use OpenAI"
        hint={
          llm.llmEnabled && missing.length > 0
            ? `Add ${missing.join(' and ')} to start.`
            : 'You need your own API key. OpenAI charges you for the use.'
        }
        isOn={llm.llmEnabled}
        onChange={(llmEnabled) => {
          if (llmEnabled) void requestApiAccess();
          void update({ llmEnabled });
        }}
      />
      {llm.llmEnabled && (
        <>
          <Field label="OpenAI API key" hint="Stored only in this browser.">
            {(ids) => (
              <div class="key-input">
                <input
                  {...ids}
                  {...(isKeyShown ? { type: 'text' } : { type: 'password' })}
                  value={llm.apiKey}
                  autocomplete="off"
                  spellcheck={false}
                  onInput={(e) => void update({ apiKey: e.currentTarget.value.trim() })}
                />
                <button
                  type="button"
                  class="button is-secondary is-small"
                  aria-pressed={isKeyShown}
                  onClick={() => setIsKeyShown(!isKeyShown)}
                >
                  {isKeyShown ? 'Hide' : 'Show'}
                </button>
              </div>
            )}
          </Field>
          <Field
            label="Model"
            hint={
              listed?.error
                ? `The list of models did not load: ${listed.error}`
                : 'Any OpenAI model that supports Structured Outputs.'
            }
          >
            {(ids) => (
              <>
                <input
                  {...ids}
                  type="text"
                  list="openai-models"
                  value={llm.model}
                  autocomplete="off"
                  spellcheck={false}
                  onFocus={() => void loadModels()}
                  onInput={(e) => void update({ model: e.currentTarget.value.trim() })}
                />
                <datalist id="openai-models">
                  {listed?.ids.map((id) => (
                    <option key={id} value={id} />
                  ))}
                </datalist>
              </>
            )}
          </Field>
          <NumberField
            label="Monthly token limit"
            hint={`${tokensUsed} tokens used this month. At the limit no new request starts until the 1st. A running one may go over it. 0 means no limit.`}
            value={llm.monthlyTokenLimit ?? 0}
            onChange={(monthlyTokenLimit) => void update({ monthlyTokenLimit })}
          />
          {isLlmActive(llm) && (
            <div class="field">
              <p role="status">
                {test?.state === 'passed' && 'The key and the model work.'}
                {test?.state === 'failed' && test.error}
              </p>
              <button
                type="button"
                class="button is-secondary is-small"
                disabled={test?.state === 'running'}
                onClick={() => void runTest()}
              >
                {test?.state === 'running' ? 'Testing' : 'Test connection'}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
