// POST /extension/answer: a form's questions answered. A restored form's kept answers come back first (env.nightAnswers), its open questions as the AI left them (kept-open.js), and only what
// is left is asked. Moved out of extension.js (20 Dec 2026), which keeps the AI call itself. Guards: app-core/test/kept-recheck.test.js, desktop/test/unit/main/kept-forms-questions.test.js.
import { lineOf, savedLines } from './declared-facts.js';
import { settleDemographics } from './demographic-check.js';
import { filledOf, openOf } from './filled-fields.js';
import { keptOnly, recheckKept, restoredOf, settleKept, whyAskedAgain } from './kept-recheck.js';
import { factLines, openAgain } from './kept-open.js';
import { oldKitValues } from './kit-dates.js';
import { keepDrafts, kitDraftsOf, kitOnly, takeDrafts } from './drafts-beside.js';
import { settleKeptDrafts } from './written-claims.js';
import { answersFrom, promptMark } from './answer-from.js';
import { settledAgain } from './work-answer.js';

export { promptMark };

// Every choice of a dropdown, up to a length no country list reaches; a longer list says how many were left out, so none is taken for the whole.
// Why (31 Dec 2026, met in a recorded run): cut at 60, a country list ended at Denmark, and the person's own country was never shown to the AI. desktop/ready-fill/night-ai.mjs keeps the same two lines.
const optionsOf = (options) => (Array.isArray(options) && options.length
  ? { options: options.slice(0, 300).map((o) => String(o).slice(0, 150)), ...(options.length > 300 ? { options_note: `${options.length - 300} more choices are not shown: when the right one is not among those listed, give no answer, never the nearest one` } : {}) } : {});
const askedOf = (fields) => fields.slice(0, 80).map((f) => ({
  field: String(f.field || '').slice(0, 200), label: String(f.label || '').slice(0, 8000),
  type: String(f.type || '').slice(0, 30), required: !!f.required, ...(f.hint ? { hint: String(f.hint).slice(0, 300) } : {}), ...(f.multiple ? { multiple: true } : {}),
  ...optionsOf(f.options),
}));

// The answer call's error, in the person's words. The app's injected client throws the contract's AiLimit (any engine: a plan's or a key's limit); the Worker's own SDK says it in words.
function failure(error) {
  const limit = !!error.aiLimit || /credit|spend|limit|billing/i.test(error.message);
  const said = error.aiLimit ? `${error.message} Fill without AI for now.` : 'The Anthropic spend limit is reached; fill without AI for now.';
  return [{ error: limit ? said : `AI answer failed: ${error.message}` }, limit ? 402 : 502];
}

// The restore when the AI could not be asked: every kept answer, also when the only new questions are those whose saved fact changed (`anew`): they stay open for the person and the rest of the form comes back (A309). null when others were asked too.
const withoutNew = (night, fields, anew = []) => {
  const others = fields.filter((f) => !anew.includes(f.field));
  return keptOnly(night, others) || (night && anew.length && !others.length ? { answers: night.answers, eligible: true, usd: 0, night: true } : null);
};

/**
 * `body`: the request ({url, fields, page_text, test, filled_fields}: the questions the form already answers, extension/filled-context.js); from extension.js: `answerForm` (the AI call), `answerContext` (what it rests on), `json` (the reply), `clientFor()` (the AI, or null).
 * Tells the app what each asked question got (env.onAsked), so a restart gives the open ones back as they were. -> the Response.
 */
