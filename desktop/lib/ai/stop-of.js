// Whether an AI error means the AI cannot answer at all until the person fixes something, and which of the app's stop reasons it is (renderer/ai-stop.js STOP_REASONS).
// Why (16 Dec 2026, owner: "There should have been a stoppage in the desktop app, but also in the browser"): the fill's own AI calls read a Gemini key over its quota as an unsure
// answer and went on guessing. A short outage (AiUnavailable, HTTP 503) is not a stop: it is asked again as before. Guard: test/unit/main/ai-stop-of.test.js.
/** An error thrown by an AI call -> 'refused' | 'credits' | 'signedOut' | 'limit', or '' when the AI may answer the next time. */
export function stopOf(error) {
  const status = Number(error?.status ?? error?.cause?.status) || 0;
  if (status === 401 || status === 403) return 'refused';
  if (!error?.aiLimit) return '';
  if (status === 402) return 'credits';
  if (/not signed in|sign in again|signed out/i.test(String(error.message || ''))) return 'signedOut';
  return 'limit';
}
