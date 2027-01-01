// A dropdown with many choices reaches the answer call whole, from the app's route and from a server run alike.
// Why (31 Dec 2026, met in a recorded run): both cut a list at 60, so a country list ended at Denmark: the person's own country was never shown to the AI, and whether it was typed depended on a guess.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { answerRoute } from '../src/answer-route.js';
import { createAnswerer } from '../../desktop/ready-fill/night-ai.mjs';
import { menuChoiceAnswer } from '../../desktop/ready-fill/menu-choice.mjs';
import { loadJsdom, openPage } from './helpers/page.js';

const JSDOM = await loadJsdom();

const COUNTRIES = 'Afghanistan,Albania,Algeria,Andorra,Angola,Antigua and Barbuda,Argentina,Armenia,Australia,Austria,Azerbaijan,Bahamas,Bahrain,Bangladesh,Barbados,Belarus,Belgium,Belize,Benin,Bhutan,Bolivia,Bosnia and Herzegovina,Botswana,Brazil,Brunei,Bulgaria,Burkina Faso,Burundi,Cabo Verde,Cambodia,Cameroon,Canada,Central African Republic,Chad,Chile,China,Colombia,Comoros,Congo (Brazzaville),Congo (Kinshasa),Costa Rica,Croatia,Cuba,Cyprus,Czechia,Denmark,Djibouti,Dominica,Dominican Republic,Ecuador,Egypt,El Salvador,Equatorial Guinea,Eritrea,Estonia,Eswatini,Ethiopia,Fiji,Finland,France,Gabon,Gambia,Georgia,Germany,Ghana,Greece,Grenada,Guatemala,Guinea,Guinea-Bissau,Guyana,Haiti,Honduras,Hungary,Iceland,India,Indonesia,Iran,Iraq,Ireland,Israel,Italy,Jamaica,Japan,Jordan,Kazakhstan,Kenya,Kiribati,Kuwait,Kyrgyzstan,Laos,Latvia,Lebanon,Lesotho,Liberia,Libya,Liechtenstein,Lithuania,Luxembourg,Madagascar,Malawi,Malaysia,Maldives,Mali,Malta,Mexico,Moldova,Monaco,Mongolia,Montenegro,Morocco,Mozambique,Myanmar,Namibia,Nauru,Nepal,Netherlands,New Zealand,Nicaragua,Niger,Nigeria,North Macedonia,Norway,Oman,Pakistan,Panama,Paraguay,Peru,Philippines,Poland,Portugal,Qatar,Romania,Rwanda,Samoa,Senegal,Serbia,Seychelles,Sierra Leone,Singapore,Slovakia,Slovenia,Somalia,South Africa,Spain,Sri Lanka,Sudan,Suriname,Sweden,Switzerland,Syria,Taiwan,Tajikistan,Tanzania,Thailand,Togo,Tonga,Tunisia,Turkey,Uganda,Ukraine,United Arab Emirates,United Kingdom,United States,Uruguay,Uzbekistan,Vanuatu,Venezuela,Vietnam,Yemen,Zambia,Zimbabwe'.split(',');
const field = (options) => ({ field: 'country', label: 'What is your location?', type: 'select', required: true, options });

async function fromTheApp(fields) {
  let asked;
  await answerRoute({}, { url: 'https://jobs.example.test/1', fields }, { answerForm: async (_, ask) => { asked = ask.fields; return { answers: [], eligible: true, usd: 0 }; },
    answerContext: async () => ({}), json: (said) => said, clientFor: () => ({}) });
  return asked[0];
}
async function fromAServerRun(fields) {
  let asked;
  const answer = createAnswerer({ batch: { facts: { profile: 'p' }, jobs: [] }, site: 'https://site.example.test', token: 't', answerForm: async (_, ask) => { asked = ask.fields; return { answers: [] }; } });
  await answer({ url: 'https://jobs.example.test/1', fields });
  return asked[0];
}

for (const [where, ask] of [['the app', fromTheApp], ['a server run', fromAServerRun]]) {
  test(`${where}: a whole country list reaches the answer call, the last and the look-alike names included`, async () => {
    assert.ok(COUNTRIES.indexOf("Guinea") > 59, "the names under test sit past the old cut");
    const got = await ask([field(COUNTRIES)]);
    assert.deepEqual(got.options, COUNTRIES);
    for (const name of ['Zimbabwe', 'Switzerland', 'Niger', 'Nigeria', 'Guinea', 'Guinea-Bissau', 'Equatorial Guinea', 'Congo (Brazzaville)', 'Congo (Kinshasa)']) assert.ok(got.options.includes(name), name);
    assert.equal(got.options_note, undefined, 'a whole list says nothing more');
    assert.ok(!got.options.includes('Atlantis'), 'nothing is added to the form\'s own choices');
  });
  test(`${where}: a list past the limit tells the AI how many are missing and not to take a near one`, async () => {
    const got = await ask([field(Array.from({ length: 1000 }, (_, i) => `City ${i}`))]);
    assert.equal(got.options.length, 300);
    assert.match(got.options_note, /^700 more choices are not shown: .*give no answer, never the nearest one$/);
  });
}

// The two ways round the answer call that kept their own 60: what the panel's report sends for a proposal's choices, and the pick of a menu's choice in a server run.
test('the panel reports every choice of a proposal and of an empty choice field', { skip: !JSDOM }, () => {
  const window = openPage(JSDOM, '');
  window.eval(fs.readFileSync(new URL('../../extension/page/review-payload.js', import.meta.url), 'utf8'));
  const list = [{ label: 'Country', required: true, filled: false, suggested: 'Zimbabwe', options: JSON.stringify(COUNTRIES), choices: COUNTRIES, el: null }];
  const sent = window.__jobadabraReviewPayload({ list, left: 1, total: 1 }, [], { agree: /agree/i, find: () => null });
  assert.equal(sent.proposals[0].options.length, COUNTRIES.length);
  assert.equal(sent.choices[0].options.length, COUNTRIES.length);
});

test('a menu pick in a server run sees the whole menu', async () => {
  const client = { messages: { create: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ choice: 'Zimbabwe', agreement: false }) }] }) } };
  const answer = menuChoiceAnswer(client, {}, () => {});
  assert.equal((await answer({ label: 'Country', value: 'Zimbabwe', options: COUNTRIES })).choice, 'Zimbabwe');
});
