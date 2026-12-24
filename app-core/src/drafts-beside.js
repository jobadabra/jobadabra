// The check of a form's drafted answers runs beside the fill: the answer call gives every other answer at once, and the drafts come in a second reply once each was read against the saved lines (written-claims.js).
// The extension asks for that reply inside the same fill (extension/drafts-later.js), so the form is not done, and nothing can be sent, before the check has ended.
// Invariants: a draft that is not checked is never typed: a failed or late check gives it back as a proposal the person reads and uses; one check a form; a caller that does not ask for this waits for the check, as before.
// Why (owner, 24 Dec 2026, "Yes, for every form (Recommended)"): the check takes 27-39 s, and only the drafted boxes may wait for it.
// Used by extension.js answerForm and answer-route.js. Guard: app-core/test/drafts-beside.test.js.
import { settled as settledAnswer } from './knockout-check.js';
import { costOf } from './ai-prices.js';
import { savedLines } from './declared-facts.js';
import { isStated } from './stated-answer.js';
import { hasDrafts, isDraftIn, settleClaims } from './written-claims.js';

const LIMIT_MS = 90 * 1000, KEEP_MS = 10 * 60 * 1000, waiting = new Map();
const offered = (answer) => { const { draft, guess, ...rest } = answer; return { ...rest, use: 'propose' }; };

/** Whether an answer request asks for anything: a form's questions, the second reply (`drafts`), or the check of a kit's texts alone. */
export const asksSomething = (body) => (Array.isArray(body.fields) && body.fields.length > 0) || !!body.drafts || (body.drafts_later === true && kitDraftsOf(body.kit_drafts).length > 0);

/** The kit's own long texts as the extension sends them ([{field, label, type, value}]), cut to size. */
export const kitDraftsOf = (list) => (Array.isArray(list) ? list : []).slice(0, 40).map((each) => ({ field: String(each?.field || '').slice(0, 200), label: String(each?.label || '').slice(0, 8000), type: String(each?.type || '').slice(0, 30), value: String(each?.value || '').slice(0, 8000) }))
  .filter((each) => each.field && each.value);

/**
 * settleClaims, or with `beside` its start: the drafts go out of the returned answers (each a "written" kind, so nothing is typed) and `later` resolves to {answers, said, usd, ms}, never rejects.
 * `kitDrafts` (kitDraftsOf, with `beside` only) are read in the same call and come back only in `later`; one that is the person's own text or no draft comes back as it was.
 * `offers`: the same drafts as proposals, for a caller that loses the second reply.
 */
export async function claimsOf(answers, { beside = false, kitDrafts = [], cost = () => 0, limit = LIMIT_MS, ...given }) {
  const context = { ...given, fields: [...given.fields, ...kitDrafts] };
  if (!beside || !(kitDrafts.length || hasDrafts(answers, context))) return settleClaims(answers, context);
  const at = Date.now(), mine = isDraftIn(answers, context), kit = kitDrafts.map(({ field, value }) => ({ field, value, category: 'normal', confidence: 'medium', use: 'fill' }));
  const all = [...answers.filter(mine), ...kit], read = isDraftIn(all, context), offers = all.map((a) => (read(a) ? offered(a) : a));
  let timer;
  const late = new Promise((done) => { timer = setTimeout(() => done(null), limit); });
  const later = Promise.race([settleClaims(all, context).catch(() => null), late]).then((done) => {
    clearTimeout(timer);
    const checked = done ? done.answers.map((a) => (isStated(a, context.lines) ? { ...settledAnswer(a), stated: true } : settledAnswer(a))) : offers;
    return { answers: checked, usd: Math.round(cost(done?.usage || {}) * 10000) / 10000, said: done?.said || all.filter(read).map((a) => `${String(a.field).slice(0, 60)}:unread:no_check`), ms: Date.now() - at };
  });
  return { answers: answers.map((a) => (mine(a) ? { field: a.field, value: '', category: 'written', use: 'kind' } : a)), usage: null, said: all.filter(read).map((a) => `${String(a.field).slice(0, 60)}:beside`), offers, later };
}

/** The kit's drafts read alone, for a form with nothing left to ask: the one check, no answer call. `context`: extension.js answerContext. */
export const kitOnly = (kitDrafts, { context, client, price, model }) => claimsOf([], { beside: true, kitDrafts, cost: (used) => costOf(used, price), fields: [], lines: savedLines(context), own: (context.mine || []).map((m) => m.answer), client, model });

/** Keeps a started check for the one second reply; `after`: what the app notes once it ended (its failure loses no answer). -> its id. */
export function keepDrafts(started, after) {
  const later = started.then(async (done) => { await Promise.resolve(after(done)).catch(() => {}); return done; });
  const id = globalThis.crypto.randomUUID();
  waiting.set(id, later);
  setTimeout(() => waiting.delete(id), KEEP_MS).unref?.();
  return id;
}
/** The check `id` started, once: its result, or null when this app holds none (it was restarted). */
export async function takeDrafts(id) {
  const later = waiting.get(String(id));
  waiting.delete(String(id));
  return later ? await later : null;
}
