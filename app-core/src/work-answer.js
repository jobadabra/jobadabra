// A work-permit or sponsorship question is answered by the code from the person's one table (Nationality and the Work eligibility zones), never by the AI from their saved text
// (owner, 21 Dec 2026: "every user should have this set in his profile. Based on this data, every job, every question around the work permit should be clearly answered").
// The AI only reads the question: which way it asks, about which countries, and which of the form's words mean yes and no (PERMIT_RULE). The same table gives the same answer on every
// job and in every mode. What the table cannot say is asked of the person, never guessed. The app builds the table (desktop/lib/work-table.js). Guarded by app-core/test/work-answer.test.js.
import { held } from './declared-facts.js';
import { fingerprint } from './kept-open.js';

/** The answer call's permit_asks (extension.js ANSWER_SCHEMA): one per work-right or sponsorship question of the form. */
export const PERMIT_ASKS_SCHEMA = {
  type: 'array',
  items: { type: 'object', additionalProperties: false, required: ['field', 'asks', 'countries', 'named', 'searched', 'waits_on', 'yes', 'no'],
    properties: { field: { type: 'string' }, asks: { type: 'string', enum: ['work_right', 'sponsorship', 'citizen_of', 'other'] }, countries: { type: 'array', items: { type: 'string' } }, named: { type: 'boolean' }, searched: { type: 'boolean' }, waits_on: { type: 'string' }, yes: { type: 'string' }, no: { type: 'string' } } },
};
export const PERMIT_RULE = `permit_asks: list every field that asks about the right to work or a visa, or whether the applicant is a citizen of countries it lists, in any language; only read the question, the code answers it. asks: "work_right" when yes means the applicant may work there (authorised, eligible, holds a work permit), "sponsorship" when yes means they need an employer's sponsorship or visa, "citizen_of" when yes means the applicant is a citizen or national of one of the countries the question lists (never residency and never the right to work; for a question worded in the negative, yes still means they are such a citizen), "other" for anything else about it (which permit, which citizenship, residency, a question mixing them). countries: the ISO 3166 alpha-2 codes of the countries the question is about (a city or region counts for its country); when it names none, the country of the office or job location the applicant chose on this form for this role (in <filled_fields>; a question about where the applicant lives now, such as their city or country of residence, never counts: it says nothing about where the job is), else those of the job's own place; [] when neither says. A question about the country the applicant lives in now ("where you reside", "your current location", "country of residence", in any words) is about that country, never the job's: countries = the country of the home address <profile> states, named true; [] when it states none. named: true when the question itself names those countries or that region, false when they come from the chosen place or the job. waits_on: when the question names no country and this form asks which office or location the applicant wants for this role, never where they live, and nothing answers that question yet, that question's field id; else "". A region such as the EU is every member country. searched: true only when every one of those countries is a country of the places in <search_preferences>. yes and no: the listed option that means yes and the one that means no, copied exactly; "Yes" and "No" in the form's language for a text box.`;

const FREELY = 'yes, freely', PERMIT = 'yes, with a permit', NEEDS = 'no, needs sponsorship';

/** What one country's row says: 'may' | 'needs' | '' (the table cannot say). A permit counts only in the countries the person searches in (owner, 12 Nov 2026: a Swiss permit gives no right to work in Germany). */
function rightIn(code, table, searched) {
  const row = (table?.rows || []).find((each) => (each.codes || []).includes(code));
  const status = row?.status || ((table?.nationality || []).includes(code) ? FREELY : '');
  if (status === FREELY || (status === PERMIT && searched)) return 'may';
  return status === NEEDS ? 'needs' : '';
}

/** The job's countries (never ones the question names itself) each have a word in the table and not the same one: the answer depends on which of them the role is in. */
function differ({ countries, named, searched } = {}, table) {
  if (named !== false) return false;   // the reason's words say the job lists them: unknown keeps the plain reason
  const rights = new Set((countries || []).map((code) => rightIn(String(code).trim().toUpperCase(), table, searched === true)));
  return rights.size > 1 && !rights.has('');
}

