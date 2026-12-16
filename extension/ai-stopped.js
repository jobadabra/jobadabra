// The tabs whose AI cannot answer at all: the app's page-kind answer says `aiStopped` ({reason}: no credit, a refused key, signed out; lib/ai/stop-of.js), never a short outage.
// Why (16 Dec 2026, owner: "There should have been a stoppage in the desktop app, but also in the browser" · "Stop, say it and offer buttons on how to fix it"): an AI out of
// quota was read as "unsure", and the fill climbed to guesses (the digest called a form a posting) and went round in circles. A fill on such a tab stops (fill-flow-read.js askPage).
// Kept in this worker only; the next answer that is not a stop clears it, so Fill again works as soon as the AI does. Guard: app-core/test/ai-stopped.test.js.
const stopped = new Map();   // tab id -> {reason}

/** What the app answered for this tab: an AI that cannot answer is noted; any other answer, an unsure one or none at all, clears the note (Claude review of #4808: a stop
 *  kept after the person fixed the AI would stop the next fill for nothing). */
export function noteAiAnswer(tabId, answer) {
  if (answer?.aiStopped?.reason) stopped.set(tabId, {reason: String(answer.aiStopped.reason).slice(0, 20)});
  else stopped.delete(tabId);
}
globalThis.chrome?.tabs?.onRemoved?.addListener?.(tabId => stopped.delete(tabId));   // a closed tab keeps nothing
/** -> {reason} when this tab's AI cannot answer, else null. */
export const aiStoppedOn = tabId => stopped.get(tabId) || null;
