// Answers from saved facts: the closed list of facts a form answer may rest on, the prompt rule that sets (not proposes) an answer that follows
// from one, and what the code does with a guess (typed and marked, unless it is a contact detail or a link). Used by app-core/src/extension.js answerForm.
// Guarded by app-core/test/answer-facts.test.js; measured on real captures by desktop/e2e/answer-reask.mjs (12 Oct 2026: 70% of the required
// fields the pool left were answers, many with the fact saved, e.g. the languages spoken, the work permit for a role in its own region).
import { sameCountry } from './country-names.js';
import { nothingAtStake } from './open-choice.js';

// What the applicant saved that an answer can follow from. A fixed list: the AI names one, the code checks it; "none" = nothing saved settles it.
/** The facts Your details and the saved answers hold: a change of one reaches the answers given from it (kept-open.js, desktop/lib/changed-facts.js). Experience and education may rest on the CV's own text. */
export const SAVED_FACTS = new Set(['work_permit', 'sponsorship', 'home_location', 'relocation', 'work_mode', 'languages', 'salary', 'notice_period', 'start_date', 'office_commitment', 'other_saved']);
export const FACT_KEYS = ['work_permit', 'sponsorship', 'home_location', 'relocation', 'work_mode', 'languages', 'salary', 'notice_period',
  'start_date', 'office_commitment', 'years_experience', 'employment_history', 'education', 'links', 'referral_source', 'job_source', 'employee_of_this_company',
  'relatives_at_this_company', 'contact', 'drafted_kit', 'other_saved', 'none'];