/** Whether the saved nationality is one of `codes`; null with none saved, or with one citizenship in the list and one outside it ("your most recent" is theirs to say). */
function citizenOf(codes, table) {
  const mine = table?.nationality || [], among = mine.filter((code) => codes.includes(code)).length;
  if (!codes.length || !mine.length || (among && among < mine.length)) return null;
  return among > 0;
}

/** Yes (true), No (false) or null when the table cannot say, the question is not one of the two, or its countries do not all agree. */
export function fromTable({ asks, countries, searched } = {}, table) {
  const codes = Array.isArray(countries) ? countries.map((each) => String(each).trim().toUpperCase()) : [];
  if (asks === 'citizen_of') return citizenOf(codes, table);
  if (!['work_right', 'sponsorship'].includes(asks) || !codes.length) return null;
  const rights = new Set(codes.map((code) => rightIn(code, table, searched === true)));
  if (rights.size !== 1 || rights.has('')) return null;
  return rights.has('may') === (asks === 'work_right');
}

const plain = (text) => String(text || '').trim().toLowerCase();
/** The words to put in the field for this yes or no; '' when the reading's words are not the field's own. */
function wordsFor(yes, read, field) {
  const said = String((yes ? read.yes : read.no) || '').trim();
  if (!said || plain(read.yes) === plain(read.no)) return '';
  if (field?.type === 'checkbox') return yes ? 'checked' : '';
  const options = Array.isArray(field?.options) ? field.options.map(String) : [];
  return options.length ? options.find((option) => plain(option) === plain(said)) || '' : said;
}

// How the AI read one question, as a restart needs it; none for a question that waits on another answer of the form, which a restart may change.
const readingOf = (read, search) => (!read || !PERMIT_FACT[read.asks] || read.waits_on ? {} : { permit_read: { asks: read.asks, countries: read.countries, named: read.named, searched: read.searched, yes: read.yes, no: read.no, search: fingerprint(search) } });
/** The person's search settings as the answer call gets them. */
export const searchText = async (env) => String((await Promise.resolve(env.SEARCH_TEXT).catch(() => '')) || '').slice(0, 4000);

const FACTS = ['work_permit', 'sponsorship'];
const PERMIT_FACT = { work_right: 'work_permit', sponsorship: 'sponsorship', citizen_of: 'work_permit' };
// Why a permit question was left to the person, as fixed words for the log and counts (A101, 21 Dec 2026: a Berlin question was held and nothing said why).
const whyAsked = (read, yes, type) => (!read ? 'noReading' : !['work_right', 'sponsorship', 'citizen_of'].includes(read.asks) ? 'other' : !read.countries?.length ? 'noCountry' : yes === null ? 'table' : !yes && type === 'checkbox' ? 'noTick' : 'words');   // noTick: the table says no, so the box stays empty
// A tick or a typed line that certifies or agrees is the person's own statement, whatever it says about a permit: a known right to work is no leave to sign for them (Codex review on #5098).
// A choice among options is a question like any other, and the table answers it.
const attests = (a, type) => ['legal', 'consent'].includes(a.category) && !['select', 'radio', 'combobox'].includes(type);
/**
 * `answers` with every right-to-work question answered from the table. A question the first reading calls one but did not read, or the table cannot answer, is the person's (never the AI's own answer).
 * An answer the person gave for this very job (`mine`: their lines) stays.
 * Each such answer keeps how its question was read (`permit_read`), for settledAgain; `search`: the person's search settings that reading rests on.
 * -> {answers, counts: {answered, asked} or null when the form has none, unknown: the country codes of the questions the table had no word on}.
 */
