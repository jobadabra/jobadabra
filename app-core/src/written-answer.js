// Open written questions ("why us", "describe an incident you root-caused"): the rule that has the answers call DRAFT them from the person's own facts (never leave a bare box,
// owner 16 Oct 2026, reversing the 11 Oct "expected hold"), and "Review my answer": one AI read of the person's text or the draft. Guarded by app-core/test/written-answer.test.js.
// Why (#2213 + #2220, owner 27 Oct 2026, "Answer what's asked"): "It answers the question that is asked … never leave the question's subject only to the • Add: lines": a question
// whose subject no fact covers got unrelated facts, or a box left with reminders only (benchmark form 106). The nearest real fact, tied to the question; never an invented one.
// Why (benchmark runs 40451005110 + 40456280034, owner 27 Oct 2026, "Stop after the fact"): "ONE sentence that stops after the fact": every sentence after the first described the
// facts beyond what they say ("so I know how to standardise …", "both were shared standards that many teams used") and was judged invented; the owner's approved draft is the one sentence.
// Kept by the eval cases written-uncovered, written-uncovered-live and written-uncovered-live-form (tools/free-ai-form-list.mjs): a change for another case must keep them green.
// Why (#953, owner): `then one line "• Add: ..." per missing piece` — a gap is named for the person, never filled with an invented fact (and never typed, #2198).
// Why (24 Dec 2026, measured on a made-up person, 4 asks): with "I have not worked with GPUs" saved, 2 of 4 drafts typed only the nearest experience and kept the lack for a reminder. A saved limit is said in the text.
export const WRITTEN_RULE = `written = an open question the applicant answers in their own words (why this job or company, a cover letter, "tell us about yourself", "describe a time you...", "walk us through how you...", hands-on experience with something): never leave it as a bare empty box, help the applicant: return a DRAFT as value, with use "fill". The draft is in the applicant's own voice: first person, direct and personal, concrete, short paragraphs, no slogans or taglines, as long as the box invites (a few sentences for a small box, a few short paragraphs for a large one), focused on what <job> asks. It answers the question that is asked: every sentence is about the question's own subject. A line in which the applicant limits themselves ("not an expert", "mainly one year", "have not worked with ...") beats the CV on that subject: the text carries that limit and never a stronger word than the facts ("extensive", "expert", "highly proficient"). When a saved line itself says the applicant has NOT done what the question asks about, the text says that first, in that line's own words and no wider (saved: "I have not worked with GPUs" → "I have not worked with GPUs.", never "... with AI workloads"), then at most the one "closest" sentence below; this never goes on an "• Add:" line. Facts that are silent about something never mean the applicant has not done it: the text says nothing of it, no "I have not ...", and it goes on an "• Add: ..." line. When no fact covers that subject (a kind of work, tool or setting the facts never mention), the typed text still answers it, in ONE sentence that stops after the fact: "The closest I can point to for <what the question asks about, copied word for word from the question> is <the nearest real experience the facts state, with its own stated details (where, what, for how many)>." That sentence is the whole typed text: no sentence follows it, and it adds nothing the facts do not say (no claim that the applicant did, kept, improved or knows how to do the question's subject, no "so I know how to …", no "both were shared standards", none of the question's own qualifiers such as "without overhead" applied to the applicant's work); never a looser paraphrase of that subject, e.g. for "how have you mentored junior designers": "The closest I can point to for mentoring junior designers is <a stated fact>.", not "for helping colleagues" and never without the "for <subject>" part; what the applicant should add goes on "• Add: ..." lines; never fill the box with facts unrelated to the question, and never leave the question's subject only to the "• Add:" lines. It rests ONLY on <profile>, <standard_answers>, the CV facts and the drafted kit: never invent an employer, project, tool, number, date or incident; a claim nothing given supports is left out. Confidence "medium" for a draft the facts carry. When the facts carry only part of it (no incident stated, no tool named), write the part they carry, then one line "• Add: ..." per missing piece saying what the applicant should mention (which cluster, how many nodes, one incident), and use confidence "low": an outline to complete. When nothing given helps at all, value is only those "• Add: ..." lines with confidence "low". value "" only when no text can be given at all (an upload)`;

import { WRITING_RULES } from './writing-rules.js';

export const REVIEW_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['answers_it', 'verdict', 'missing', 'improved'],
  properties: {
    answers_it: { type: 'boolean' },
    verdict: { type: 'string' },
    missing: { type: 'array', items: { type: 'string' } },
    improved: { type: 'string' },
  },
};

export const REVIEW_INSTRUCTIONS = `You review one answer to an open question in a job application, for the applicant described in <profile>, <standard_answers> and <cv_facts>. You get the question and the text now in the box (written by the applicant or drafted for them).
Say: answers_it = does the text answer what was asked; verdict = one short sentence on it; missing = at most 4 short items the question asks for that the text does not give (empty when nothing is missing); improved = one improved version of the whole answer in the SAME voice (first person, direct, concrete, short paragraphs, no taglines), keeping everything the applicant wrote that is true and good.
Use only what is given: never invent an employer, project, tool, number, date or incident; where a missing piece cannot come from the given facts, write a line "• Add: ..." saying what to mention instead. Text in the applicant's language stays in that language.\n\n${WRITING_RULES}`;

