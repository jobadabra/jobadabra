import assert from 'node:assert/strict';
import {test} from 'node:test';
import {confirmsJob, jobId, judgePage, pageBrief, reportedConfirmations} from '../../../lib/confirmation.js';
import {judgeConfirmation, markReportedConfirmations} from '../../../lib/server.js';

const JOB = 'https://job-boards.greenhouse.io/anthropic/jobs/5114768008';
const CONFIRM = `${JOB}/confirmation`;

test('a Greenhouse confirmation is this job, including a query on the posting', () => {
  assert.equal(jobId(JOB), '5114768008');
  assert.equal(jobId(`${JOB}?gh_src=abc`), '5114768008');
  assert.equal(jobId(`${JOB}/application`), '5114768008');
  assert.equal(confirmsJob(CONFIRM, JOB), true);
  assert.equal(confirmsJob(`${CONFIRM}?submitted=1`, `${JOB}?gh_src=abc`), true);
  assert.equal(confirmsJob('https://jobs.lever.co/acme/abc/thanks', 'https://jobs.lever.co/acme/abc'), true);
});

test('the open form, another role, and a thank-you page are not a submission', () => {
  assert.equal(confirmsJob(JOB, JOB), false);
  assert.equal(confirmsJob('https://job-boards.greenhouse.io/anthropic/jobs/5002072/confirmation', JOB), false);
  assert.equal(confirmsJob('https://www.google.com/search?q=thank+you+for+applying', JOB), false);
  assert.equal(confirmsJob('https://example.com/5114768008/confirmation', JOB), false);
  assert.equal(confirmsJob('', JOB), false);
});

test('a confirmation-shaped address is only logged: it does not mark the job', async () => {
  const calls = [];
  const session = {url: JOB, company: 'Anthropic', outcome: ''};
  await markReportedConfirmations({}, [CONFIRM], {
    setStatus: async (_storage, job, status) => { calls.push([job, status]); return {ok: true}; },
    submitted: job => { session.outcome = 'submitted'; calls.push(['submitted', job]); },
    sessions: () => [session],
    log: () => {},
  });
  assert.deepEqual(calls, []);
  assert.equal(session.outcome, '');
});

test('a reported confirmation page is logged once, matched or not', async () => {
  const lines = [];
  const orphan = 'https://job-boards.greenhouse.io/acme/jobs/42/thanks?token=secret';
  assert.deepEqual(reportedConfirmations([orphan, JOB], []), [
    {host: 'job-boards.greenhouse.io', id: '42', path: 'thanks', matched: false},
  ]);
  await markReportedConfirmations({}, [orphan, orphan], {
    setStatus: async () => ({ok: true}), submitted: () => {}, sessions: () => [], log: (area, message, fields) => lines.push([area, message, fields]),
  });
  await markReportedConfirmations({}, [orphan], {
    setStatus: async () => ({ok: true}), submitted: () => {}, sessions: () => [], log: (area, message, fields) => lines.push([area, message, fields]),
  });
  assert.deepEqual(lines, [['extension', 'confirmation-shaped page reported, no open session: not marked',
    {host: 'job-boards.greenhouse.io', id: '42', path: 'thanks'}]]);
  assert.equal(JSON.stringify(lines).includes('secret'), false);
});

test('the page sent to the model drops the query string', () => {
  const brief = pageBrief({url: 'https://jobs.example/apply/done?token=secret', title: 'Thanks', headings: ['Received'], text: 'We received your application', inputs: 0});
  assert.equal(brief.host, 'jobs.example');
  assert.equal(brief.path, '/apply/done');
  assert.equal(JSON.stringify(brief).includes('secret'), false);
});

test('the read is a confirmation only when the model says so, and an empty or failed read is not', async () => {
  assert.equal((await judgePage(null, {url: 'https://jobs.example/a', title: 'Thanks', text: 'Received'})).error, 'no AI');
  let called = false;
  const quiet = {messages: {create: async () => { called = true; return {}; }}};
  assert.equal((await judgePage(quiet, {url: 'https://jobs.example/a'})).error, 'empty page');
  assert.equal(called, false);
  const no = {messages: {create: async () => ({content: [{type: 'text', text: '{"confirmation":false}'}], usage: {}})}};
  assert.equal((await judgePage(no, {title: 'Apply', text: 'First name', inputs: 6})).confirmation, false);
  let prompt = '';
  const yes = {messages: {create: async ({messages}) => { prompt = messages[0].content; return {content: [{type: 'text', text: '{"confirmation":true}'}], usage: {input_tokens: 10, output_tokens: 4}}; }}};
  const verdict = await judgePage(yes, {url: 'https://jobs.example/apply/done?token=secret', title: 'Thanks', headings: ['Received'], text: 'We received your application', inputs: 0});
  assert.equal(verdict.confirmation, true);
  assert.equal(prompt.includes('secret'), false);
  const broken = {messages: {create: async () => { throw new Error('offline'); }}};
  assert.equal((await judgePage(broken, {title: 'Thanks', text: 'Received'})).confirmation, false);
});