// Why (#2203): `a free-text box whose question names neither a currency nor a period is asked in the stated target's own` — fair round form 106 ("salary expectations? A range is fine.") stayed empty 3 of 3.
export const FACT_RULE = `use: "fill" when <profile>, <standard_answers>, the CV facts, the search preferences or the drafted kit state the answer, or when it follows from what they state with no judgment of yours: it is typed into the form. Following from a stated fact means, for example: a work authorisation or sponsorship question about a place the stated permit or citizenship covers (an EU or EFTA citizen may work in the EU and Switzerland without sponsorship); which languages the applicant speaks, or their level in one, when the stated languages say it; the applicant's current residence from their saved home base (also whether they live or are based in a place a yes/no question names: fact "home_location", and source the exact saved line that holds the home, copied word for word; the home settles only where they live, never a permit, a visa, a citizenship, a legal or permanent residency status or the right to work: a question that asks one of these, alone or together with where they live, is a proposal unless a saved permit or citizenship line answers it; when one question asks both, it is always a proposal); a salary expectation asked in the currency and period of a stated target (a number box that names no currency asks in the currency of the job's country; a free-text box whose question names neither a currency nor a period is asked in the stated target's own: its value is the target as stated, with its currency code, period and gross or net in words, e.g. "CHF 140,000–160,000 a year, gross", and it is listed in pay_asks with the target's own currency and period as the ones asked, use "fill"); every question about pay, salary or compensation, in any currency and even when you must pick a figure inside a stated range (its middle), is answered with fact "salary" and listed in pay_asks, never as a guess with fact "none", also when no conversion is needed: the field, the stated target's amount as a number with its ISO currency and period, the currency and period the form asks (the same ones when they match), and basis_clear (true only when the form's period and gross or net are the same as the stated target's; false when unclear); a salary asked in another currency or period than the stated target is answered the same way, with the stated target as its value: the code converts it, never you, and a salary answer that is not listed is only proposed; years of experience the profile or CV states; whether the applicant has worked for this employer before, when the CV or Profile lists their employment history and this employer is not in it: "No", fact "employment_history" (when this employer is in it, or the history looks incomplete, it is a proposal; a saved answer that no employer is missing from the CV settles that it is complete); classify every notice or start question in start_asks: kind "date" for a request for a calendar start date only ("Earliest start date", "When can you start?"), "duration" for the length of notice or a wait only (including options measured in weeks/months), "both" for a text box that asks for availability in general, or for the notice and the start together ("What is your availability?", "Notice period / earliest start"), and "unclear" for what is none of these: hours or days a week, shifts, a slot for an interview, or a choice or number box that conflates notice and start. For a duration use the saved length and any month-end rule as the value, never a date. For both, when notice is saved, the value is one short sentence in the form's language with the saved notice (and any month-end rule) and the word {date} where the first possible start day goes, never a date of yours; when the saved notice is none at all (0), it says only that they can start immediately, with no date and no {date}; without a saved notice it is the saved start date, else "". For unclear leave value "" for the person. For every kind report the calendar date your answer names as YYYY-MM-DD, or "" when it names none; when notice is saved give notice true and its whole amount, unit (day, week or month) and month_end rule; otherwise notice false, amount 0, unit "", month_end false. The code computes a date only for kind "date". Give a calendar start date as saved when there is one and no notice (the code checks if the date has passed); whether the applicant has hands-on experience with a skill, tool, language or technology a yes/no question names, or which tools they use most when asked to name them, when the CV or Profile lists it (answer yes, or name the listed ones; a skill the CV does not list is not a no: it is a proposal); whether someone at the company referred or recommended them, or whether they know anyone there, when the saved facts state how they heard of the job or that they know no one there. A question about the job's own country or place ("the country this role is located in") is settled only when <job> (its "Place" line, the job's text) or the form names that place; when neither does, it is a proposal. A saved line about the right to work or sponsorship that itself names no place ("in the location of the role: No") was given for one earlier job and decides nothing for this one, unless it stands in <applicants_own_answers_for_this_job>: answer from the lines that name a place, or propose. Choose the form's own option that means that answer, in whatever language the form is. A place typed into a free-text box is written in the applicant's own saved words, never translated. Legal, demographic and own-words (written) questions follow their own rules below, not this one.
For a commitment to commute, relocate, work on-site or attend an office a specified number of days, use category "office_commitment". A home address, application, job location or general work-mode preference does not answer a particular site or schedule commitment. Use fact "office_commitment" only for an explicit saved willingness or refusal that covers what was asked. Give the matching offered choice or the saved answer in words. A saved line saying they are open or willing to relocate, wherever it stands, is that explicit willingness for a question asking whether they would relocate (it promises no office days or schedule). Without that explicit commitment return value "", use "propose", fact "none".
A question that asks how they first heard of THIS job (a job board, a site, a search): when <job> has a "Found via" line, the answer is that source and no other, with fact "job_source" (the option that names the same source, else the one that says what kind of place it is: a job board, a search site, or the company's own website when the source is the employer's name; a free-text box takes the source in the same words, and "<name> careers page" in the form's language when it is the employer's name); when no option means it, or <job> has no such line: if <standard_answers> or <profile> says how they hear of jobs, the option that says the same (a free-text box takes its words), with fact "other_saved" and that line in "source"; else value "" with use "propose", for the person to pick. Set first_heard true on every such question, whatever fact you name for it (false on all others). It asks about the job, not about who the applicant is: its category is never "demographic". Never guess a source, never write one that neither line says.
fact: the saved fact the answer rests on, one of the listed keys ("other_saved" for a stated fact no key names); "none" when nothing saved settles it.
When nothing saved settles it (a place the permit does not name, a date, whether they worked for this company when the history does not settle it, whether they know someone there, when nothing saved says so), still give your most plausible answer for this applicant and this job, with use: "propose" and fact "none": the applicant sees it as a suggestion and confirms it; it is never typed for them.
A field with "kept_value" holds what was entered in it on this form before (the form was restored): give that value with use "fill" and fact "none" when it answers the question as asked; when it does not (a date in a notice-period field, a number in a field that asks for something else), answer the question as for any field.`;

