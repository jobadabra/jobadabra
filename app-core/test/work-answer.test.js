import assert from 'node:assert/strict';
import { heldKinds } from '../src/declared-facts.js';
import { test } from 'node:test';
import { answerForm, handleExtension } from '../src/extension.js';
import { keptOnly, recheckKept, settleKept } from '../src/kept-recheck.js';
import { applyPermits, fromTable } from '../src/work-answer.js';

const EU = ['DE', 'FR', 'CH'];
const table = (status, nationality = []) => ({ nationality, rows: [{ codes: EU, status }, { codes: ['GB'], status: 'no, needs sponsorship' }] });
const ask = (asks, countries, searched = false) => ({ asks, countries, searched, yes: 'Yes', no: 'No' });

test('one table answers both directions of the question for every status', () => {
  const cases = [['yes, freely', false, true], ['yes, with a permit', true, true], ['yes, with a permit', false, null], ['no, needs sponsorship', true, false], ['', true, null]];
  for (const [status, searched, may] of cases) {
    assert.equal(fromTable(ask('work_right', ['DE'], searched), table(status)), may, `${status} searched ${searched}: may work`);
    assert.equal(fromTable(ask('sponsorship', ['DE'], searched), table(status)), may === null ? null : !may, `${status} searched ${searched}: needs sponsorship`);
  }
});

test('a London job and a Berlin job are each answered from their own country (A86)', () => {
  assert.equal(fromTable(ask('work_right', ['GB']), table('yes, freely')), false);
  assert.equal(fromTable(ask('work_right', ['DE']), table('yes, freely')), true);
});

test('several countries are answered only when they all agree; a country outside the table, no country and another kind of question are asked', () => {
  assert.equal(fromTable(ask('work_right', ['DE', 'FR']), table('yes, freely')), true);
  assert.equal(fromTable(ask('work_right', ['DE', 'GB']), table('yes, freely')), null);
  assert.equal(fromTable(ask('work_right', ['CA']), table('yes, freely')), null);
  assert.equal(fromTable(ask('work_right', ['CA']), table('yes, freely', ['CA'])), true, 'a citizen');
  assert.equal(fromTable(ask('work_right', []), table('yes, freely')), null);
  assert.equal(fromTable(ask('other', ['DE']), table('yes, freely')), null);
});

const radio = { field: 'q', label: 'Do you need sponsorship?', type: 'radio', options: ['Ja', 'Nein'] };
const guess = { field: 'q', value: 'Ja', category: 'normal', use: 'fill', fact: 'sponsorship' };
const read = { field: 'q', asks: 'sponsorship', countries: ['DE'], searched: true, yes: 'Ja', no: 'Nein' };

test('the AI answer never stands: the table replaces it, and with no reading or no row the person is asked', () => {
  const done = applyPermits([guess], [read], [radio], table('yes, freely'));
  assert.equal(done.answers[0].value, 'Nein');
  assert.equal(done.answers[0].use, 'fill');
  assert.deepEqual(done.counts, { answered: 1, asked: 0 });
  for (const [reads, held] of [[[], table('yes, freely')], [[read], undefined], [[{ ...read, no: 'Nope' }], table('yes, freely')]]) {
    const left = applyPermits([guess], reads, [radio], held).answers[0];
    assert.notEqual(left.use, 'fill');
    assert.equal(left.value, '');
  }
});

test('an answer the person gave for this job stays, and other fields are not touched', () => {
  assert.equal(applyPermits([guess], [read], [radio], table('yes, freely'), { mine: [radio.label] }).answers[0], guess);
  const other = { field: 'n', value: '3', fact: 'notice_period', use: 'fill' };
  assert.deepEqual(applyPermits([other], [], [{ field: 'n' }], table('yes, freely')), { answers: [other], counts: null, unknown: [] });
});