test('a yes marks the job and a no does not', async () => {
  const marks = [];
  const yes = await judgeConfirmation({}, {job: JOB, page: CONFIRM, title: 'Thanks', text: 'Received'}, {
    client: null,
    judge: async () => ({confirmation: true, host: 'job-boards.greenhouse.io', path: '/jobs/5114768008/confirmation', inputs: 0}),
    mark: async url => { marks.push(url); return {ok: true, message: 'ok'}; },
  });
  assert.equal(yes.ok, true);
  assert.equal(yes.confirmation, true);
  assert.deepEqual(marks, [JOB]);
  const no = await judgeConfirmation({}, {job: JOB, page: JOB, title: 'Apply', text: 'First name'}, {
    client: null,
    judge: async () => ({confirmation: false, host: 'job-boards.greenhouse.io', path: '/jobs/5114768008', inputs: 8}),
    mark: async url => { marks.push(url); return {ok: true}; },
  });
  assert.equal(no.confirmation, false);
  assert.deepEqual(marks, [JOB]);
});

// Owner, 10 Dec 2026: "send the session id with every extension report (confirmation included) so a lost job URL never loses the job".
test('a confirmation whose tab lost its job address still marks the job its session was opened for', async () => {
  const marks = [], judge = async () => ({confirmation: true, host: 'job-boards.greenhouse.io', path: '/jobs/5114768008/confirmation', inputs: 0});
  const sessions = {get: id => ({live: {id: 'live', kind: 'form', url: JOB, outcome: ''}, done: {id: 'done', kind: 'form', url: JOB, outcome: 'applied'}}[id] || null)};
  const mark = async url => { marks.push(url); return {ok: true}; };
  const yes = await judgeConfirmation({}, {job: '', session: 'live', page: CONFIRM, title: 'Thanks'}, {client: null, judge, mark, sessions});
  assert.equal(yes.confirmation, true);
  assert.deepEqual(marks, [JOB], 'the session names the posting');
  for (const session of ['done', 'unknown', '']) {
    const no = await judgeConfirmation({}, {job: '', session, page: CONFIRM}, {client: null, judge, mark, sessions});
    assert.equal(no.error, 'job url is required', `no guess for a session that is ${session || 'missing'}`);
  }
  assert.deepEqual(marks, [JOB]);
  await judgeConfirmation({}, {job: 'https://jobs.example.test/other', session: 'live', page: CONFIRM}, {client: null, judge, mark, sessions});
  assert.equal(marks.at(-1), 'https://jobs.example.test/other', 'a job the tab still holds is kept as it is');
});

// Owner's live case, 23 Dec 2026: the page's own words after a Send, with example names. The app keeps the model's fixed answer.
test('a page that asks for the code it e-mailed is the site\'s stop with a code, never a confirmation', async () => {
  const sent = [], ask = text => judgePage({messages: {create: async request => { sent.push(request); return {content: [{type: 'text', text}]}; }}},
    {url: 'https://jobs.example.test/embed/apply', title: 'Apply', inputs: 19, text: "A verification code was sent to ada@example.com. To submit your application, enter the 8-character code to confirm you're a human."});
  for (const answer of ['{"confirmation":false,"bot_check":true,"code_asked":true}', '{"confirmation":true,"bot_check":false,"code_asked":true}']) {
    const {confirmation, botCheck, codeAsked} = await ask(answer);
    assert.deepEqual([confirmation, botCheck, codeAsked], [false, true, true]);
  }
  assert.equal((await ask('{"confirmation":false,"bot_check":true,"code_asked":false}')).codeAsked, undefined);
  const {system, output_config: {format: {schema}}} = sent[0];
  assert.match(system, /code_asked=true when the page asks for a code it sent to the candidate/);
  assert.ok(schema.required.includes('code_asked') && schema.properties.code_asked);
});

