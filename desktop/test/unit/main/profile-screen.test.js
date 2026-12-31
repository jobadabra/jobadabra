// The check of the Profile for sensitive details (lib/profile-screen.js), with a made-up AI and made-up people: no request leaves the test.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {BATCH, KINDS, check, judge, without, wordsOf} from '../../../lib/profile-screen.js';

const NOW = new Date('2026-12-31T10:00:00Z');
const TEXT = '# Alex\n\nNurse in Bern\n## Memberships\n- Party treasurer\n- Hiking club\r\n\nSpeaks German';
/** An AI that answers from `verdict(line)`; `change` alters its whole answer. */
function fake(verdict, change = out => out) {
  const asked = [];
  return {asked, messages: {create: async (request, options) => {
    const given = JSON.parse(request.messages[0].content);
    asked.push({given, request, options});
    return change({stop_reason: 'end_turn', content: [{type: 'text', text: JSON.stringify({lines: given.lines.map(({id, line}) => ({id, sensitive: verdict(line)}))})}]});
  }}};
}
const party = line => (/Party/.test(line) ? 'yes' : 'no');
function mac(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-screen-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  return {dir, path: name => path.join(dir, name)};
}

test('the flagged lines are found by number, and leaving them out changes nothing else', async () => {
  const ai = fake(party), flagged = await judge(TEXT, ai);
  assert.deepEqual(flagged, [4]);
  assert.deepEqual(wordsOf(TEXT, flagged), ['- Party treasurer']);
  assert.equal(without(TEXT, flagged), '# Alex\n\nNurse in Bern\n## Memberships\n- Hiking club\r\n\nSpeaks German');
  assert.equal(without(TEXT, []), TEXT);
  assert.equal(ai.asked[0].options.headers['x-jp-action'], 'profile_screen');
  for (const kind of KINDS) assert.ok(ai.asked[0].request.system.includes(`- ${kind}`), kind);
});

test('"unsure" counts as flagged, and so does the more careful of two answers for one line', async () => {
  assert.deepEqual(await judge(TEXT, fake(line => (/Hiking/.test(line) ? 'unsure' : 'no'))), [5]);
  const twice = order => out => { const said = JSON.parse(out.content[0].text); const extra = {id: 4, sensitive: 'yes'}; said.lines = order === 'first' ? [extra, ...said.lines] : [...said.lines, extra]; return {...out, content: [{type: 'text', text: JSON.stringify(said)}]}; };
  for (const order of ['first', 'last']) assert.deepEqual(await judge(TEXT, fake(() => 'no', twice(order))), [4], order);
});

test('an answer that is cut, empty, refused, mangled or leaves a line out is never "nothing found"', async t => {
  const answer = text => out => ({...out, content: [{type: 'text', text}]});
  const drop = out => { const said = JSON.parse(out.content[0].text); said.lines.pop(); return {...out, content: [{type: 'text', text: JSON.stringify(said)}]}; };
  const bad = {cut: out => ({...out, stop_reason: 'max_tokens'}), refused: out => ({...out, stop_reason: 'refusal'}), empty: () => ({content: []}), 'no lines': answer('{"lines":[]}'), 'not JSON': answer('Sure!'), 'a line left out': drop,
    'an unknown word': answer('{"lines":[{"id":0,"sensitive":"maybe"}]}')};
  for (const [name, change] of Object.entries(bad)) {
    const st = mac(t);
    assert.deepEqual(await check(st, TEXT, {client: fake(() => 'no', change)}), {ok: false, reason: 'failed'}, name);
    assert.deepEqual(fs.readdirSync(st.dir), [], `${name}: nothing is kept, so it is asked again`);
  }
  assert.deepEqual(await check(mac(t), TEXT, {client: {messages: {create: async () => { throw new Error('offline'); }}}}), {ok: false, reason: 'failed'});
  assert.deepEqual(await check(mac(t), TEXT, {client: null}), {ok: false, reason: 'no_ai'});
});

test('the AI is asked only when the text changed; an earlier answer works with no AI at all', async t => {
  const st = mac(t), ai = fake(party), first = await check(st, TEXT, {client: ai, now: NOW});
  assert.deepEqual(first, {ok: true, flagged: [4], at: NOW.toISOString()});
  assert.deepEqual(await check(st, TEXT, {client: null}), first);
  assert.equal(ai.asked.length, 1);
  assert.deepEqual((await check(st, `${TEXT}\nMore`, {client: ai})).flagged, [4]);
  assert.equal(ai.asked.length, 2);
  fs.writeFileSync(st.path('config/profile-screen.json'), '{broken');
  await check(st, TEXT, {client: ai});
  assert.equal(ai.asked.length, 3, 'an unreadable answer is no answer');
});

test('what is kept holds no line of the profile, and only this user can read it', async t => {
  const st = mac(t);
  await check(st, TEXT, {client: fake(party), now: NOW});
  const file = st.path('config/profile-screen.json'), text = fs.readFileSync(file, 'utf8');
  assert.deepEqual(Object.keys(JSON.parse(text)).sort(), ['at', 'flagged', 'print']);
  assert.ok(!/Party|Alex|Nurse/.test(text));
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});

test('a long profile is asked in parts, each line once, with the lines before it to read', async () => {
  const lines = Array.from({length: BATCH + 20}, (_, i) => `Line ${i}`), ai = fake(line => (line === `Line ${BATCH + 3}` ? 'yes' : 'no'));
  assert.deepEqual(await judge(lines.join('\n'), ai), [BATCH + 3]);
  assert.deepEqual(ai.asked.map(({given}) => given.lines.length), [BATCH, 20]);
  assert.deepEqual([ai.asked[0].given.before, ai.asked[1].given.before.at(-1)], [[], `Line ${BATCH - 1}`]);
});

test('blank and ruled lines are not asked, and an empty text asks nothing', async () => {
  const ai = fake(party);
  assert.deepEqual(await judge('\n---\n\n', ai), []);
  assert.equal(ai.asked.length, 0);
});
