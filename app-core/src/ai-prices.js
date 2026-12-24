// What an AI call costs per million tokens, for the Worker's form answers: no SDK here, so the desktop tests can read it without the
// Worker's packages installed (9 Oct 2026: importing ai.js pulled @anthropic-ai/sdk into the desktop job, which has no app-core/node_modules).
// Kept equal to desktop/lib/ai/models.js priceOf by desktop/test/unit/main/ai-contract.test.js.

// An OpenAI or Google call injected by the desktop app is priced as its own model, an OpenRouter call at what OpenRouter billed, everything else at the caller's Claude price.
export const OPENAI_PRICES = { 'gpt-6-luna': { input: 0.10, cachedInput: 0.01, output: 0.50 }, 'gpt-6.1-sol': { input: 2.00, cachedInput: 0.10, output: 10.00 } };
export const GOOGLE_PRICES = { 'gemini-3.5-flash-lite': { input: 0.30, cachedInput: 0.03, output: 2.50 }, 'gemini-4-hydrogen': { input: 1.50, cachedInput: 0.075, output: 7.50 },
  'gemini-4-carbon': { input: 4.00, cachedInput: 0.20, output: 20.00 } };
// (a call's usage, the caller's Claude price) -> {input, cachedInput or cacheRead, output} in $ per million tokens. An unknown model gets its company's main price.
export function priceOf(usage, claudePrice) {
  if (usage?.provider === 'openai') return OPENAI_PRICES[usage.model] || OPENAI_PRICES['gpt-6.1-sol'];
  if (usage?.provider === 'google') return GOOGLE_PRICES[usage.model] || GOOGLE_PRICES['gemini-4-hydrogen'];
  if (usage?.provider === 'openrouter') {
    const each = (usage.cost || 0) * 1e6 / ((usage.input_tokens || 0) + (usage.output_tokens || 0) || 1);
    return { input: each, cachedInput: 0, output: each };
  }
  return claudePrice;
}
/** One call's cost in $ at the caller's Claude `price`; 0 on the person's own Claude plan (no per-token bill). */
export function costOf(usage, claudePrice) {
  if (usage?.billing === 'subscription') return 0;
  const used = usage || {}, price = priceOf(used, claudePrice);
  return ((used.input_tokens || 0) * price.input + (used.output_tokens || 0) * price.output
    + (used.cache_read_input_tokens || 0) * (price.cacheRead ?? price.cachedInput ?? 0) + (used.cache_creation_input_tokens || 0) * (price.cacheWrite ?? 0)) / 1e6;
}