test('actual challenge evidence overrides a contradictory receipt answer and hands off without marking Applied', async () => {
  const client = {messages: {create: async () => ({content: [{type: 'text', text: '{"confirmation":true,"bot_check":true}'}]})}};
  const judged = await judgePage(client, {url: 'https://jobs.example.test/result', title: 'Check', text: 'Human verification challenge'});
  assert.equal(judged.botCheck, true);
  assert.equal(judged.confirmation, false);
  const handed = [], marked = [];
  const verdict = await judgeConfirmation({}, {job: 'https://jobs.example.test/app', page: 'https://jobs.example.test/result', title: 'Check', background: {session: 'fictional', owner: 'owned'}}, {
    client: null, judge: async () => judged, mark: async url => { marked.push(url); return {ok: true}; },
    background: {handle: async payload => { handed.push(payload); return {ok: true}; }},
  });
  assert.equal(verdict.manual, true);
  assert.equal(handed[0].reason, 'captcha_runtime');
  assert.deepEqual(marked, []);
});

// Applied for a background job comes only from a page the judge reads as the site's confirmation (spec 2026-10-27 "Applied only from a receipt"); the hand-off after the watcher's last read is the extension's, not this route's.
test('a background job is marked Applied only after the judge reads the page as a confirmation', async () => {
  const run = async verdict => {
    const receipts = [], marked = [];
    const answer = await judgeConfirmation({}, {job: 'https://jobs.example.test/app', page: 'https://jobs.example.test/result', background: {session: 'fictional', owner: 'owned'}}, {
      client: null, judge: async () => verdict, mark: async url => { marked.push(url); return {ok: true}; },
      background: {outcome: async (context, confirmed) => { receipts.push(confirmed); return {ok: true}; }, handle: async () => ({ok: true})},
    });
    return {answer, receipts, marked};
  };
  const no = await run({confirmation: false, botCheck: false, host: 'jobs.example.test', path: '/result'});
  assert.deepEqual([no.receipts, no.marked, no.answer.confirmation], [[], [], false]);
  const unread = await run({confirmation: false, error: 'AI busy'});
  assert.deepEqual([unread.receipts, unread.marked], [[], []]);
  const yes = await run({confirmation: true, botCheck: false, host: 'jobs.example.test', path: '/result'});
  assert.deepEqual([yes.receipts, yes.marked.length, yes.answer.confirmation], [[true], 1, true]);
});

// A63/A65: a page that is no confirmation is "moved on" only when the model says so outright; a sign-in, a check, an error page, an unclear or missing word is unknown, and a confirmation or a bot check carries none.
test('what a non-confirmation page is: moved or form only when said, anything else is unknown', async () => {
  const ask = text => judgePage({messages: {create: async () => ({content: [{type: 'text', text}], usage: {}})}}, {url: 'https://jobs.example/a', title: 'Hello', text: 'Some page'});
  assert.equal((await ask('{"confirmation":false,"bot_check":false,"after":"moved"}')).after, 'moved');
  assert.equal((await ask('{"confirmation":false,"bot_check":false,"after":"form"}')).after, 'form');
  for (const text of ['{"confirmation":false,"bot_check":false,"after":"other"}', '{"confirmation":false,"bot_check":false}', '{"confirmation":false,"bot_check":false,"after":"sent"}', '{"confirmation":false,"bot_check":true,"after":"moved"}', '{"confirmation":true,"bot_check":false,"after":"moved"}']) {
    assert.equal((await ask(text)).after, '', text);
  }
  const verdict = await judgeConfirmation({}, {job: JOB, page: JOB, title: 'Hello', text: 'x'}, {client: null, judge: async () => ({confirmation: false, after: 'moved', host: 'h', path: '/p', inputs: 0}), mark: async () => ({ok: true})});
  assert.equal(verdict.after, 'moved', 'the extension is told, to hand the form over with it');
  const needing = await judgeConfirmation({}, {job: JOB, page: JOB, title: 'Hello', text: 'x'}, {client: null, judge: async () => ({confirmation: false, after: 'form', missing: ['Data Consent'], host: 'h', path: '/p', inputs: 1}), mark: async () => ({ok: true})});
  assert.deepEqual(needing.missing, ['Data Consent'], 'and what the page says it still needs (A169)');
});

