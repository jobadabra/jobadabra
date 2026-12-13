// The Gemini API engine ('gemini'): the user's own Google key (GEMINI_API_KEY, aistudio.google.com) on Google's generateContent REST call, with plain
// fetch (no SDK to ship). Translates the contract's request: system → systemInstruction; text, pictures and PDFs → inline parts; schema →
// responseFormat.text.schema; effort → thinkingLevel; max_tokens → maxOutputTokens with headroom (Gemini's thinking counts towards it); web search →
// google_search. generateContent and not the newer Interactions API: it keeps no copy of the conversation at Google for later turns.
// A Claude model id maps by tier (models.js). The key goes in a header only, never in a URL, an error or a log. Errors: a refused key or a day's spent
// quota → AiLimit; busy, 5xx, no connection → AiUnavailable after two more tries. Mirror: src/ai/providers/gemini_api.py.
// Guarded by test/unit/main/ai-engines-more.test.js and ai-contract.test.js (a fake fetch, no network, no key).
import {API, Adapter, AiError, AiLimit, AiUnavailable, requestFrom, response, usage} from './contract.js';
import {familyModel} from './models.js';
import {keyHeard, keyWorked} from './refusals.js';
import {dropNulls, parseJson, withoutLimits} from './schema.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const TIMEOUT_MS = 10 * 60 * 1000;
const TRIES = 3, WAIT_MS = 1000, MAX_WAIT_MS = 10000;   // a busy answer: asked again twice, waiting what Google asks, at most 10 s
const EFFORTS = {low: 'low', medium: 'medium', high: 'high', max: 'high'};
const HEADROOM = {low: 4000, medium: 8000, high: 16000};
const REFUSED = new Set(['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'RECITATION']);
export const LIMIT_TEXT = 'Gemini: your Google API key has no credit left or reached its quota, so this AI step is paused. Check it in Google AI Studio (aistudio.google.com → Usage), '
  + 'or switch engines in Settings → Connections → AI.';
export const KEY_TEXT = 'Google refused the Gemini API key (Settings → Connections → AI): check it, or switch engines there.';

const headers = apiKey => ({'content-type': 'application/json', 'x-goog-api-key': apiKey});
const partOf = part => (typeof part === 'string' ? {text: part} : {inlineData: {mimeType: part.mediaType, data: part.data}});

/** The generateContent body for a contract request (src/ai/providers/gemini_api.py body_of); pure. */
export function body(request, {env = process.env} = {}) {
  const tier = familyModel(request.model, request.effort, 'google', env), thinkingLevel = EFFORTS[tier.effort];
  return {
    contents: request.messages.map(message => ({role: message.role === 'assistant' ? 'model' : 'user',
      parts: message.parts.filter(part => typeof part !== 'string' || part).map(partOf)})),
    ...(request.system ? {systemInstruction: {parts: [{text: request.system}]}} : {}),
    ...(request.webSearch ? {tools: [{google_search: {}}]} : {}),
    generationConfig: {
      maxOutputTokens: (request.maxTokens || 4000) + (HEADROOM[thinkingLevel] || 4000),
      ...(thinkingLevel ? {thinkingConfig: {thinkingLevel}} : {}),
      ...(request.schema ? {responseFormat: {text: {mimeType: 'APPLICATION_JSON', schema: withoutLimits(request.schema)}}} : {}),
    },
  };
}

// Google's refusal as {status, code, daily, waitMs}, from its own fields (never its message: it can repeat what was sent). A bad key is a 400 there: read as a 401.
async function refusalOf(reply) {
  const said = (await reply.json().catch(() => null))?.error || {}, details = Array.isArray(said.details) ? said.details : [];
  const badKey = details.some(one => one?.reason === 'API_KEY_INVALID');
  const delay = details.map(one => /^([\d.]+)s$/.exec(one?.retryDelay || '')?.[1]).find(Boolean);
  return Object.assign(new Error(`HTTP ${reply.status} ${said.status || ''}`.trim()), {status: badKey ? 401 : reply.status, code: badKey ? 'API_KEY_INVALID' : String(said.status || ''),
    daily: details.some(one => (one?.violations || []).some(v => /PerDay/i.test(v?.quotaId || ''))), waitMs: delay ? Number(delay) * 1000 : 0});
}

const isBusy = error => !error.daily && (error.status === undefined || error.status === 429 || error.status >= 500);
function contractError(error) {
  const text = `Gemini: ${error.status ? error.message : 'no connection, or no answer in time'}`;
  if (error.status === 401 || error.status === 403) return new AiLimit(KEY_TEXT, {final: true, cause: error});
  if (error.status === 402 || error.daily) return new AiLimit(LIMIT_TEXT, {final: true, cause: error});
  return isBusy(error) ? new AiUnavailable(text, {cause: error}) : new AiError(text, {cause: error});
}

// The answer's text, without the model's thoughts.
const textIn = answer => (answer?.candidates?.[0]?.content?.parts || []).filter(part => !part.thought).map(part => part.text || '').join('');

/** Google's answer as the contract's response; asked: the model id sent (Google's own name for it can carry a version, which has no price). */
export function fromGemini(answer, request, asked) {
  const candidate = answer?.candidates?.[0], reason = candidate?.finishReason || '';
  const refused = !!answer?.promptFeedback?.blockReason || REFUSED.has(reason);
  if (!candidate && !refused) throw new AiError('Gemini gave no answer for this step');
  let text = refused ? '' : textIn(answer);
  const stopReason = refused ? 'refusal' : reason === 'MAX_TOKENS' ? 'max_tokens' : 'end_turn';
  if (request.schema && stopReason === 'end_turn') {
    try { text = JSON.stringify(dropNulls(parseJson(text), request.schema)); }
    catch (error) { throw new AiError('Gemini gave no valid JSON answer for this step', {cause: error}); }
  }
  const used = answer.usageMetadata || {}, cached = used.cachedContentTokenCount || 0;
  return response({text, model: asked, stopReason, engine: 'gemini', usage: {...usage({input: Math.max(0, (used.promptTokenCount || 0) - cached),
    output: (used.candidatesTokenCount || 0) + (used.thoughtsTokenCount || 0), cacheRead: cached, billing: API, provider: 'google'}), model: asked}});
}

// The JSON events of a server-sent stream, in order. Bytes are joined before they are read, so a letter cut between two chunks stays whole.
async function* events(stream) {
  const decoder = new TextDecoder();
  let left = '';
  for await (const chunk of stream) {
    left += decoder.decode(chunk, {stream: true});
    const lines = left.split(/\r?\n/);
    left = lines.pop();
    for (const line of lines) if (line.startsWith('data:')) yield JSON.parse(line.slice(5));
  }
}

export class GeminiApi extends Adapter {
  static engine = 'gemini';
  static family = 'google';
  static billing = API;
  static label = 'your Gemini API key';

  constructor({apiKey = '', fetch = globalThis.fetch, env = process.env, sleep = ms => new Promise(done => setTimeout(done, ms)), ...options} = {}) {
    super(options);
    Object.assign(this, {apiKey, fetch, env, sleep});
    this.messages.stream = params => this.stream(params);   // the strategy draft's progress bar, as on every API engine
  }

  // One call, asked again while Google is busy -> its Response. Tells Settings whether the key was taken.
  async post(request, method) {
    if (!this.apiKey) throw new AiLimit('This needs your Gemini API key (Settings → Connections → AI).', {final: true});
    const {model} = familyModel(request.model, request.effort, 'google', this.env);
    const sent = JSON.stringify(body(request, {env: this.env}));
    for (let tried = 1; ; tried += 1) {
      let error;
      try {
        const reply = await this.fetch(`${BASE}/${encodeURIComponent(model)}:${method}`, {method: 'POST', headers: headers(this.apiKey), body: sent, signal: AbortSignal.timeout(TIMEOUT_MS)});
        if (reply.ok) { keyWorked(GeminiApi.engine, this.apiKey); return {reply, model}; }
        error = await refusalOf(reply);
      } catch (failed) { error = Object.assign(new Error('no connection'), {cause: failed}); }
      if (!isBusy(error) || tried >= TRIES) { keyHeard(GeminiApi.engine, this.apiKey, error); throw contractError(error); }
      await this.sleep(Math.min(error.waitMs || WAIT_MS * 2 ** (tried - 1), MAX_WAIT_MS));
    }
  }

  async complete(request) {
    const {reply, model} = await this.post(request, 'generateContent');
    let answer;
    try { answer = await reply.json(); } catch (error) { throw new AiUnavailable('Gemini: the answer was cut off', {cause: error}); }
    return fromGemini(answer, request, model);
  }

  /** The Anthropic SDK's stream shape: on('text', (delta, snapshot)) and finalMessage(), run once. */
  stream(params) {
    const request = requestFrom(params), listeners = [];
    let done = null;
    const run = async () => {
      const {reply, model} = await this.post(request, 'streamGenerateContent?alt=sse');
      let snapshot = '', last = {}, reason = '', blocked = null;
      try {
        for await (const event of events(reply.body)) {
          const delta = textIn(event);
          if (delta) { snapshot += delta; for (const listener of listeners) listener(delta, snapshot); }
          reason = event.candidates?.[0]?.finishReason || reason;
          blocked = event.promptFeedback || blocked;
          last = event;
        }
      } catch (error) { throw new AiUnavailable('Gemini: the answer stream was cut off', {cause: error}); }
      if (!reason && !blocked?.blockReason) throw new AiUnavailable('Gemini: the answer stream ended without its end');
      return fromGemini({promptFeedback: blocked, usageMetadata: last.usageMetadata, candidates: [{finishReason: reason, content: {parts: [{text: snapshot}]}}]}, request, model);
    };
    return {
      on(event, listener) { if (event === 'text') listeners.push(listener); return this; },
      finalMessage: () => (done ??= run()),
    };
  }
}

/** Does Google accept this key? A free read (list one model), never a generation. Throws {status: 401} for a refused key. */
export async function checkGeminiKey(apiKey, {fetch = globalThis.fetch} = {}) {
  const reply = await fetch(`${BASE}?pageSize=1`, {headers: headers(apiKey), signal: AbortSignal.timeout(30000)});
  if (!reply.ok) throw await refusalOf(reply);
}
