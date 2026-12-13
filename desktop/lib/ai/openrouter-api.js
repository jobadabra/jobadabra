// The OpenRouter engine ('openrouter'): one key (OPENROUTER_API_KEY), many companies' models, paid per use from the person's OpenRouter credit. It speaks
// OpenRouter's Anthropic-shaped Messages API (openrouter.ai/api/v1/messages), so the caller's request goes as written, prompt caching marks included; only the
// model id is OpenRouter's own (models.js: Claude per tier, or the one model the person picked for every step).
// Every request allows only providers that do not keep or train on what they are sent (data_collection 'deny': a CV is personal), and only ones that take every
// parameter (the JSON schema). A PDF is read by the model itself ('native'): OpenRouter's default for other models is a reader billed per page, so a
// picked model that cannot read files gets the PDF's pages as pictures and its text, as Codex does. The answer carries what OpenRouter really billed
// (usage.cost; models.js priceOf). Mirror: src/ai/providers/openrouter_api.py. Guarded by test/unit/main/ai-engines-more.test.js.
import {API, Adapter, AiError, AiLimit, AiUnavailable, requestFrom} from './contract.js';
import {openRouterSdk} from './anthropic-api.js';
import {withPdfsAsPages} from './codex-cli.js';
import {familyModel} from './models.js';
import {keyHeard, keyWorked} from './refusals.js';
import {withoutLimits} from './schema.js';

const SITE = 'https://openrouter.ai/api';
export const LIMIT_TEXT = 'OpenRouter: your account or key has no credit left, so this AI step is paused. Add credit at openrouter.ai (Settings → Credits), '
  + 'or switch engines in Settings → Connections → AI.';
export const KEY_TEXT = 'OpenRouter refused the API key (Settings → Connections → AI): check it, or switch engines there.';

const blockOf = part => (typeof part === 'string' ? {type: 'text', text: part}
  : {type: part.kind === 'image' ? 'image' : 'document', source: {type: 'base64', media_type: part.mediaType, data: part.data}});
const hasPdf = request => request.messages.some(message => message.parts.some(part => part.kind === 'pdf'));

// The SDK's error as the contract's, by HTTP status; a non-SDK error (a bug here) passes through untouched.
const CONNECTION = /^APIConnection(?:Timeout)?Error$/;
function contractError(error) {
  const status = Number.isInteger(error?.status) ? error.status : null;
  if (status === null && !CONNECTION.test(String(error?.name || '')) && !CONNECTION.test(String(error?.constructor?.name || ''))) return error;
  if (status === 401) return new AiLimit(KEY_TEXT, {final: true, cause: error});
  if (status === 402) return new AiLimit(LIMIT_TEXT, {final: true, cause: error});
  const text = `OpenRouter: ${status ? `HTTP ${status}` : 'no connection'}`;
  if (status === null || status === 408 || status === 429 || status >= 500) return new AiUnavailable(text, {cause: error});
  return new AiError(text, {cause: error});
}

export class OpenRouterApi extends Adapter {
  static engine = 'openrouter';
  static family = 'openrouter';
  static billing = API;
  static label = 'your OpenRouter API key';

  // model: the one model the person picked for every step ('' = Claude per tier); readsFiles: whether it takes a PDF itself (listModels says so).
  constructor({apiKey = '', sdk = null, fetch = undefined, env = process.env, model = '', readsFiles = true, pdfReader, ...options} = {}) {
    super(options);
    Object.assign(this, {apiKey, sdk, fetch, env, model, readsFiles: !model || readsFiles, pdfReader});
    this.messages.stream = params => this.stream(params);
  }

  client() {
    if (!this.sdk && !this.apiKey) throw new AiLimit('This needs your OpenRouter API key (Settings → Connections → AI).', {final: true});
    return (this.sdk ||= openRouterSdk(this.apiKey, {baseURL: SITE, fetch: this.fetch}));
  }

  // The request as OpenRouter takes it: the caller's params, its model id, where it may go, and the PDF rule.
  params(request) {
    const {params} = request, shape = params.output_config?.format;
    return {...params, model: this.model || familyModel(request.model, null, 'openrouter', this.env).model,
      ...(shape?.schema ? {output_config: {...params.output_config, format: {...shape, schema: withoutLimits(shape.schema)}}} : {}),
      provider: {data_collection: 'deny', require_parameters: true},
      ...(hasPdf(request) ? {plugins: [{id: 'file-parser', pdf: {engine: 'native'}}]} : {})};
  }

  async readable(request) {
    if (this.readsFiles || !hasPdf(request)) return request;
    const {messages} = await withPdfsAsPages(request, this.pdfReader);
    const sent = messages.map(({role, parts}) => ({role, content: parts.map(blockOf)}));
    return {...request, messages, params: {...request.params, messages: sent}};
  }

  finished(answer) {
    keyWorked(OpenRouterApi.engine, this.apiKey);
    if (answer?.usage) Object.assign(answer.usage, {billing: API, provider: 'openrouter', model: answer.model || ''});
    return Object.assign(answer, {engine: OpenRouterApi.engine});
  }
  failed(error) { keyHeard(OpenRouterApi.engine, this.apiKey, error); return contractError(error); }

  async complete(request) {
    const sdk = this.client(), params = this.params(await this.readable(request));
    let answer;
    try { answer = await sdk.messages.create(params); } catch (error) { throw this.failed(error); }
    return this.finished(answer);
  }

  /** The SDK's own stream (the strategy draft's progress bar), its end heard like a whole call's. The draft sends no PDF to a model that cannot read one. */
  stream(params) {
    const request = requestFrom(params);
    if (!this.readsFiles && hasPdf(request)) throw new AiError('OpenRouter: the chosen model cannot read a PDF in this step; choose another model in Settings → Connections → AI.');
    const stream = this.client().messages.stream(this.params(request)), final = stream.finalMessage.bind(stream);
    stream.finalMessage = () => final().then(answer => this.finished(answer), error => { throw this.failed(error); });
    return stream;
  }
}

/** Does OpenRouter accept this key? A free read of the key's own record, never a generation. Throws {status} when it does not. */
export async function checkOpenRouterKey(apiKey, {fetch = globalThis.fetch} = {}) {
  const reply = await fetch(`${SITE}/v1/key`, {headers: {authorization: `Bearer ${apiKey}`}, signal: AbortSignal.timeout(30000)});
  if (!reply.ok) throw Object.assign(new Error(`OpenRouter: HTTP ${reply.status}`), {status: reply.status});
}

/** The models the person may pick: those that answer in a JSON schema (every step needs it), without the delayed ':batch' kind. Public list, no key. -> [{id, name, files}] */
export async function listModels({fetch = globalThis.fetch} = {}) {
  const reply = await fetch(`${SITE}/v1/models`, {signal: AbortSignal.timeout(30000)});
  if (!reply.ok) throw new AiUnavailable(`OpenRouter: HTTP ${reply.status}`);
  return ((await reply.json()).data || []).filter(one => one.supported_parameters?.includes('structured_outputs') && !one.id.endsWith(':batch'))
    .map(one => ({id: one.id, name: one.name || one.id, files: !!one.architecture?.input_modalities?.includes('file')}));
}
