// POST /extension/answer: a form's questions answered. A restored form's kept answers come back first (env.nightAnswers), its open questions as the AI left them (kept-open.js), and only what
// is left is asked. Moved out of extension.js (20 Dec 2026), which keeps the AI call itself. Guards: app-core/test/kept-recheck.test.js, desktop/test/unit/main/kept-forms-questions.test.js.
import { lineOf, savedLines } from './declared-facts.js';
import { settleDemographics } from './demographic-check.js';
import { filledOf, openOf } from './filled-fields.js';
import { keptOnly, recheckKept, settleKept, whyAskedAgain } from './kept-recheck.js';
import { factLines, openAgain } from './kept-open.js';
import { oldKitValues } from './kit-dates.js';
import { answersFrom, promptMark } from './answer-from.js';
import { settledAgain } from './work-answer.js';

export { promptMark };

const askedOf = (fields) => fields.slice(0, 80).map((f) => ({
  field: String(f.field || '').slice(0, 200), label: String(f.label || '').slice(0, 8000),
  type: String(f.type || '').slice(0, 30), required: !!f.required, ...(f.multiple ? { multiple: true } : {}),
  ...(Array.isArray(f.options) && f.options.length ? { options: f.options.slice(0, 60).map((o) => String(o).slice(0, 150)) } : {}),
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
export async function answerRoute(env, body, { answerForm, answerContext, json: reply, clientFor }) {
  const json = (said, status) => reply(said.answers ? { ...said, answers: said.answers.map(({ permit_read, ...a }) => a) } : said, status);   // how a permit question was read stays in the app
  const all = askedOf(body.fields), aiClient = clientFor();
  // A form the night filled (the desktop app's Ready to send, Open in Chrome) or a restored one: its answers come back as they were, no AI; only a question it did not see is asked.
  const before = await env.nightAnswers?.(body.url, all) || null, known = before ? await settledAgain(env, before, all, body.url) : null;   // a permit question it read before is the table's, with no AI (work-answer.js)
  const still = known?.open ? await openAgain(env, known, { context: () => answerContext(env, body.url), client: aiClient, url: body.url }) : known;
  const doubted = (still?.answers || []).filter((a) => a.doubt && a.key).map((a) => a.key);
  if (doubted.length) await env.onKeptDoubted?.(body.url, doubted);   // before the AI is asked: one that does not answer leaves the doubt for the next restart (A328)
  const rested = still ? await answerContext(env, body.url).catch(() => null) : null;   // the job's kit says which restored values have gone old (A230)
  // A restored answer about who the person is passes the same check as a new one: an earlier fill may hold a guess (demographic-check.js).
  const who = still ? await settleDemographics(still.answers, { fields: all, lines: savedLines(rested || {}), client: aiClient, restored: true, model: env.JOBADABRA_KIT_MODEL }) : null;
  const night = recheckKept(who ? { ...still, answers: who.answers } : still, all, !!aiClient, oldKitValues(rested?.kit, { now: env.now?.() }));   // a restored date or number is asked once (kept-recheck.js)
  const fields = night ? night.rest : all, back = still?.back || [], keptFields = [...(night?.answers || []), ...back].map((a) => a.field).filter((field) => !known?.tabled?.includes(field));   // given back, not answered now (the record of how each answer came about)
  for (const said of still?.restamp || []) await env.onAsked?.(body.url, said);
  // The open and re-asked questions by the page's own ids, never their words, so the log says which question stayed (A161).
  const ids = (some) => (some || []).slice(0, 5).map((id) => String(id).slice(0, 60));
  if (night) await env.onNightAnswers?.({ fields: all.length, fromNight: night.answers.length, asked: fields.length, ...(fields.length ? { why: whyAskedAgain(known, fields, night.rechecked, env.isPermit) } : {}), ...(who.said.length ? { demographics: who.said.slice(0, 20) } : {}), open: still.stays?.length || 0, ...(still.stays?.length ? { openIds: ids(still.stays) } : {}), ...(still.covered ? { coveredIds: ids(still.covered) } : {}), ...(still.again ? { again: still.again } : {}) });
  if (night && !fields.length) return json({ answers: [...night.answers, ...back], eligible: true, usd: 0, night: true, kept_fields: keptFields });
  // The desktop app can answer with the user's own Claude Code (env.aiClient); the Worker needs its key.
  const unasked = !aiClient && still?.anew && withoutNew(night, fields, still.anew);
  if (unasked) return json({ ...unasked, answers: [...unasked.answers, ...back], kept_fields: keptFields });
  if (!aiClient) return json({ error: 'AI is not set up on this Worker (ANTHROPIC_API_KEY)' }, 503);
  try {
    const context = rested || await answerContext(env, body.url);   // read once: the answers and the record of what they rest on (facts) come from the same lines
    const done = await answerForm(env, { url: body.url, fields, page_text: body.page_text, test: !!body.test, context, filled: filledOf(body.filled_fields), open: openOf(body.unanswered_fields) }, aiClient);
    const settled = settleKept(night, done.answers); if (settled.checked.length) await env.onKeptChecked?.(body.url, settled.checked);   // the restored value judged, never replaced
    const lines = savedLines(context), cited = (a) => (a?.source ? { ...a, cited: !!lineOf(a.source, lines) } : a || null);   // whether its quote was a saved line then: only such a line can be gone later (desktop/lib/changed-facts.js)
    await env.onAsked?.(body.url, { asked: fields.map(({ field, label }) => ({ field, label, answer: cited(settled.answers.find((a) => a.field === field)) })), facts: factLines(context).map((line) => line.key) });
    const by = { ...done.by, ...answersFrom(settled.answers, context) };
    return json(night ? { ...done, by, answers: [...night.answers, ...back, ...settled.answers], night: true, kept_fields: [...keptFields, ...settled.answers.filter((a) => night.held.some((h) => h.field === a.field && h.value === a.value)).map((a) => a.field)] } : { ...done, by });
  } catch (error) {
    const only = withoutNew(night, fields, still?.anew), given = only && [...only.answers, ...back];
    if (only) return json({ ...only, answers: given, kept_fields: given.map((a) => a.field) });   // a failed check of restored answers leaves the restore as it was
    return json(...failure(error));
  }
}