// The word list of fill-values.js knows a few languages; the answer call also names these fields in any language (no call of its own). Either one blocks.
export const PRIVATE_SCHEMA = { type: 'array', items: { type: 'string' } };
export const PRIVATE_RULE = `private_fields: the id of every field of this request that asks for an identity document, passport, tax, social-security, national-insurance or other government number, a bank account or a payment card, in any language; list it also when you give it no answer; [] when there is none.`;

// A guess is typed (owner, 14 Oct 2026, after the bake-off: "Ok, let's change this policy. I allow it"; until then a guess was only proposed,
// 12 Oct 2026). The AI still marks it (use "propose" or fact "none"); the code types it and keeps guess: true so the app can say so.
// Still only proposed (a salary the code could not convert safely, pay-convert.js, among them): a contact detail or a link (the identity and link floors below decide those), a preference (whether the applicant
// is kept informed) and a knockout guess (owner, 9 Oct 2026; f519229: an unplaced sponsorship question typed "No sponsorship needed" on a
// UK role): a knockout that follows from a saved fact is typed by the rule above, a guessed one is the employer's reason to reject; and a guess
// the AI rates low (its scale: "low when the applicant should check it"; owner, 14 Oct 2026: "still proposing where we have a lower confidence"). A preference with nothing at stake is typed whatever its confidence
// (owner, 23 Dec 2026: "Yes, fill them in"; open-choice.js); one that agrees to messages stays proposed. Legal, demographic and own-words (written) questions keep their own rules: never touched here (12 Oct 2026: a floor here
// turned Lever's typed decline-to-answer into a proposal, which the demographic floor then dropped).
const KEPT_PROPOSED = ['legal', 'demographic', 'written', 'contact', 'preference', 'knockout'];
export function typeGuess(answer) {
  const guess = answer.use === 'propose' || answer.fact === 'none';
  if (!guess || answer.value === '' || ['legal', 'demographic', 'written'].includes(answer.category)) return answer;
  const kept = /^(https?:\/\/|www\.)\S+$/i.test(String(answer.value || '').trim()) || (!nothingAtStake(answer)
    && (KEPT_PROPOSED.includes(answer.category) || ['contact', 'home_location', 'links', 'salary'].includes(answer.fact) || answer.confidence === 'low'));
  return kept ? {...answer, use: 'propose'} : {...answer, use: 'fill', guess: true};
}
// A box is ticked only from a saved fact (16 Oct 2026): a lone checkbox is a statement the applicant agrees with, and a consent the AI read as an ordinary question (category "normal",
// fact "none") would otherwise be typed as a guess. Structure only: the field's type and the answer's own fact, no wording. A guess on a box stays a proposal the person confirms.
export const floorBoxGuess = (answer, type) => (type === 'checkbox' && answer.use === 'fill' && answer.fact === 'none' && answer.value !== '' && !['legal', 'demographic', 'written'].includes(answer.category)
  ? { ...answer, use: 'propose', guess: undefined } : answer);
