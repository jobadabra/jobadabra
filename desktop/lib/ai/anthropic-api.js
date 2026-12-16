// The Anthropic API engine ('api'): the user's ANTHROPIC_API_KEY through the official SDK, the only `new Anthropic` in the app
// (test/unit/main/ai-contract.test.js fails on one elsewhere). Lossless: the caller's params go to the SDK as written (cache_control kept; only a schema's maxItems/minItems come out, forApi), and the
// SDK's answer and errors come back as they are, with usage.billing 'api'. Free AI (lib/ai-free.js) still works: the SDK
// follows ANTHROPIC_BASE_URL itself, so no baseURL is set here.
import Anthropic from '@anthropic-ai/sdk';
import {API, Adapter, AiLimit, requestFrom} from './contract.js';
import {withoutLimits} from './schema.js';
import {capNow, heard, keyHeard, keyWorked} from './refusals.js';
import {isFreeKey} from '../ai-free.js';

// The one place every ask to the API passes through (create and stream): the schema without maxItems/minItems, which the API refuses in structured
// output (400). Callers write them to cap their own lists and check the answer themselves; everything else in the params stays as written.
const forApi = params => {
  const shape = params?.output_config?.format;
  return shape?.schema ? {...params, output_config: {...params.output_config, format: {...shape, schema: withoutLimits(shape.schema)}}} : params;
};

export class AnthropicApi extends Adapter {
  static engine = 'api';
  static family = 'claude';
  static billing = API;
  static label = 'your Anthropic API key';
  get builtIn() { return isFreeKey(this.key); }   // Free's token: its limits are the Built-in AI's own dialog (lib/ai-caps.js), never "the AI isn't working"

  constructor({apiKey, sdk = null, fetch = undefined, ...options} = {}) {
    super(options);
    this.sdk = sdk || new Anthropic({apiKey, ...(fetch ? {fetch} : {})});
    this.key = apiKey || this.sdk?.apiKey || '';   // the user's own key, only to tell lib/ai-key-health.js whether the provider took it (never logged)
    // Streaming stays the SDK's own (the strategy draft's progress bar); only this engine offers it, callers check for it.
    this.messages.stream = (params, options) => {
      requestFrom(params);
      const stream = this.sdk.messages.stream(forApi(params), options);
      if (isFreeKey(this.key) || typeof stream?.finalMessage !== 'function') return stream;
      const final = stream.finalMessage.bind(stream);   // the draft's end tells lib/ai-key-health.js what the provider answered, as complete() does
      stream.finalMessage = () => final().then(answer => { keyWorked(AnthropicApi.engine, this.key); return answer; }, error => { keyHeard(AnthropicApi.engine, this.key, error); throw error; });
      return stream;
    };
  }

  async complete(request) {
    // On our Free AI key, a line already reached (refusals.js) stops the call here: the site would refuse it, and the window opens the top-up dialog.
    const cap = isFreeKey(this.sdk?.apiKey) ? capNow() : null;
    if (cap) { heard(null, cap); throw new AiLimit(cap.message || 'Built-in AI is not available right now.', {final: true}); }
    let answer;
    try { answer = await this.sdk.messages.create(forApi(request.params), request.action ? {headers: {'x-jp-action': request.action}} : undefined); }
    catch (error) { heard(error); if (!isFreeKey(this.key)) keyHeard(AnthropicApi.engine, this.key, error); throw error; }   // a refusal is heard (refusals.js: a Free AI line reached opens the top-up dialog; a 401 on the user's own key marks it rejected); the error goes on as it was
    if (!isFreeKey(this.key)) keyWorked(AnthropicApi.engine, this.key);
    if (answer?.usage) Object.assign(answer.usage, {billing: API, provider: 'anthropic'});
    return answer;
  }
}

// The app's client on an Anthropic key, for the callers that were given one (`client || anthropicApi(apiKey)`).
export const anthropicApi = (apiKey, options = {}) => new AnthropicApi({apiKey, ...options});

// The same SDK pointed at OpenRouter's Anthropic-shaped API (openrouter-api.js). The address is always given and the Anthropic key is null, not left out: left out, the SDK
// reads ANTHROPIC_API_KEY and ANTHROPIC_BASE_URL from the environment, and the person's Anthropic key would be sent to OpenRouter.
export const openRouterSdk = (authToken, {baseURL, fetch}) => new Anthropic({apiKey: null, authToken, baseURL, ...(fetch ? {fetch} : {})});

// Is this key valid? A free call (list one model), always at Anthropic itself, never the Free AI relay.
export async function checkAnthropicKey(apiKey, {Sdk = Anthropic} = {}) {
  await new Sdk({apiKey, baseURL: 'https://api.anthropic.com'}).models.list({limit: 1});
}