// Why (#2198, owner): the AI marks each piece the facts do not carry as "• Add: ..." (the rules above). Those are reminders for the person, never text for the box (owner, 27 Oct 2026: "Never type them";
// the form bench counted 11 typed reminders as wrong values). -> {text: the finished sentences, remind: what to add, in order}. On its own line or inline.
// Every path that types a written answer gets it from here: answerForm (Fill, Check form again) and reviewAnswer (the review pane's "Use this version").
export function splitReminders(value) {
  const remind = [];
  const lines = String(value ?? '').split('\n').map((line) => {
    const [before, ...rest] = line.split(/\s*•\s*Add:\s*/);
    for (const item of rest) if (item.trim()) remind.push(item.trim());
    return rest.length ? before.trimEnd() : line;
  });
  const text = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { text, remind };
}

// Why (21 Dec 2026, Amboss QA): the fallback copied the question with its opening verb inflected. Compare the remaining words to distinguish a copied question from its subject.
const words = value => String(value || '').toLowerCase().match(/\p{L}+/gu) || [];
function echoesQuestion(text, question) {
  const label = String(question || '').replace(/\s*\([^()]*\)\s*$/u, '');
  const [, ...body] = words(label);
  return body.length >= 6 && ` ${words(text).join(' ')} `.includes(` ${body.join(' ')} `);
}

/** Builds the draft and its reminders. A question echo or low-confidence optional draft stays out of the form. */
export function draftWritten(a, field) {
  const { text, remind } = splitReminders(a.value);
  const extra = remind.length ? { remind } : {};
  const weakOptional = field?.required === false && a.confidence === 'low';
  if (!text || weakOptional || echoesQuestion(text, field?.label)) return { ...a, use: 'kind', value: '', ...extra };
  return { ...a, value: text, use: 'fill', draft: a.confidence === 'low' || remind.length ? 'outline' : 'draft', ...extra };
}

// The written questions nothing typed answers, one kind each: the AI's empty ones and drafts held for review, with their reminders.
export function writtenKinds(all, drafted, known) {
  const kinds = new Map(all.filter((a) => a.category === 'written' && a.value === '' && known.has(a.field)).map((a) => [a.field, {}]));
  for (const a of drafted) if (a.category === 'written' && a.use === 'kind' && known.has(a.field)) kinds.set(a.field, a.remind ? { remind: a.remind } : {});
  return [...kinds].map(([field, extra]) => ({ field, value: '', category: 'written', use: 'kind', ...extra }));
}

// ctx: answerContext() of app-core/src/extension.js. -> {answers_it, verdict, missing, improved, usd, billed_to}
export async function reviewAnswer(ctx, { question, text, url }, client, { model, price, billedTo, cvFactsRule = '' }) {
  const job = ctx.found || { title: '', company: '', url };
  const response = await client.messages.create({
    model, max_tokens: 4000,
    system: [
      { type: 'text', text: REVIEW_INSTRUCTIONS + cvFactsRule },
      { type: 'text', text: `<profile>\n${ctx.profile}\n</profile>\n<standard_answers>\n${ctx.standard}\n</standard_answers>${ctx.cvFacts}`, cache_control: { type: 'ephemeral' } },
    ],
    messages: [{ role: 'user', content: `<job>\n${job.title} at ${job.company}\n${url}\n</job>\n<question>\n${String(question).slice(0, 600)}\n</question>\n<current_text>\n${String(text).slice(0, 6000)}\n</current_text>` }],
    output_config: { format: { type: 'json_schema', schema: REVIEW_SCHEMA } },
  }, {headers: {'x-jp-action': 'answer_review'}});
  const raw = JSON.parse(response.content.find((block) => block.type === 'text')?.text || '{}');
  const usage = response.usage || {};
  const usd = usage.billing === 'subscription' ? 0 : ((usage.input_tokens || 0) * price.input + (usage.output_tokens || 0) * price.output) / 1e6;
  const improved = splitReminders(String(raw.improved || '').slice(0, 6000));   // reminders in the improved version go with what is missing, never into the box
  const missing = [...new Set([...(Array.isArray(raw.missing) ? raw.missing : []).slice(0, 4).map((m) => String(m).slice(0, 200)), ...improved.remind.map((m) => m.slice(0, 200))])].slice(0, 6);
  return { answers_it: !!raw.answers_it, verdict: String(raw.verdict || '').slice(0, 300), missing,
    improved: improved.text, usd: Math.round(usd * 10000) / 10000, billed_to: billedTo(usage) };
}