const LABEL = 'Are you legally authorized to work in the location of the role?';
const asked = { field: 'q', label: LABEL, type: 'radio', options: ['Yes', 'No'], required: true };
const said = { field: 'q', note: '', value: 'No', confidence: 'high', category: 'knockout', use: 'fill', fact: 'work_permit', link_box: 'none', declares: 'none', source: '' };
const client = (countries) => ({ messages: { create: async () => ({ stop_reason: 'end_turn', usage: { billing: 'subscription' }, content: [{ type: 'text', text: JSON.stringify({ eligible: true, eligibility_note: '', pay_asks: [], start_asks: [],
  permit_asks: [{ field: 'q', asks: 'work_right', countries, searched: false, yes: 'Yes', no: 'No' }], answers: [said] }) }] }) } });
const env = (held) => ({ PROFILE_TEXT: '- Are you legally authorized to work in the location of the role?: No', ANSWERS_TEXT: '', CV_FACTS_TEXT: '', WORK_TABLE: Promise.resolve(held), store: { findJob: async () => null, kit: async () => null } });

test('a saved line that once answered another job changes nothing: the job\'s own country is read from the table (A86)', async () => {
  for (const [countries, value] of [[['DE'], 'Yes'], [['GB'], 'No']]) {
    const out = await answerForm(env(table('yes, freely')), { url: 'https://forms.example.test/a', fields: [asked] }, client(countries));
    assert.deepEqual([out.answers[0].value, out.answers[0].use], [value, 'fill'], countries[0]);
  }
  const unknown = await answerForm(env(table('yes, freely')), { url: 'https://forms.example.test/a', fields: [asked] }, client(['CA']));
  assert.deepEqual([unknown.answers[0].value, unknown.answers[0].use], ['', 'kind'], 'a country the table does not hold is asked');
});

test('a country the table has no word on is named once for the app to ask; a permit it cannot use, a zone and several countries are not', () => {
  const ca = { ...read, countries: ['CA'] };
  assert.deepEqual(applyPermits([guess], [ca], [radio], table('yes, freely')).unknown, ['CA']);
  for (const other of [read, { ...read, countries: ['CA', 'DE'] }, { ...read, searched: false }]) assert.deepEqual(applyPermits([guess], [other], [radio], table('yes, with a permit')).unknown, []);
});

test('a permit answer kept from before is worked out again, without its old value; the person\'s own is not touched', () => {
  const old = { field: 'q', value: 'No', use: 'fill', fact: 'work_permit', declares: 'settled' };
  const again = recheckKept({ answers: [old], rest: [] }, [asked], true);
  assert.deepEqual([again.answers, again.rest], [[], [asked]]);
  const fresh = { field: 'q', value: 'Yes', use: 'fill', fact: 'work_permit', computed: 'work_table', declares: 'settled' };
  assert.deepEqual(settleKept(again, [fresh]).answers, [fresh]);
  assert.equal(recheckKept({ answers: [old], rest: [] }, [asked], false).answers[0].use, 'propose', 'no AI: shown, never typed');
  for (const kept of [{ ...old, mine: true }, fresh]) assert.deepEqual(recheckKept({ answers: [kept], rest: [] }, [asked], true).answers.map((a) => a.value), [kept.value]);
});

test('a tick or a line that certifies stays the person\'s, whatever the table says; a choice called legal is answered from the table (Codex review on #5098)', () => {
  const tick = { field: 'q', label: 'I certify that I may work there', type: 'checkbox' };
  for (const category of ['legal', 'consent']) {
    const kept = { ...guess, value: 'checked', category };
    assert.equal(applyPermits([kept], [{ ...read, asks: 'work_right' }], [tick], table('yes, freely')).answers[0], kept);
  }
  assert.equal(applyPermits([{ ...guess, category: 'legal' }], [read], [radio], table('yes, freely')).answers[0].value, 'Nein');
});

