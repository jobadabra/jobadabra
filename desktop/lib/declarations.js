// Office days and declarations, asked once: the person's confirmed answer becomes a line of Your details' own section, which later form fills read like any saved line.
// Owner, 23 Dec 2026 ("Yes, both (Recommended)"): kept by its meaning, visible and changeable in Profile, and a question that differs in a way that matters is still asked
// (the fill's second reading judges that: app-core knockout-check.js, declared-facts.js). Never an agreement or a legal tick: the AI says 'none' for them and a consent is
// never brought here. The AI names the statement and which way the answer goes; the code only checks the shape. Guarded by test/unit/main/declarations.test.js.
import {anthropicApi} from './ai/anthropic-api.js';
import {MODEL} from './question-reuse.js';
import * as sections from './profile-sections.js';

const KINDS = ['office_days', 'declaration', 'none'];
export const INSTRUCTIONS = `A person answered one question on a job application form. Say whether the answer is something to keep and give again on other employers' forms, as one of these kinds:
- "office_days": whether they can work from an office a number of days a week, or on site, in the place or places the question names.
- "declaration": a fact about themselves that only they can state and that forms keep asking, such as having held a public official role, holding a directorship or board seat, or a conflict of interest that does not depend on the employer.
- "none": everything else. Always "none" for an agreement, a consent, terms, a privacy notice, an arbitration agreement, a confirmation that what they wrote is true or their own work, a signature, a protected or private trait (gender, ethnicity, age, disability, health, criminal record), and anything about this one employer (relatives there, having worked or applied there, its products).
For "office_days" and "declaration" also give:
- label: the statement in a few words, in the question's language, worded positively, with the number of days and the places for office days ("Held a public official role", "Office 3 days a week, London"). Never name the employer.
- value: "Yes" or "No" in the question's language: whether the statement in your label is true for this person, given the question and their answer. A question worded in the negative turns the answer round.
When unsure, say "none".`;
const SCHEMA = {type: 'object', additionalProperties: false, required: ['kind', 'label', 'value'], properties: {kind: {type: 'string', enum: KINDS}, label: {type: 'string'}, value: {type: 'string'}}};

// One line's two halves: no line break, and no colon in the label (the line is "label: value").
const clean = (text, most) => String(text || '').replace(/\s+/g, ' ').replace(/:/g, ',').trim().slice(0, most).trim();
const dayOf = now => new Intl.DateTimeFormat('en-GB', {day: 'numeric', month: 'short', year: 'numeric'}).format(now);
const same = (a, b) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

// Where each kept line was used: its label -> the forms' addresses, in this computer's settings (addresses only, never an answer).
const useKey = label => String(label || '').trim().toLocaleLowerCase();

/** A form's answers as typed (the fill's own call): each that rests on a kept line is counted for it, once per form. */
export function noteUse(storage, url, answers) {
  const uses = storage.settings().declarationUses;
  if (!uses || !url) return;
  const address = String(url).replace(/[#?].*/, ''), next = {...uses};
  let changed = false;
  for (const answer of answers || []) {
    const key = useKey(String(answer?.source || '').replace(/^\s*[-*•]\s*/, '').split(':')[0]);
    if (answer?.use !== 'fill' || answer.value === '' || !next[key] || next[key].includes(address)) continue;
    next[key] = [...next[key], address].slice(-200);
    changed = true;
  }
  if (changed) storage.saveSettings({declarationUses: next});
}

/** The sections as the screen shows them: each declarations line with the number of forms it was used on. */
export function withUses(storage, found) {
  const uses = storage.settings().declarationUses || {};
  return {...found, declarations: (found.declarations || []).map(line => ({...line, used: uses[useKey(line.label)]?.length || 0}))};
}

async function judge({question, answer}, {apiKey = '', client = null}) {
  const ai = client || (apiKey ? anthropicApi(apiKey) : null);
  if (!ai) return null;
  const response = await ai.messages.create({
    model: MODEL, max_tokens: 600, system: INSTRUCTIONS, messages: [{role: 'user', content: JSON.stringify({question: String(question).slice(0, 600), answer: String(answer).slice(0, 200)})}],
    output_config: {format: {type: 'json_schema', schema: SCHEMA}, effort: 'low'},
  }, {headers: {'x-jp-action': 'reuse_verdict'}});
  try { return JSON.parse(response.content.find(block => block.type === 'text').text); } catch { return null; }
}

/**
 * Keeps the person's confirmed `answer` to `question` when it is an office-days or declaration fact; the same statement again replaces the older one.
 * -> {kind, label} saved, {kind: 'none'} nothing to keep, {kind: 'unjudged'} the AI did not say (nothing is kept on a guess). Throws what the store throws.
 */
export async function remember(storage, question, answer, {ai = {}, fetcher, now = new Date()} = {}) {
  const said = await judge({question, answer}, ai).catch(() => null);
  if (!said || !KINDS.includes(said.kind)) return {kind: 'unjudged'};
  const label = clean(said.label, 90), value = clean(said.value, 40);
  if (said.kind === 'none' || !label || !value) return {kind: 'none'};
  const kept = ((await sections.read(storage, fetcher)).declarations || []).filter(line => !same(line.label, label));
  await sections.save(storage, 'declarations', [...kept, {label, value, note: `Confirmed ${dayOf(now)}.`}], fetcher);
  const uses = storage.settings().declarationUses || {};
  storage.saveSettings({declarationUses: {...uses, [useKey(label)]: []}});   // a new answer has been used nowhere yet
  return {kind: said.kind, label};
}
