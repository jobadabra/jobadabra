// Open in my browser from a background application keeps what the hidden form held (owner, 16 Dec 2026), registered by journeys.test.js so the shared scenario file stays within its size limit.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import {answersFromSnapshot, clear, keepForJob, nightAnswers, nightKind} from '../lib/ready-handoff.js';
import {createAutoSend} from '../lib/ready-auto.js';
import {buildBatch} from '../lib/ready-batch.js';
import {send} from '../lib/ready-site.js';
import {typeBack} from '../lib/form-window.js';
import {applyOne} from '../lib/apply.js';
import * as terminals from '../lib/terminals.js';

const PAGE = 'https://boards.example.com/acme/jobs/1';
// Why (16 Dec 2026, owner: "if we're filling a form via headless/chromium and there are 2 fields left … when I try to finish the missing fields/steps, it basically
// starts a new session from scratch"): a local hidden-browser hand-over had cookies and storage but no answers, so the person's Chrome read the form and asked the AI again.
test('scenario: Open in my browser from the hidden browser: what the page held is typed back by its own ids with no AI; only the 2 fields left are asked', () => {
  clear();
  const fields = [
    {id: 'first_name', name: 'first_name', type: 'text', value: 'Ada', label: 'First name', shown: ''},
    {id: 'country', name: 'country', type: 'select-one', value: 'CH', label: 'Country', shown: 'Switzerland', picked: true},
    {id: 'title', name: 'title', type: 'select-one', value: '', label: 'Title', shown: 'Select…', picked: false},
    {id: 'source', name: 'source', type: 'select-one', value: 'web', label: 'How did you hear', shown: 'Website', picked: false},
    {id: 'why', name: 'why', type: 'textarea', value: 'I build tools.', label: '', shown: ''},
    {id: 'remote_yes', name: 'remote', type: 'radio', value: true, label: 'Remote?', shown: 'Yes'},
    {id: 'remote_no', name: 'remote', type: 'radio', value: false, label: 'Remote?', shown: 'No'},
    {id: 'consent', name: 'consent', type: 'checkbox', value: false, label: 'I agree', shown: ''},
    {id: 'salary', name: 'salary', type: 'text', value: '', label: 'Expected salary', shown: ''},
    {id: 'token', name: 'token', type: 'hidden', value: 'abc', label: '', shown: ''},
  ];
  const answers = answersFromSnapshot(fields);
  assert.deepEqual(answers.map(a => [a.field, a.answer.value]), [['first_name', 'Ada'], ['country', 'Switzerland'], ['why', 'I build tools.'], ['remote', 'Yes']],
    'a dropdown by its shown words, a radio group by its name; the empty field, the consent box, a hidden input and a dropdown on its placeholder or first default are not answered');
  assert.ok(answers.every(a => a.answer.use === 'fill' && a.answer.confidence === 'high' && a.answer.fact === 'none'));
  keepForJob({url: PAGE, storage: {cookies: [], origins: []}, sessionStorage: {}, snapshot: {fields, files: []}, night: {role: '', answers}}, PAGE);
  const found = nightAnswers(PAGE, [{field: 'first_name', label: 'First name *'}, {field: 'why', label: 'Why us?'}, {field: 'country', label: 'Country'}, {field: 'remote', label: 'Remote?'},
    {field: 'consent', label: 'I agree'}, {field: 'salary', label: 'Expected salary'}], PAGE);
  assert.deepEqual(found.answers.map(a => [a.field, a.value]), [['first_name', 'Ada'], ['why', 'I build tools.'], ['country', 'Switzerland'], ['remote', 'Yes']],
    'by its own id, whatever the label reads now');
  assert.deepEqual(found.rest.map(f => f.field), ['consent', 'salary'], 'only the 2 left go on: the consent box and the empty field');
  assert.equal(nightKind(PAGE, PAGE), '', 'no page kind is claimed: the hidden browser may have stopped on a posting or a sign-in page, so its kind is read as usual');
});