test('a permit answer read back from a page carries no fact: the app\'s mark has it worked out again', () => {
  const old = { field: 'q', value: 'No', use: 'fill', fact: 'none', declares: 'none', permit: true, recheck: 'k' };
  const again = recheckKept({ answers: [old], rest: [] }, [asked], true);
  assert.deepEqual([again.answers, again.rest], [[], [asked]], 'asked without its old value');
  const fresh = { field: 'q', value: 'Yes', use: 'fill', fact: 'work_permit', computed: 'work_table', declares: 'settled' };
  assert.deepEqual(settleKept(again, [fresh]).checked.map((each) => each.answer), [fresh]);
  const off = recheckKept({ answers: [old], rest: [] }, [asked], false).answers[0];
  assert.deepEqual([off.use, off.permit], ['propose', undefined], 'no AI: shown, never typed; the mark never reaches the page');
  const failed = keptOnly(again, again.rest).answers[0];
  assert.deepEqual([failed.use, failed.permit], ['propose', undefined], 'a failed check never types the old answer back');
});

test('a permit question left to the person says why, in fixed words (A101)', () => {
  const why = (reads, held = table('yes, freely')) => applyPermits([guess], reads, [radio], held).counts.why;
  assert.deepEqual(why([]), { noReading: 1 });
  assert.deepEqual(why([{ ...read, asks: 'other' }]), { other: 1 });
  assert.deepEqual(why([{ ...read, countries: [] }]), { noCountry: 1 });
  assert.deepEqual(why([{ ...read, countries: ['CA'] }]), { table: 1 });
  assert.deepEqual(why([{ ...read, no: 'Nope' }]), { words: 1 });
  assert.deepEqual(applyPermits([guess], [read], [{ ...radio, type: 'checkbox' }], table('yes, freely')).counts.why, { noTick: 1 });
  assert.equal(applyPermits([guess], [read], [radio], table('yes, freely')).counts.why, undefined);
});