export async function answerRoute(env, body, { answerForm, answerContext, json: reply, clientFor, price, model }) {
  const json = (said, status) => reply(said.answers ? { ...said, answers: said.answers.map(({ permit_read, ...a }) => a) } : said, status);   // how a permit question was read stays in the app
  if (body.drafts) { const done = await takeDrafts(body.drafts); return json(done ? { answers: done.answers, usd: done.usd } : { error: 'this check is not here any more' }, done ? 200 : 410); }
  const all = askedOf(body.fields), aiClient = clientFor();
  // A form the night filled (the desktop app's Ready to send, Open in Chrome) or a restored one: its answers come back as they were, no AI; only a question it did not see is asked.
  const before = await env.nightAnswers?.(body.url, all) || null, known = before ? await settledAgain(env, before, all, body.url) : null;   // a permit question it read before is the table's, with no AI (work-answer.js)
  const still = known?.open ? await openAgain(env, known, { context: () => answerContext(env, body.url), client: aiClient, url: body.url }) : known;
  const doubted = (still?.answers || []).filter((a) => a.doubt && a.key).map((a) => a.key);
  if (doubted.length) await env.onKeptDoubted?.(body.url, doubted);   // before the AI is asked: one that does not answer leaves the doubt for the next restart (A328)
  const rested = still ? await answerContext(env, body.url).catch(() => null) : null;   // the job's kit says which restored values have gone old (A230)
  // A restored answer about who the person is passes the same check as a new one: an earlier fill may hold a guess (demographic-check.js).
  const who = still ? await settleDemographics(still.answers, { fields: all, lines: savedLines(rested || {}), client: aiClient, restored: true, model: env.JOBADABRA_KIT_MODEL }) : null;
  // A kept draft is read once against what they saved, then trusted (written-claims.js).
  const drafts = who ? await settleKeptDrafts(who.answers, { fields: all, context: rested, client: aiClient, model: env.JOBADABRA_KIT_MODEL }) : null;
  if (drafts?.checked.length) await env.onKeptChecked?.(body.url, drafts.checked);
  const night = recheckKept(who ? { ...still, answers: drafts.answers } : still, all, !!aiClient, oldKitValues(rested?.kit, { now: env.now?.() }));   // a restored date or number is asked once (kept-recheck.js)
  const fields = night ? night.rest : all, back = still?.back || [], keptFields = [...(night?.answers || []), ...back].map((a) => a.field).filter((field) => !known?.tabled?.includes(field));   // given back, not answered now (the record of how each answer came about)
  for (const said of still?.restamp || []) await env.onAsked?.(body.url, said);
  // The open and re-asked questions by the page's own ids, never their words, so the log says which question stayed (A161).
  const ids = (some) => (some || []).slice(0, 5).map((id) => String(id).slice(0, 60));
  if (night) await env.onNightAnswers?.({ fields: all.length, fromNight: night.answers.length, asked: fields.length, ...(fields.length ? { why: whyAskedAgain(known, fields, night.rechecked, env.isPermit) } : {}), ...(who.said.length ? { demographics: who.said.slice(0, 20) } : {}), ...(drafts.said.length ? { drafts: drafts.said.slice(0, 20) } : {}), open: still.stays?.length || 0, ...(still.stays?.length ? { openIds: ids(still.stays) } : {}), ...(still.covered ? { coveredIds: ids(still.covered) } : {}), ...(still.again ? { again: still.again } : {}) });
  const kitDrafts = body.drafts_later === true ? kitDraftsOf(body.kit_drafts) : [];
  if (!fields.length && kitDrafts.length) {   // nothing left to ask, but the kit's own drafts are read too (drafts-beside.js)
    const { offers, later } = await kitOnly(kitDrafts, { context: rested || await answerContext(env, body.url), client: aiClient, price, model });
    return json({ answers: [...(night?.answers || []), ...back], eligible: true, usd: 0, kept_fields: keptFields, drafts_later: { offers, id: keepDrafts(later, ({ said, ms, usd }) => env.onDrafts?.({ said, ms, usd })) } });
  }
  if (night && !fields.length) return json({ answers: [...night.answers, ...back], eligible: true, usd: 0, night: true, kept_fields: keptFields });
  // A failed ask says so and still carries what the form had kept: the extension fills it as on any restore, and only what needed the AI stays open.
  // Why (30 Dec 2026, met live after an update): one question never seen before, no AI set up, and the whole restore was dropped; a kept answer about the right to work was then only offered.
  const failed = (said, status) => { const given = night ? [...restoredOf(night), ...back] : []; return json(given.length ? { ...said, answers: given, kept_fields: [...keptFields, ...night.held.map((a) => a.field)] } : said, status); };
  // The desktop app can answer with the user's own Claude Code (env.aiClient); the Worker needs its key.
  const unasked = !aiClient && still?.anew && withoutNew(night, fields, still.anew);
  if (unasked) return json({ ...unasked, answers: [...unasked.answers, ...back], kept_fields: keptFields });
  if (!aiClient) return failed({ error: 'AI is not set up on this Worker (ANTHROPIC_API_KEY)' }, 503);
  try {
    const context = rested || await answerContext(env, body.url);   // read once: the answers and the record of what they rest on (facts) come from the same lines
    const { later, offers, ...done } = await answerForm(env, { beside: body.drafts_later === true, kitDrafts, url: body.url, fields, page_text: body.page_text, test: !!body.test, context, filled: filledOf(body.filled_fields), open: openOf(body.unanswered_fields) }, aiClient);
    const settled = settleKept(night, done.answers); if (settled.checked.length) await env.onKeptChecked?.(body.url, settled.checked);   // the restored value judged, never replaced
    const lines = savedLines(context), cited = (a) => (a?.source ? { ...a, cited: !!lineOf(a.source, lines) } : a || null);   // whether its quote was a saved line then: only such a line can be gone later (desktop/lib/changed-facts.js)
    const facts = factLines(context).map((line) => line.key), drafted = new Set((offers || []).map((a) => a.field));
    const note = (some, given) => env.onAsked?.(body.url, { asked: some.map(({ field, label }) => ({ field, label, answer: cited(given.find((a) => a.field === field)) })), facts });
    await note(fields.filter((f) => !drafted.has(f.field)), settled.answers);
    // The drafts are kept only as checked: an app that stops before then has not asked them, so the next restore asks again.
    const beside = later ? { drafts_later: { offers, id: keepDrafts(later, async ({ said, ms, usd, answers }) => { await env.onDrafts?.({ said, ms, usd }); await note(fields.filter((f) => drafted.has(f.field)), answers); }) } } : {};
    const by = { ...done.by, ...answersFrom(settled.answers, context) };
    return json(night ? { ...done, ...beside, by, answers: [...night.answers, ...back, ...settled.answers], night: true, kept_fields: [...keptFields, ...settled.answers.filter((a) => night.held.some((h) => h.field === a.field && h.value === a.value)).map((a) => a.field)] } : { ...done, ...beside, by });
  } catch (error) {
    if (error.kind === 'timeout') await env.onAnswerTimeout?.({ engine: aiClient.engine || 'api' });   // counted, so the wait's limit is chosen from numbers
    const only = withoutNew(night, fields, still?.anew), given = only && [...only.answers, ...back];
    if (only) return json({ ...only, answers: given, kept_fields: given.map((a) => a.field) });   // a failed check of restored answers leaves the restore as it was
    return failed(...failure(error));
  }
}
