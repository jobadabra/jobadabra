// A form's drafts are checked beside the fill: every other answer comes at once, the drafts in a second reply, and one nobody could check is only offered.
// Guard: privacy — an unchecked draft typed into a form says more of the person than they saved (owner, 24 Dec 2026: "Yes, for every form").
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerForm, answerContext, handleExtension } from '../src/extension.js';
import { answerRoute } from '../src/answer-route.js';
import { claimsOf } from '../src/drafts-beside.js';

const LINE = 'Kubernetes: used at Northwind Labs for about one year', DRAFT = 'I ran Kubernetes at Northwind Labs for about one year.', URL = 'https://jobs.example.test/1';
const fields = [{ field: 'k', label: 'Describe your experience with Kubernetes.', type: 'textarea', required: true }, { field: 'city', label: 'City', type: 'text' }];
const said = (value) => ({ stop_reason: 'end_turn', usage: { input_tokens: 1000, output_tokens: 100 }, content: [{ type: 'text', text: JSON.stringify(value) }] });
const supported = { drafts: [{ id: 0, claims: [{ claim: 'one year', line: LINE, says: 'supported' }], missing: [], honest: '', honest_lines: [] }] };
// `check`: what the second reading does.
const world = (check) => {
  const calls = [], log = [], asked = [];
  const client = { messages: { create: async (args) => {
    if (args.output_config.format.schema.properties.drafts) { calls.push('check'); return check(args); }
    calls.push('answers');
    return said({ eligible: true, eligibility_note: '', answers: [{ field: 'k', value: DRAFT, confidence: 'high', note: '', category: 'written', use: 'fill' }, { field: 'city', value: 'Lisbon', confidence: 'high', note: '', category: 'contact', use: 'fill' }] });
  } } };
  const env = { PROFILE_TEXT: 'Lives in Lisbon', ANSWERS_TEXT: `## Experience\n- ${LINE}`, onDrafts: (each) => { log.push(each); }, onAsked: (url, each) => { asked.push(...each.asked.map((a) => a.field)); } };
  const ask = async (body) => answerRoute(env, { url: URL, ...body }, { answerForm, answerContext, price: { input: 2, output: 10 }, model: 'claude-sonnet-5-5', json: (value, status = 200) => ({ value, status }), clientFor: () => client });
  return { ask, calls, log, asked, env, client };
};
const of = (reply, field) => reply.value.answers.find((a) => a.field === field);

test('the other answers do not wait for the check; the draft comes typed in the second reply, once', async () => {
  let end; const held = new Promise((done) => { end = done; }), { ask, calls, log, asked } = world(() => held);
  const first = await ask({ fields, page_text: '', drafts_later: true });
  assert.equal(of(first, 'city').value, 'Lisbon');
  assert.deepEqual([of(first, 'k').value, of(first, 'k').use], ['', 'kind'], 'nothing to type before the check ended');
  assert.deepEqual([asked, log], [['city'], []], 'an app that stops now asks the draft again');
  end(said(supported));
  const second = await ask({ drafts: first.value.drafts_later.id });
  assert.deepEqual([of(second, 'k').value, of(second, 'k').use], [DRAFT, 'fill']);
  assert.ok(second.value.usd > 0 && log[0].usd === second.value.usd && log[0].said[0].startsWith('k:kept'), 'its cost is logged, with no text');
  assert.ok(!JSON.stringify(log).includes('Kubernetes'));
  assert.deepEqual([asked, calls], [['city', 'k'], ['answers', 'check']], 'one check a form');
  assert.equal((await ask({ drafts: first.value.drafts_later.id })).status, 410, 'a second time, or after a restart: the extension offers its own copy');
});