test('scenario: Show in a window verifies the saved option and leaves ambiguous labels uncounted', async () => {
  const group = (name, labels) => labels.map((label, index) => ({
    id: '', name, type: 'radio', labels: [{innerText: label}], checked: index === 0,
    click() { for (const radio of radios) if (radio.name === name) radio.checked = radio === this; },
  }));
  const distinct = group('setup', ['Office', 'Remote']);
  const ambiguous = group('location', ['Any', 'Any']);
  const radios = [...distinct, ...ambiguous];
  const document = {querySelectorAll: () => radios, getElementsByName: name => radios.filter(radio => radio.name === name)};
  const cdp = {send: async (method, {expression}) => {
    assert.equal(method, 'Runtime.evaluate');
    return {result: {value: runInNewContext(expression, {document})}};
  }};
  const rows = [{name: 'setup', type: 'radio', shown: 'Remote', value: true},
    {name: 'location', type: 'radio', shown: 'Any', value: true}];

  assert.deepEqual(await typeBack(cdp, rows, {wait: async () => {}}), {kept: 1, of: 2});
  assert.deepEqual(distinct.map(radio => radio.checked), [false, true]);
  assert.deepEqual(ambiguous.map(radio => radio.checked), [true, false]);
});

// Why (20 Dec 2026, after #4905): a board that lists jobs without links gives them one page address, told apart only after "#"; Apply cut that part, so the second job got the first one's session, and with it its letter.
test('scenario: Apply on two jobs of one board page, then Open in my browser: two sessions, and only the first job has a form kept', async () => {
  terminals._reset(); clear();
  const board = 'https://board.example.com/jobs', nurse = `${board}#job:acme--nurse--madrid`, cook = `${board}#job:acme--cook--madrid`;
  const press = (url, id) => applyOne({}, url, {company: 'Acme'}, {open: () => ({unref() {}}), focus: async () => 'tab', run: async () => {}, id: () => id, release: async () => false});
  assert.deepEqual([(await press(nurse, 'n1')).session.id, (await press(cook, 'c1')).session.id], ['n1', 'c1']);
  const answers = [{field: 'why', label: 'Why us?', answer: {field: 'why', value: 'I care for people.', use: 'fill', confidence: 'high', fact: 'none'}}];
  keepForJob({url: PAGE, storage: {cookies: [], origins: []}, sessionStorage: {}, snapshot: {fields: [], files: []}, night: {role: 'form', answers}}, nurse);
  const given = job => nightAnswers(PAGE, [{field: 'why', label: 'Why us?'}], job)?.answers?.map(answer => answer.value) ?? [];
  assert.deepEqual([given(nurse), given(cook), given(board)], [['I care for people.'], [], []]);
  terminals._reset(); clear();
});

test('scenario: ten finished applications hand over one fitting batch, even with a CV too big to send alone', async () => {
  const now = () => new Date(2026, 11, 20, 18), saved = {}, posts = [];
  const storage = {settings: () => saved, saveSettings: patch => Object.assign(saved, patch),
    secret: name => name === 'READY_OWNER_SECRET' ? 'fictional-owner' : 'JPF1.install.token'};
  const large = Buffer.alloc(4_700_000).toString('base64'), huge = Buffer.alloc(6_400_000).toString('base64');
  const codes = ['too-big', 'best', 'next', 'small', ...Array.from({length: 6}, (_, n) => `large-${n}`)];
  const attachments = {'too-big': huge, small: 'small'};
  const jobs = codes.map(code => ({code, url: `https://example.test/${code}`}));
  const build = {store: {findJob: async url => ({id: url}), kit: async () => ({answers: []})},
    me: async url => ({resume: {data: attachments[new URL(url).pathname.slice(1)] || large}, coverLetterFile: {data: 'letter'}}),
    facts: async () => ({profile: 'Résumé 📄'})};
  const fetcher = async (_url, {body}) => {
    const bytes = Buffer.byteLength(body), ids = JSON.parse(body).jobs.map(job => job.id);
    posts.push({bytes, ids});
    return bytes > 8 * 1024 * 1024 ? new Response('{"error":"too large"}', {status: 413})
      : new Response(JSON.stringify({queued: ids.length}), {status: 200});
  };
  const auto = createAutoSend({storage, now, eligible: () => true, tonight: () => jobs, sendNow: async list => {
    const {batch} = await buildBatch(list, build, {now: now()});
    return send(storage, batch, {fetcher});
  }});
  const result = await auto.check('the Mac sleeps');
  assert.equal(result.ok, true);
  assert.equal(result.queued, 2);
  assert.match(result.skipped.find(job => job.code === 'too-big').why, /too large to send alone/i);
  assert.match(result.skipped.find(job => job.code === 'next').why, /later handover/i);
  assert.equal(posts.length, 1);
  assert.ok(posts[0].bytes <= 8 * 1024 * 1024);
  assert.deepEqual(posts[0].ids, ['best', 'small']);
  assert.equal((await auto.check('the app quits')).skipped, 'up to date');
  assert.equal(posts.length, 1, 'another departure does not replace the accepted batch');
});
