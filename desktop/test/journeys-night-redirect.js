// Guard: safety — a night's job is found on the address its form landed on after a redirect, and never on another job's page (23 Dec 2026: two nights read "no-record" though 5 fields were filled).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createStandIn, shapeOf} from '../ready-fill/stand-in.mjs';
import {carriesPosting} from '../lib/form-address.js';

const POSTING = 'https://careers.example.com/?job_id=5058122101', LANDED = 'https://careers.example.com/job?job_id=5058122101';
const jobs = () => [{id: 'j1', url: POSTING, title: 'SRE', company: 'Acme', kit: {answers: [{field: 'q1', answer: '8'}]}, cv: 'Q1ZC', letterPdf: ''},
  {id: 'j2', url: 'https://boards.example.org/acme/jobs/777001', title: 'Dev', company: 'Acme', kit: null, cv: '', letterPdf: ''}];

test('a landed address is the posting only while it still carries what names the job', () => {
  assert.equal(carriesPosting(LANDED, POSTING), true);
  assert.equal(carriesPosting('https://apply.example.net/acme/jobs/5058122101', POSTING), true);   // another host: the company page hands over to its application system
  assert.equal(carriesPosting('https://careers.example.com/job?job_id=5058122999', POSTING), false);   // another job
  assert.equal(carriesPosting('https://careers.example.com/open-roles', POSTING), false);   // a closed posting sent to the list
  assert.equal(carriesPosting('https://example.com/c/12345/junior-nurse', 'https://example.com/c/12345/senior-nurse'), false);   // the number is the company's, the words name the job
  assert.equal(carriesPosting('https://example.com/jobs/senior-nurse', 'https://example.com/'), false);
});

test('a posting named by words only follows its own site to another path, and nothing else', () => {
  const posting = 'https://careers.example.com/o/senior-nurse-bern';
  assert.equal(carriesPosting('https://careers.example.com/positions/senior-nurse-bern', posting), true);
  assert.equal(carriesPosting('https://careers.example.com/positions/senior-nurse-bern/open-roles', posting), false);   // a page under those words is not the posting
  assert.equal(carriesPosting('https://careers.example.com/positions/senior-nurse-basel', posting), false);   // another posting
  assert.equal(carriesPosting('https://careers.example.com/positions/senior-nurse-bern-2', posting), false);
  assert.equal(carriesPosting('https://careers.example.com/positions', posting), false);   // the job list
  assert.equal(carriesPosting('https://apply.example.net/positions/senior-nurse-bern', posting), false);   // another host
  assert.equal(carriesPosting('https://careers.example.com/positions/other-job-here/c/new', 'https://careers.example.com/o/senior-nurse-bern/c/new'), false);   // "new" names no job
  assert.equal(carriesPosting('https://careers.example.com/positions/nurse', 'https://careers.example.com/o/nurse'), false);   // one word could be any page
});

test('reports from the landed form count for its job, and another job\'s page never does', async () => {
  const app = await createStandIn({contact: {first_name: 'Ada'}, jobs: jobs()});
  const call = async (route, body) => (await fetch(`http://127.0.0.1:${app.port}${route}`, body ? {method: 'POST', body: JSON.stringify(body)} : {})).json();
  const at = url => encodeURIComponent(url);
  try {
    assert.equal((await call(`/extension/kit?url=${at(LANDED)}`)).error, 'not tracked');   // before the night's tab said where it landed
    app.landed(POSTING, LANDED);
    assert.equal((await call(`/extension/kit?url=${at(LANDED)}`)).kit.answers[0].answer, '8');
    await call('/extension/run', {url: LANDED, fields: 5, unfilled: 9});
    assert.equal(app.outcome(POSTING).filled, 5); assert.equal(app.outcome(POSTING).left, 9);
    assert.equal(app.jobOf(`${LANDED}#x`).id, 'j1');
    app.landed(POSTING, 'https://boards.example.org/acme/jobs/777001');   // the tab went to the other job's page: it stays the other job's
    assert.equal(app.jobOf('https://boards.example.org/acme/jobs/777001').id, 'j2');
    app.landed(POSTING, 'https://careers.example.com/job?job_id=1');
    assert.equal(app.jobOf('https://careers.example.com/job?job_id=1'), null);
    app.reset(POSTING);
    assert.equal(app.jobOf(LANDED), null);   // a new fill lands again
  } finally { await app.close(); }
});