// The identity floor (12 Oct 2026: with no profile sent, a plan-path model typed the signed-in account holder's country, city and surname into a test form).
// A contact answer (name, e-mail, phone, address) or one resting on the home location is typed only when its value is in what the ask was given (the
// profile, standard answers, CV facts, search settings, drafted kit): accents and case aside, every word of it, or the phone's last nine digits. Otherwise it
// came from somewhere else (an account, a guess): proposed, never typed. A value that follows from a given one in other words (a country for a given city)
// is proposed too: the applicant confirms it once. Guarded by app-core/test/identity-floor.test.js.
const plain = (text) => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const wordsOf = (text) => plain(text).split(/[^\p{L}\p{N}@.+_-]+/u).map((word) => word.replace(/^[.+_-]+|[.+_-]+$/g, '')).filter(Boolean);
// A yes/no about where they live holds no word of the home: it passes only when the second question found that the saved line states it (declared-facts.js settleDeclared, declares "stated"). options: the field's listed choices. A country chosen from them passes when it names the saved country in another language ("Suisse" for a saved
// "Switzerland", country-names.js): the form offers no wording of the applicant's own (owner, 17 Oct 2026, a choice a base fact answers is filled).
export function floorUngrounded(answer, given, { test = false, options = [] } = {}) {
  if (test || answer.use !== 'fill' || answer.value === '' || !(answer.category === 'contact' || ['contact', 'home_location'].includes(answer.fact))) return answer;
  const value = plain(answer.value), digits = value.replace(/\D/g, '');
  const phones = (plain(given).match(/\+?\d[\d\s()./-]{6,}\d/g) || []).map((phone) => phone.replace(/\D/g, '').slice(-9));
  const asPhone = digits.length >= 9 && digits.length >= value.replace(/[\s()+./-]/g, '').length;
  const words = new Set(wordsOf(given));
  const grounded = asPhone ? phones.includes(digits.slice(-9)) : wordsOf(value).every((word) => words.has(word));
  const chosen = !asPhone && Array.isArray(options) && options.includes(answer.value) && sameCountry(answer.value, given);
  return grounded || chosen || (answer.fact === 'home_location' && answer.declares === 'stated') ? answer : { ...answer, use: 'propose' };
}

// The link floor (13 Oct 2026, a careers form: a LinkedIn address typed into "Useful links (e.g. GitHub)"): a link the AI types must be backed by a saved link of the
// kind the field asks for. The saved link's own line (its label and address) has to share a word of four letters or more with the field's label, by shape: no site names,
// no list. Otherwise it is only proposed, and the applicant confirms it once (a wrong typed answer is worse than an empty one). Not a link, or already proposed: untouched.
const GENERIC = new Set(['link', 'links', 'url', 'urls', 'profile', 'page', 'your', 'useful', 'other', 'additional', 'https', 'http', 'www', 'com']);
const linkWords = (text) => wordsOf(text).filter((word) => word.length >= 4 && !GENERIC.has(word));
// Also backed (owner, 27 Oct 2026, Greenhouse "Website" with only GitHub saved: "'Website / Portfolio' gets the GitHub link, 'Personal website' stays empty"): the AI's own reading,
// link_box "work_page" (the box asks for a page showing the applicant's work and this saved link is one), for a link that is saved; "own_site" and the rest keep the word rule.
export const LINK_RULE = `link_box: for a link you type, what the box asks for. "work_page" only when the box asks for a page that shows the applicant's work (a portfolio, code, projects; e.g. "Website / Portfolio", "Links to your work") AND the saved link you give is such a page (a code host or portfolio, never a profile on a social or job network); "own_site" when it asks for the applicant's own personal website; "work_sample" when it asks for one particular piece of work made for this application (an exercise, a take-home assignment, a task or a sample the employer asks them to submit), even when it wants a link: a profile, portfolio or code page never answers it, so give value ""; "other" for any other link; "none" when the answer is no link and no such piece of work. Give a link only from what is saved.`;
export function floorLinkKind(answer, label, given, { test = false } = {}) {
  // Why (A110, 21 Dec 2026, seen live): a general profile link was typed into a required exercise submission box and nothing flagged it. The AI reads what the box asks for
  // (link_box, any language); code leaves such a box to the person and marks it held, so the page and Submit wait for them.
  if (!test && answer.link_box === 'work_sample') return { ...answer, value: '', use: 'propose', guess: undefined, fact: 'none', declares: 'held', category: 'knockout' };
  const value = String(answer.value || '').trim();
  if (test || answer.use !== 'fill' || !/^(https?:\/\/|www\.)\S+$/i.test(value)) return answer;
  const key = plain(value).replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/+$/, '');
  const lines = plain(given).split('\n').filter((line) => line.includes(key));
  if (answer.link_box === 'work_page' && lines.length) return answer;   // Why (#2201, owner): the AI judges the box (link_box), never a label word list; it read a work-page box and this saved link is one
  const wanted = new Set(linkWords(label));
  const backed = lines.some((line) => linkWords(line).some((word) => wanted.has(word)));
  return backed ? answer : { ...answer, use: 'propose' };
}

