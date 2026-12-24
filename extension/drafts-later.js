// The drafted answers of a form, filled last: the app gives every other answer at once and reads each draft against what the person saved meanwhile (app-core/src/drafts-beside.js); this asks for them once the rest is filled.
// Invariants: it is a step of the fill, so the fill has not ended (and nothing is sent) before the check has; a draft whose check failed, was late or got lost is offered to the person, never typed.
// Imports nothing: what it needs of the fill comes with `run` (flow.js fillTab: askDrafts, decide), so no import cycle.
// Used by fill-tab-finish.js for every AI reply of a fill. Guard: desktop/test/unit/extension/drafts-later.test.js.

// The kit's own long texts are drafts too: an AI wrote them when the job was prepared, maybe before the person saved a limit. Texts of the person's own are told from them by the app (written-claims.js `own`).
const DRAFT_CHARS = 80, FREE = ['text', 'textarea'];   // as written-claims.js isDraft: a shorter answer is read by the checks for facts
/** Takes the kit's drafts out of `answers` (a form's first answers), so nothing types them before they were checked. -> {answers, kitDrafts: [{field, label, type, value}]}. */
export function withoutKitDrafts(answers, form) {
  const rowOf = new Map((form || []).map(row => [row.field, row])), kitDrafts = [];
  const rest = answers.filter(({source, field, value, use}) => {
    const row = rowOf.get(field), type = row?.custom ? 'combobox' : row?.type;
    if (source !== 'kit' || use === 'propose' || !row || row.filled || row.legal || !FREE.includes(type) || String(value || '').length <= DRAFT_CHARS) return true;
    kitDrafts.push({field, label: row.label, type, value});
    return false;
  });
  return {answers: rest, kitDrafts};
}
/** The kit's drafts as the page offers them, when no AI can check them. */
export const offeredKit = (drafts = []) => drafts.map(({field, label, value}) => ({field, value, question: label, source: 'kit', confidence: 'low', category: '', use: 'propose'}));

/**
 * Takes the drafts `ai` is waiting for into its answers, in place, with their cost. -> those answers, [] when it waits for none. The kit's drafts (`run.kitDrafts`) are among them.
 */
export async function checkedDrafts(run, ai) {
  const {tab, onStep, step, kitDrafts = []} = run, waiting = ai?.drafts_later || (ai && kitDrafts.length ? {offers: offeredKit(kitDrafts)} : null);   // an answerer that checks no kit draft (an older app): offered
  if (!waiting) return [];
  run.kitDrafts = [];
  delete ai.drafts_later;
  onStep('AI is checking the remaining fields…');
  const done = waiting.id ? await run.askDrafts({url: tab.url, drafts: waiting.id}).catch(() => null) : null, checked = Array.isArray(done?.answers);
  const answers = checked ? done.answers : waiting.offers || [], fields = new Set(answers.map(answer => answer.field));
  if (!checked) run.decide('fill', 'the check of the drafted answers did not come back: they are offered', {fields: fields.size}).catch(() => {});
  ai.answers = [...ai.answers.filter(answer => !fields.has(answer.field)), ...answers];
  ai.usd = (ai.usd || 0) + (done?.usd || 0);
  step('the drafted answers were checked');
  return answers;
}
