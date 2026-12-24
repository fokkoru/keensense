import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { h, render } from 'preact';
import { resetMockChrome } from '../../test-setup';
import { getLlmSettings, recordLlmTokens, updateLlmSettings } from '../../shared/storage';
import type { LlmSettings } from '../../shared/types';
import { AiSettings } from './AiSettings';

let root: HTMLDivElement;
let fetchMock: ReturnType<typeof vi.fn>;
let requestPermission: ReturnType<typeof vi.fn>;

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const field = (label: string) =>
  [...root.querySelectorAll('label')].find((l) => l.textContent === label)
    ?.control as HTMLInputElement;
const model = () => field('Model');
const suggestions = () => [...(model().list?.querySelectorAll('option') ?? [])].map((o) => o.value);
const testButton = () =>
  [...root.querySelectorAll('button')].find((b) => b.textContent === 'Test connection');

async function type(input: HTMLInputElement, value: string) {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await tick();
}

async function focusModel() {
  model().dispatchEvent(new FocusEvent('focus'));
  await tick();
}

async function open(llm: Partial<LlmSettings> = {}) {
  await updateLlmSettings({ llmEnabled: true, ...llm });
  render(h(AiSettings, {}), root);
  await vi.waitFor(() => expect(field('Use OpenAI')).toBeDefined());
}

const models = () =>
  new Response(
    JSON.stringify({
      data: [
        { id: 'older', created: 1 },
        { id: 'newer', created: 2 },
      ],
    })
  );

beforeEach(() => {
  resetMockChrome();
  requestPermission = vi.fn(async () => true);
  Object.assign(chrome, { permissions: { request: requestPermission } });
  fetchMock = vi.fn(async () => models());
  vi.stubGlobal('fetch', fetchMock);
  root = document.createElement('div');
  document.body.appendChild(root);
});

afterEach(() => {
  render(null, root);
  root.remove();
  vi.unstubAllGlobals();
});

describe('model field', () => {
  it('takes any model and trims it, as it trims the key', async () => {
    await open();
    await type(model(), ' my-model ');
    await type(field('OpenAI API key'), ' sk-1 ');
    expect(await getLlmSettings()).toMatchObject({ model: 'my-model', apiKey: 'sk-1' });
  });

  it('suggests the models of the key, asking once per key and only on focus', async () => {
    await open({ apiKey: 'sk-1' });
    await type(model(), 'n');
    expect(fetchMock).not.toHaveBeenCalled();
    await focusModel();
    await focusModel();
    expect(suggestions()).toEqual(['newer', 'older']);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await type(field('OpenAI API key'), 'sk-2');
    expect(suggestions()).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await focusModel();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('asks nothing without a key', async () => {
    await open();
    await focusModel();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('says why the list failed and stays usable', async () => {
    fetchMock.mockImplementation(
      async () => new Response(JSON.stringify({ error: { message: 'No access' } }), { status: 403 })
    );
    await open({ apiKey: 'sk-1' });
    await focusModel();
    expect(root.textContent).toContain('OpenAI API error 403: No access');
    await type(model(), 'my-model');
    expect((await getLlmSettings()).model).toBe('my-model');

    fetchMock.mockImplementation(async () => models());
    await focusModel();
    expect(suggestions()).toEqual(['newer', 'older']);
  });
});

describe('OpenAI switch', () => {
  it.each([
    [{}, 'Add an API key and a model to start.'],
    [{ apiKey: 'sk' }, 'Add a model to start.'],
    [{ model: 'm' }, 'Add an API key to start.'],
  ])('says what is missing from %o', async (llm, message) => {
    await open(llm);
    expect(root.textContent).toContain(message);
    expect(testButton()).toBeUndefined();
  });

  it('offers the test once key and model are there', async () => {
    await open({ apiKey: 'sk', model: 'm' });
    expect(root.textContent).not.toContain('to start.');
    expect(testButton()).toBeDefined();
  });

  it('asks for access to the API when extraction is turned on', async () => {
    await open({ llmEnabled: false });
    field('Use OpenAI').click();
    await tick();
    expect(requestPermission).toHaveBeenCalledWith({ origins: ['https://api.openai.com/*'] });
    expect((await getLlmSettings()).llmEnabled).toBe(true);
  });

  it('asks for access before the test, which runs even when it is denied', async () => {
    requestPermission.mockRejectedValue(new Error('no'));
    await open({ apiKey: 'sk', model: 'm' });
    testButton()!.click();
    expect(requestPermission).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });

  it('does not show the result of a test for a model changed meanwhile', async () => {
    let answer = (_: Response) => {};
    fetchMock.mockImplementation(() => new Promise<Response>((resolve) => (answer = resolve)));
    await open({ apiKey: 'sk', model: 'm' });
    testButton()!.click();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await type(model(), 'other');
    answer(new Response(JSON.stringify({ error: { message: 'No such model' } }), { status: 404 }));
    await tick();
    await tick();
    expect(root.textContent).not.toContain('No such model');
  });

  it('shows the token limit and the tokens used this month', async () => {
    await recordLlmTokens(1234);
    await open({ monthlyTokenLimit: 5000 });
    expect(field('Monthly token limit').value).toBe('5000');
    expect(root.textContent).toContain('1234 tokens used this month');
    field('Monthly token limit').value = '0';
    field('Monthly token limit').dispatchEvent(new Event('change'));
    await tick();
    expect((await getLlmSettings()).monthlyTokenLimit).toBe(0);
  });
});