// A157, 22 Dec 2026 (Nebius, met live on 0.9.89): the posting lists Amsterdam, London and Zurich; the person chose Zurich in the form's Location and holds a Swiss B permit.
// The extension sends the questions the form already answers (filled_fields, extension/filled-context.js); the reading takes the chosen place's country, and the table answers No.
// What asserted the opposite before: the 3-country case below stayed the person's, because the answer call never saw the chosen Location.
const SWISS = { nationality: [], rows: [{ codes: ['CH'], status: 'yes, with a permit' }, { codes: ['NL', 'GB'], status: 'no, needs sponsorship' }] };
const SPONSOR = { field: 's', label: 'If hired, will you require immigration assistance or employer sponsorship?', type: 'select', options: ['Yes', 'No'], required: true };
async function nebius(filled) {
  const prompts = [];
  const aiClient = { messages: { create: async (request) => {
    const text = request.messages[0].content;
    prompts.push(text);
    const countries = /<filled_fields>[^<]*Zürich, Zurich, Switzerland/.test(text) ? ['CH'] : ['NL', 'GB', 'CH'];   // the stand-in reads the place as the rule asks; the real reading is a prompt case
    return { stop_reason: 'end_turn', usage: { billing: 'subscription' }, content: [{ type: 'text', text: JSON.stringify({ eligible: true, eligibility_note: '', pay_asks: [], start_asks: [],
      permit_asks: [{ field: 's', asks: 'sponsorship', countries, searched: true, yes: 'Yes', no: 'No' }], answers: [{ ...said, field: 's', value: '', use: 'propose', confidence: 'low' }] }) }] };
  } } };
  const body = { url: 'https://jobs.example.test/apply/1', fields: [SPONSOR], page_text: 'Offices: Amsterdam, London, Zurich', ...(filled ? { filled_fields: filled } : {}) };
  const response = await handleExtension(new Request('http://127.0.0.1/extension/answer', { method: 'POST', headers: { Authorization: 'Bearer fictional', 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    { ...env(SWISS), EXTENSION_TOKEN: 'fictional', aiClient });
  return { out: await response.json(), prompts };
}

test('a posting in three countries, applied to for Zurich with a Swiss B permit: the chosen Location reaches the reading, and the table answers No', async () => {
  const zurich = await nebius([{ field: 'location', label: 'Location', value: 'Zürich, Zurich, Switzerland' }]);
  assert.match(zurich.prompts[0], /<filled_fields>\n.*\n\[\{"field":"location","label":"Location","value":"Zürich, Zurich, Switzerland"\}\]\n<\/filled_fields>/);
  assert.deepEqual([zurich.out.answers[0].value, zurich.out.answers[0].use], ['No', 'fill']);
  const none = await nebius(null);
  assert.doesNotMatch(none.prompts[0], /<filled_fields>/, 'nothing filled, no block');
  assert.equal(none.out.answers[0].use === 'fill' && none.out.answers[0].value, false, 'the three countries disagree: the person is asked');
  assert.equal(fromTable(ask('sponsorship', ['CH'], true), SWISS), false);
});

test('filled_fields from the page are kept only as plain short rows', async () => {
  const { filledOf } = await import('../src/filled-fields.js');
  assert.deepEqual(filledOf([{ field: 'location', label: 'Location', value: ' Zürich ' }, { field: 'x', label: 'X', value: 'y'.repeat(81) }, { field: '', value: 'a' }, { field: 'n', value: 3 }, 'junk']),
    [{ field: 'location', label: 'Location', value: 'Zürich' }]);
  assert.deepEqual(filledOf('nope'), []);
});

// A157 part 3, 22 Dec 2026 (met live on 0.9.93): the Nebius Location was still unanswered, so the reading took all three countries of the job and the question was held.
test('a held permit question names the form field it waits for, and the log keeps the country codes', () => {
  const swiss = table('yes, with a permit'), three = { ...read, countries: ['nl', 'GB', 'CH'], searched: false, waits_on: 'location' };
  const done = applyPermits([guess], [three], [radio], swiss, { waitable: ['location'] });
  assert.equal(done.answers[0].value, '');
  assert.equal(done.answers[0].waits_on, 'location');
  assert.deepEqual(done.counts.countries, ['NL', 'GB', 'CH']);
  assert.equal(applyPermits([guess], [{ ...three, waits_on: 'made-up' }], [radio], swiss, { waitable: ['location'] }).answers[0].waits_on, undefined, 'a field the form does not have is not waited for');
});

test('Location still unanswered: the reading sees it, and the held question comes back naming it', async () => {
  const prompts = [], aiClient = { messages: { create: async (request) => {
    prompts.push(request.messages[0].content);
    return { stop_reason: 'end_turn', usage: { billing: 'subscription' }, content: [{ type: 'text', text: JSON.stringify({ eligible: true, eligibility_note: '', pay_asks: [], start_asks: [],
      permit_asks: [{ field: 's', asks: 'sponsorship', countries: ['NL', 'GB', 'CH'], searched: false, waits_on: 'location', yes: 'Yes', no: 'No' }], answers: [{ ...said, field: 's', value: '', use: 'propose', confidence: 'low' }] }) }] };
  } } };
  const body = { url: 'https://jobs.example.test/apply/1', fields: [SPONSOR], page_text: '', unanswered_fields: [{ field: 'location', label: 'Location' }, 'junk'] };
  const response = await handleExtension(new Request('http://127.0.0.1/extension/answer', { method: 'POST', headers: { Authorization: 'Bearer fictional', 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    { ...env(SWISS), EXTENSION_TOKEN: 'fictional', aiClient });
  const out = await response.json();
  assert.match(prompts[0], /<unanswered_fields>\n.*\n\[\{"field":"location","label":"Location"\}\]\n<\/unanswered_fields>/);
  const held = out.answers.find((a) => a.field === 's');
  assert.deepEqual([held?.value, held?.use, held?.waits_on], ['', 'kind', 'location']);
});

// A207, 22 Dec 2026 (met live on 0.9.97): Nebius's Location asks "Select your city", the person's own. A home city says nothing about where the role is, so it never decides a permit answer.
test('the rule takes a chosen place only when the form asks where the role is, never where the person lives', async () => {
  const { PERMIT_RULE } = await import('../src/work-answer.js');
  assert.match(PERMIT_RULE, /a question about where the applicant lives now[^.]*never counts/);
  assert.match(PERMIT_RULE, /waits_on:[^.]*for this role/);
});

// A241 (23 Dec 2026): "Are you authorized to work in the country you currently reside in?" was left asked with the home and the table both saved: the rule gave no country for it.
test('A241: the rule reads the country lived in from the saved home address; a residence question names it', async () => {
  const { PERMIT_RULE } = await import('../src/work-answer.js');
  assert.match(PERMIT_RULE, /country the applicant lives in now[^]*home address <profile> states, named true; \[\] when it states none/);
});

// A207, 22 Dec 2026: the card said "no answer in the kit, Profile or your details" though the person's rows were all saved: they just differ between the job's countries.
test('a question held because the countries disagree says so; a missing row or one country does not', () => {
  const swiss = table('yes, freely'), ask3 = (countries, named = false) => applyPermits([guess], [{ ...read, countries, named }], [radio], swiss).answers[0];
  assert.equal(ask3(['DE', 'GB']).differs, true);
  assert.equal(ask3(['DE', 'GB'], true).differs, undefined, 'the question names the countries itself: the job does not list them');
  assert.equal(ask3(['DE', 'BR']).differs, undefined, 'a country with no row is missing, not different');
  assert.equal(ask3(['BR']).differs, undefined);
  assert.equal(heldKinds([ask3(['DE', 'GB'])], new Set(['q']))[0].differs, true, 'the flag reaches the page');
});

// Owner, 23 Dec 2026: "Is your citizenship one of these?" is a saved fact read correctly: the code answers it from the person's nationality, never the AI.
const listed = (countries) => ({ asks: 'citizen_of', countries, named: true, searched: false, yes: 'Yes', no: 'No' });

test('citizenship of a listed country is read from the saved nationality: yes, no, or asked', () => {
  assert.equal(fromTable(listed(['CU', 'IR']), table('yes, freely', ['FR'])), false);
  assert.equal(fromTable(listed(['FR', 'IR']), table('yes, freely', ['FR'])), true);
  assert.equal(fromTable(listed(['FR']), table('yes, freely', ['fr'.toUpperCase(), 'CH'])), null, 'one citizenship in the list and one not: "most recent" is theirs to say');
  assert.equal(fromTable(listed(['CU']), table('yes, freely', [])), null, 'no saved nationality: asked');
  assert.equal(fromTable(listed([]), table('yes, freely', ['FR'])), null);
});

test('the table types the citizenship answer in the form words, and says nothing about a country it has no row for', () => {
  const q = { field: 'q', label: 'Are you NOT a citizen of any of these countries?', type: 'radio', options: ['I am', 'I am not'] };
  const ai = { field: 'q', value: 'I am not', category: 'knockout', use: 'propose', fact: 'none' };
  const done = applyPermits([ai], [{ field: 'q', ...listed(['CU', 'IR']), yes: 'I am', no: 'I am not' }], [q], table('yes, freely', ['FR']));
  assert.deepEqual([done.answers[0].value, done.answers[0].use, done.answers[0].computed, done.unknown], ['I am not', 'fill', 'work_table', []]);
  const asked = applyPermits([ai], [{ field: 'q', ...listed(['CU']), yes: 'I am', no: 'I am not' }], [q], table('yes, freely'));
  assert.deepEqual([asked.answers[0].value, asked.answers[0].declares, asked.unknown], ['', 'held', []]);
});