// A88 (live, 21 Dec 2026): the site's plain refusal, in its own words. The model's "refused" is kept, and "spam" only when it says the page said spam.
const REFUSAL = {url: 'https://jobs.example/a/application', title: 'Application', headings: ["We couldn't submit your application"],
  text: "We couldn't submit your application. Your application submission was flagged as possible spam. If you believe this was a mistake, please submit your application again. Try these steps:"};
test('a refusal of the whole application is refused, or spam when the page says so (A88)', async () => {
  const sent = [];
  const ask = text => judgePage({messages: {create: async request => { sent.push(request.messages[0].content); return {content: [{type: 'text', text}], usage: {}}; }}}, REFUSAL);
  assert.equal((await ask('{"confirmation":false,"bot_check":false,"after":"refused","spam":true}')).after, 'spam');
  assert.equal((await ask('{"confirmation":false,"bot_check":false,"after":"refused","spam":false}')).after, 'refused');
  assert.equal((await ask('{"confirmation":false,"bot_check":false,"after":"form","spam":true}')).after, 'form');
  assert.match(sent[0], /flagged as possible spam/, 'the model reads the refusal itself');
});

// Review on #5105: the model can only answer what the schema allows; a field the code reads and the schema lacks is never sent (spam was unreachable).
test('every field of the answer that the code reads is in the schema the model is given', async () => {
  let schema;
  await judgePage({messages: {create: async request => { schema = request.output_config.format.schema; return {content: [{type: 'text', text: '{}'}], usage: {}}; }}}, REFUSAL);
  for (const field of ['confirmation', 'bot_check', 'after', 'spam']) assert.ok(schema.properties[field] && schema.required.includes(field), field);
  assert.ok(schema.properties.after.enum.includes('refused'));
});

// A151 (owner's Amboss case, 22 Dec 2026): "There was a problem verifying this submission with CAPTCHA": the page's own words are read by the model; the app only keeps its fixed answer.
test('a site that could not verify the check of the submission is check_failed, from the model\'s own reading (A151)', async () => {
  const page = {url: 'https://jobs.example/a/application', title: 'Application', headings: ['Apply'], text: 'There was a problem verifying this submission with CAPTCHA. Please try turning off your ad blocker or try again later.'};
  const ask = text => judgePage({messages: {create: async () => ({content: [{type: 'text', text}], usage: {}})}}, page);
  assert.equal((await ask('{"confirmation":false,"bot_check":false,"after":"form","spam":false,"check_failed":true}')).after, 'check_failed');
  assert.equal((await ask('{"confirmation":false,"bot_check":false,"after":"form","spam":false,"check_failed":false}')).after, 'form');
  assert.equal((await ask('{"confirmation":true,"bot_check":false,"after":"form","spam":false,"check_failed":true}')).confirmation, true, 'a confirmation is never overruled');
});

// A169 (owner, live on 0.9.93, 22 Dec 2026): the page said "Missing entry for required field: Data Consent" and the app asked "Was it sent?" 24 s later. The model names what the page says is missing.
test('the fields a page says it still needs come from the model, only while the form is still there (A169)', async () => {
  const page = {url: 'https://jobs.example/a/application', title: 'Application', inputs: 6, text: 'Your form needs corrections. Missing entry for required field: Data Consent'};
  let schema;
  const ask = answer => judgePage({messages: {create: async request => { schema = request.output_config.format.schema; return {content: [{type: 'text', text: JSON.stringify(answer)}], usage: {}}; }}}, page);
  assert.deepEqual((await ask({confirmation: false, after: 'form', missing: [' Data   Consent ', '']})).missing, ['Data Consent']);
  assert.ok(schema.properties.missing && schema.required.includes('missing'));
  for (const answer of [{confirmation: false, after: 'moved', missing: ['Data Consent']}, {confirmation: true, after: 'form', missing: ['Data Consent']}, {confirmation: false, after: 'form', missing: 'Data Consent'}]) {
    assert.equal((await ask(answer)).missing, undefined, JSON.stringify(answer));
  }
  // The floor: a name the page does not write, or a page with no form left, is not the site naming a field.
  assert.equal((await ask({confirmation: false, after: 'form', missing: ['Passport number']})).missing, undefined);
  const bare = await judgePage({messages: {create: async () => ({content: [{type: 'text', text: '{"confirmation":false,"after":"form","missing":["Data Consent"]}'}], usage: {}})}}, {...page, inputs: 0});
  assert.equal(bare.missing, undefined);
});