// The figure floor (17 Oct 2026, fill-quality measure: "How many years of experience do you have with AWS?" typed "4 years", the profile says 8 and no line says 4): a number the AI
// types into a text box must appear in what it was given (profile, answers, CV facts, search, kit) or in the question itself; otherwise it is only proposed and the applicant confirms it
// once (a wrong typed answer is worse than an empty one). By shape, no words: digit runs only. Left alone: contact and place answers (their own floor), a salary (the code converts it),
// a written answer (an outline or draft, marked), and any box that is not free text (a number, date or menu is checked by its own control).
const digitRuns = (text) => String(text || '').match(/\d+/g) || [];
export function floorInventedFigure(answer, label, given, type, { test = false } = {}) {
  if (test || answer.use !== 'fill' || answer.value === '' || answer.converted || answer.computed || answer.fact === 'salary') return answer;   // computed: a date the code counted (start-date.js)
  if (['written', 'legal', 'demographic', 'contact'].includes(answer.category) || ['contact', 'home_location', 'salary'].includes(answer.fact)) return answer;
  if (!['text', 'textarea'].includes(String(type || ''))) return answer;
  const known = new Set([...digitRuns(given), ...digitRuns(label)]);
  return digitRuns(answer.value).every((run) => known.has(run)) ? answer : { ...answer, use: 'propose' };
}

/** Keeps office commitments tied to an explicit saved stance and the employer's offered choices when present. */
export function floorOfficeCommitment(answer, options = []) {
  if (answer.category !== 'office_commitment') return answer;
  // Why (QA N13, 18 Dec 2026): a known home address is not an answer to a promise about attending an office.
  if (answer.fact !== 'office_commitment' || !answer.value || (options.length && !options.includes(answer.value))) {
    return { ...answer, value: '', use: 'propose', guess: undefined };
  }
  return { ...answer, category: 'knockout' };
}

/** Whether `text` names the recorded source `via`, accents and case aside; it may carry more words ("Example Board (job board)"). */
export function namesSource(text, via) {
  const source = plain(via).trim(), said = plain(text).trim();
  return !!source && !!said && (said.includes(source) || source.includes(said));
}

// A146 (22 Dec 2026): how the job was found is recorded by the search (the match's found_via, src/store.py public_source), so "how did you first hear about this job?" is answered from it and never asked or guessed.
// An answer to that question (first_heard, or resting on fact "job_source") is typed when the job has a recorded source and the value names it (accents and case aside; an option or a free-text word may carry more words, e.g. "Example Board (job board)").
// An option that says what kind of place it is ("Job board") is typed when the second reading agreed that it means the recorded source (24 Dec 2026); an option that names the source wins over it.
// With no recorded source, or none of the options naming it, a saved line may answer instead, only when the second reading agreed with it (`agreed`, knockout-check.js); A242 (23 Dec 2026).
// Otherwise it comes back empty and proposed, left to the person. It is never a personal-trait question (A242: a required one was left as "your own choice").
export function floorJobSource(answer, options = [], via = '') {
  if (answer.fact !== 'job_source' && answer.first_heard !== true) return answer;   // decided by the question (the AI's reading, first_heard), not by the fact it named
  const value = plain(answer.value).trim(), source = plain(via).trim(), same = (text) => namesSource(text, via);
  const offered = !options.length || options.includes(answer.value);
  const saved = answer.agreed === true && (options.length ? !options.some((option) => same(plain(option).trim())) : !source);   // a box of free words takes the recorded source when there is one
  const asked = ['demographic', 'preference'].includes(answer.category) ? { ...answer, category: 'normal' } : answer;
  return value && offered && (same(value) || saved) ? asked : { ...asked, value: '', use: 'propose', guess: undefined };
}