test('a check that fails or never ends offers the draft, never types it', async () => {
  const { ask } = world(async () => { throw new Error('busy'); }), first = await ask({ fields, page_text: '', drafts_later: true });
  assert.deepEqual(first.value.drafts_later.offers.map((a) => [a.field, a.value, a.use]), [['k', DRAFT, 'propose']]);
  assert.equal(of(await ask({ drafts: first.value.drafts_later.id }), 'k').use, 'propose');
  const slow = await claimsOf([{ field: 'k', value: DRAFT, category: 'written', use: 'fill', draft: 'draft' }], { beside: true, limit: 20, fields, lines: [LINE], client: { messages: { create: () => new Promise(() => {}) } } });
  const done = await slow.later;
  assert.deepEqual([done.answers[0].use, done.answers[0].draft, done.said], ['propose', undefined, ['k:unread:no_check']]);
});

test('a caller that does not ask for it gets the checked draft in the one reply', async () => {
  const { ask } = world(async () => said(supported)), only = await ask({ fields, page_text: '' });
  assert.deepEqual([of(only, 'k').value, only.value.drafts_later], [DRAFT, undefined]);
});

const KIT = { field: 'proud', label: 'Tell us about a project you are proud of.', type: 'textarea', value: 'I built the nightly backups at Northwind Labs and wrote the handbook the on-call team still uses today, on my own.' };
const verdicts = (args) => said({ drafts: JSON.parse(args.messages[0].content).drafts.map(({ id, text }) => (text === KIT.value
  ? { id, claims: [{ claim: 'on my own', line: '', says: 'unsupported' }], missing: ['who else worked on it'], honest: '', honest_lines: [] } : { ...supported.drafts[0], id })) });

test('the kit\'s texts are read in the same single check as the form\'s new drafts', async () => {
  const { ask, calls } = world(async (args) => verdicts(args)), first = await ask({ fields, page_text: '', drafts_later: true, kit_drafts: [KIT] });
  assert.equal(of(first, 'proud'), undefined);
  const second = await ask({ drafts: first.value.drafts_later.id });
  assert.deepEqual([of(second, 'k').use, of(second, 'proud').use, of(second, 'proud').value, of(second, 'proud').remind], ['fill', 'kind', '', ['who else worked on it']]);
  assert.deepEqual(calls, ['answers', 'check']);
});

test('a form the kit covers whole costs the check alone; the person\'s own text costs nothing and is typed', async () => {
  const { ask, calls, log } = world(async (args) => verdicts(args)), first = await ask({ fields: [], drafts_later: true, kit_drafts: [KIT] });
  assert.deepEqual([of(await ask({ drafts: first.value.drafts_later.id }), 'proud').use, calls, log[0].usd > 0], ['kind', ['check'], true]);
  const own = await claimsOf([], { beside: true, kitDrafts: [KIT], fields: [], lines: [LINE], own: [KIT.value], client: { messages: { create: () => assert.fail('never read') } } });
  assert.deepEqual((await own.later).answers.map((a) => [a.value, a.use]), [[KIT.value, 'fill']]);
});

test('the app\'s own entry lets the second reply and a kit-only check through, and still refuses an ask with no fields', async () => {
  const { env, client } = world(async (args) => verdicts(args));
  const post = async (body) => { const reply = await handleExtension(new Request('http://127.0.0.1/extension/answer', { method: 'POST', headers: { authorization: 'Bearer t', 'content-type': 'application/json' }, body: JSON.stringify({ url: URL, ...body }) }), { ...env, EXTENSION_TOKEN: 't', aiClient: client }); return { status: reply.status, value: await reply.json() }; };
  const first = await post({ fields, page_text: '', drafts_later: true });
  assert.deepEqual([(await post({ drafts: first.value.drafts_later.id })).value.answers.map((a) => [a.field, a.use])], [[['k', 'fill']]]);
  const kit = await post({ fields: [], drafts_later: true, kit_drafts: [KIT] });
  assert.equal((await post({ drafts: kit.value.drafts_later.id })).value.answers[0].use, 'kind');
  assert.deepEqual([(await post({ fields: [] })).status, (await post({ fields: [], kit_drafts: [KIT] })).status, (await post({ drafts: 'gone' })).status], [400, 400, 410]);
});
