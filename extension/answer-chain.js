// Puts together how each answer of one fill came about, for the app on this computer only: what the page saw (page/answer-chain.js), what the kit held, what the AI said and rested on, and what the page kept.
// Invariants: values go to the app's own route on this computer and nowhere else: never the run record (it may be the person's Notion), a log, or a Worker; a fill never waits for it. Guard: app-core/test/answer-chain-fill.test.js.
/** How a fill's trace names an answer the AI gave on the page. */
export const AI_SOURCE = 'Claude (on the page)';
const KIT = 'kit', DETAILS = ['your details', 'your CV'];
const ORDER = [/^you\b/, /^the earlier fill$/, /^kit$/, /^your (details|CV)/, /^AI$/];
const rank = step => { const at = ORDER.findIndex(each => each.test(step.place)); return at < 0 ? ORDER.length : at; };
const plain = text => String(text ?? '').replace(/\s+/g, ' ').trim();
const queueOf = (list, labelOf) => { const queue = new Map(); for (const each of list || []) { const key = plain(labelOf(each)); queue.set(key, [...(queue.get(key) || []), each]); } return key => queue.get(plain(key))?.shift(); };

/** The kit's word on a question no kit answer was offered for. */
function kitStep({field, question}, kit, hasKit, stopped) {
  if (!hasKit) return {place: KIT, result: 'nothing', reason: 'this job has no kit'};
  const held = (kit || []).find(each => each.field === field || plain(each.question) === plain(question));
  if (!held) return {place: KIT, result: 'nothing', reason: 'the kit has no such question'};
  const stop = stopped.find(each => each.question && plain(held.question || held.field).startsWith(plain(each.question)));
  if (stop) return {place: KIT, result: 'rejected', reason: stop.reason, value: held.answer};
  return String(held.answer || '').trim() ? {place: KIT, result: 'rejected', reason: 'about you or your right to work: checked by the AI, never typed from the kit', value: held.answer} : {place: KIT, result: 'nothing', reason: 'the kit left it empty'};
}

/**
 * An answer of the answer call, named as the AI's; the saved line it quoted, if any, is kept as `quote`. `earlier`: the fields whose answer the app gave back from an earlier fill (`kept_fields`): marked `givenBack`, so the app does not judge them as new
 * (desktop/lib/learnings.js fromFill). Why (owner, 23 Dec 2026, met live at an update): given back under the AI's name, each was judged again and could come back to the person as a question about their own answer.
 */
export const withQuote = ({source, ...answer}, earlier = []) => ({...answer, ...(source ? {quote: source} : {}), source: AI_SOURCE, ...(earlier.includes(answer.field) ? {givenBack: true} : {})});

/** The AI's word on a question it gave no answer to. */
function aiStep(field, {useAI, sent, ai, aiError}) {
  if (!useAI) return {place: 'AI', result: 'nothing', reason: 'the AI is off'};
  if (!(sent || []).includes(field)) return {place: 'AI', result: 'nothing', reason: 'not asked'};
  return {place: 'AI', result: 'nothing', reason: aiError ? 'the call failed' : 'it gave no answer', ...rested(ai)};
}
const rested = ai => ({model: ai?.by?.model || '', prompt: ai?.by?.prompt || '', ...(ai?.by?.read?.length ? {note: `it read: ${ai.by.read.join(', ')}`} : {})});

// An answer of the answer call: the AI's own, or one the app gave back from an earlier fill of this form (`kept_fields`), which the page cannot tell apart.
function named(step, field, ai) {
  if (step.place !== AI_SOURCE) return step;
  if ((ai?.kept_fields || []).includes(field)) return {...step, place: 'the earlier fill'};
  return {...step, ...rested(ai), place: 'AI', note: [ai?.by?.from?.[field] && `the line is in: ${ai.by.from[field]}`, step.note, rested(ai).note].filter(Boolean).join(' · ')};
}

/**
 * Pure. `page`: __jobadabraTakeChain's rows; `trace`: the settled table; `values`: [{label, value}] the page holds; `kit`: the kit's answers as written, `stopped`: those held back before the page, {question, reason: our_mark | old_date}; `sent`: the fields the AI was asked. -> one entry per question:
 * {question, field, type, required, looked: [{place, result: 'found'|'nothing'|'rejected', reason, value, fact, ...}], won, outcome, reason, wrote, kept}.
 */
export function chainOf({page, trace, values, kit = [], stopped = [], hasKit = false, sent = [], ai = null, aiError = '', useAI = true}) {
  const seen = queueOf(page, each => each.question), held = queueOf(values, each => each.label);
  return (trace || []).filter(row => row?.label).map(row => {
    const mine = seen(row.label) || {field: '', looked: [], won: null}, of = step => named(step, mine.field, ai);
    const looked = mine.looked.map(of), has = test => looked.some(step => test(step.place));
    if (row.type !== 'file') {
      if (!has(place => place === KIT)) looked.push(kitStep({field: mine.field, question: row.label}, kit, hasKit || kit.length > 0, stopped));
      if (!has(place => DETAILS.some(each => place.startsWith(each)))) looked.push({place: 'your details', result: 'nothing', reason: mine.known ? `known as ${mine.known}, not saved` : 'no such detail'});
      if (!has(place => place === 'AI')) looked.push(aiStep(mine.field, {useAI, sent, ai, aiError}));
    }
    const won = row.outcome === 'filled' ? mine.won ? of(mine.won) : row.source ? {place: row.source, result: 'found'} : null : null;
    return {question: row.label, field: mine.field, type: row.type || mine.type || '', required: !!row.required, looked: looked.map((step, at) => [step, at]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([step]) => step),
      won, outcome: row.outcome, reason: row.reason || '', wrote: won?.value || '', kept: held(row.label)?.value || ''};
  });
}

/** One answer as the run record keeps it: what was asked for that field, where it came from, and whether it was our own guess (it is learned as one: desktop/lib/learnings.js fromFill). */
export const recorded = ({field, question, value, source, confidence, note, guess, stated, givenBack}) => ({field, question, value, source, confidence, note, ...(guess ? {guess: true} : {}), ...(stated ? {stated: true} : {}), ...(givenBack ? {givenBack: true} : {})});   // stated: it repeats a saved line (app-core/src/stated-answer.js)