const BOARD = 'https://board.example.com/jobs/engineer-464191', OWN_ID = 'https://apply.example.net/ui/e1308aa1-6397-4e82-9f36-fb6a37e01d87?from=board';
const nightAt = async (kind, extra = []) => {
  const app = await createStandIn({contact: {first_name: 'Ada'}, jobs: [{id: 'b1', url: BOARD, title: 'Engineer', company: 'Acme', kit: {answers: [{field: 'q1', answer: '8'}]}, cv: '', letterPdf: ''}, ...extra]}, {pageKind: async () => ({kind})});
  const call = async (route, body) => (await fetch(`http://127.0.0.1:${app.port}${route}`, body ? {method: 'POST', body: JSON.stringify(body)} : {})).json();
  return {app, call};
};

test('a posting whose own address moves on to a form with an id of its own keeps that form, with its kit', async () => {
  const {app, call} = await nightAt('form');
  try {
    app.landed(BOARD, OWN_ID, {own: true});
    assert.equal(app.jobOf(OWN_ID), null);   // not before the AI has judged the page
    assert.equal((await call(`/extension/kit?url=${encodeURIComponent(OWN_ID)}`)).kit.answers[0].answer, '8');
    await call('/extension/page-kind', {url: OWN_ID});
    await call('/extension/run', {url: OWN_ID, fields: 3, unfilled: 0});
    assert.equal(app.outcome(BOARD).filled, 3);
    app.reset(BOARD);
    assert.equal(app.jobOf(OWN_ID), null);
  } finally { await app.close(); }
});

test('moved on to a job list, a similar posting or an unjudged page: never the job\'s form', async () => {
  for (const kind of ['other', 'posting', '']) {
    const {app, call} = await nightAt(kind);
    try {
      app.landed(BOARD, OWN_ID, {own: true});
      await call('/extension/page-kind', {url: OWN_ID});
      await call('/extension/run', {url: OWN_ID, fields: 3, unfilled: 0});
      assert.equal(app.outcome(BOARD), null, kind);
    } finally { await app.close(); }
  }
});

test('a second job of the same employer keeps its own page, and a move after the posting was judged is not the posting\'s own', async () => {
  const second = {id: 'b2', url: 'https://apply.example.net/ui/777', title: 'Dev', company: 'Acme', kit: null, cv: '', letterPdf: ''};
  const {app, call} = await nightAt('form', [second]);
  try {
    app.landed(BOARD, second.url, {own: true});
    await call('/extension/page-kind', {url: second.url});
    await call('/extension/run', {url: second.url, fields: 3, unfilled: 0});
    assert.equal(app.outcome(BOARD), null); assert.equal(app.jobOf(second.url).id, 'b2');
    app.landed(BOARD, OWN_ID, {own: true});   // a page was judged already: a press may have led here
    await call('/extension/page-kind', {url: OWN_ID});
    assert.equal(app.jobOf(OWN_ID), null);
  } finally { await app.close(); }
});

test('the scheduled send never takes a page its posting only moved on to', async () => {
  const {app, call} = await nightAt('form');
  try { app.landed(BOARD, OWN_ID); await call('/extension/page-kind', {url: OWN_ID}); assert.equal(app.jobOf(OWN_ID), null); } finally { await app.close(); }
});

test('the log names where the tab was by host and shape only', () => {
  assert.equal(shapeOf('https://jobs.example.com/Acme/744000167225049-engineer?email=ada%40example.com#x'), 'jobs.example.com/word/n-words');
  assert.equal(shapeOf(OWN_ID), 'apply.example.net/word/id');
  assert.equal(shapeOf('about:blank'), '');
});