export function applyPermits(answers, reads, fields, table, { mine = [], waitable = [], search = '' } = {}) {
  const byField = new Map((Array.isArray(reads) ? reads : []).map((read) => [read?.field, read])), fieldOf = new Map(fields.map((f) => [f.field, f]));
  const own = new Set(mine.map(plain)), counts = { answered: 0, asked: 0 }, unknown = new Set(), places = new Set(waitable);
  const out = answers.map((a) => {
    const read = byField.get(a.field), field = fieldOf.get(a.field);
    if ((!read && !FACTS.includes(a.fact)) || own.has(plain(field?.label)) || attests(a, field?.type)) return a;
    const yes = read ? fromTable(read, table) : null, value = yes === null ? '' : wordsFor(yes, read, field);
    counts[value ? 'answered' : 'asked'] += 1;
    const how = readingOf(read, search), why = value ? '' : whyAsked(read, yes, field?.type);
    if (why) { counts.why = { ...counts.why, [why]: (counts.why?.[why] || 0) + 1 }; }
    if (!value && ['work_right', 'sponsorship'].includes(read?.asks) && read.countries?.length === 1) {
      const code = String(read.countries[0]).trim().toUpperCase();
      if (!rightIn(code, table, true)) unknown.add(code);
    }
    if (!value) {
      for (const code of read?.countries || []) counts.countries = [...new Set([...(counts.countries || []), String(code).trim().toUpperCase().slice(0, 2)])].slice(0, 30);
      return { ...held(a, field?.type), ...how, ...(why === 'table' && differ(read, table) ? { differs: true } : {}), ...(places.has(read?.waits_on) ? { waits_on: read.waits_on } : {}) };
    }
    return { ...a, value, category: 'knockout', use: 'fill', fact: PERMIT_FACT[read.asks], confidence: 'high', computed: 'work_table', declares: 'settled', guess: undefined, ...how };
  });
  return { answers: out, counts: counts.answered + counts.asked ? counts : null, unknown: [...unknown] };
}

/**
 * A restored form's right-to-work questions answered again without the AI: how each was read is kept (`permit_read`, desktop/lib/kept-questions.js), and the answer comes from the person's table as it is now.
 * Why (owner, 23 Dec 2026, met live at an update): the page gives back a "Yes" that no longer says the table gave it, so every reopened form asked the AI the question again.
 * Invariants: only the reading is reused, never the old answer; other search settings (a permit counts only where the person searches), a table with no word on that country, a field the person emptied or their own answer: left as before (asked).
 * `known`: {answers, rest, open} (env.nightAnswers). -> known with them settled, `tabled`: the open ones answered now.
 */
export async function settledAgain(env, known, fields, url) {
  const kept = known.answers.filter((a) => a.permit === true && !a.mine && a.permit_read), open = (known.open || []).filter((each) => each.answer?.permit_read && !each.answer.mine && !each.emptied);
  if (!kept.length && !open.length) return known;
  const [table, search] = [await env.WORK_TABLE, await searchText(env)], now = new Map();
  for (const { computed, permit, ...a } of [...kept, ...open.map((each) => ({ ...each.answer, field: each.field }))]) {
    const { search: was, ...read } = a.permit_read, field = fields.find((each) => each.field === a.field);
    if (!field || was !== fingerprint(search)) continue;
    const [said] = applyPermits([a], [{ ...read, field: a.field }], [field], table, { search }).answers;
    if (said.computed === 'work_table') now.set(a.field, { ...said, recheck: undefined, stated: true });
  }
  const done = (list) => list.filter((each) => now.has(each.field)), checked = done(kept).map((a) => ({ field: a.field, key: a.recheck, answer: now.get(a.field) }));
  if (checked.length) await env.onKeptChecked?.(url, checked);
  for (const { field, label, facts } of done(open)) await env.onAsked?.(url, { asked: [{ field, label, answer: now.get(field) }], facts });
  return { ...known, answers: [...known.answers.map((a) => now.get(a.field) || a), ...done(open).map((each) => now.get(each.field))], rest: known.rest.filter((f) => !now.has(f.field)), open: known.open?.filter((each) => !now.has(each.field)), tabled: done(open).map((each) => each.field) };
}
