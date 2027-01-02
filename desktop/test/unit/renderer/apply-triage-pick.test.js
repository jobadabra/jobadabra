// The popup picks the best N jobs by fit that were not checked before (owner, 30 Oct 2026), and each read's chip says its mode, never a guess (lib/apply-triage-pick.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chipOf, estimateOf, pickForTriage, pickWhenFresh, rowChipOf} from '../../../renderer/apply-triage-pick.js';
import {startable} from '../../../lib/apply.js';
import {listReady, startListRead} from '../../../renderer/pages/jobs-state.js';

const jobs = [
  {url: 'https://a.example/1', fit: 66}, {url: 'https://a.example/2', fit: 88}, {url: 'https://a.example/3', fit: 79},
  {url: 'https://a.example/4'}, {title: 'no url'},
].map(job => ({status: 'unreviewed', ...job}));

test('the default picks the best matches by fit, capped at n, and skips jobs without a link', () => {
  assert.deepEqual(pickForTriage(jobs, {n: 2}).map(job => job.fit), [88, 79]);
});

test('jobs that were checked before are left out, so the next N are the best new ones', () => {
  const checked = new Set(['https://a.example/2']);
  assert.deepEqual(pickForTriage(jobs, {n: 2, isChecked: job => checked.has(job.url)}).map(job => job.fit), [79, 66]);
  assert.deepEqual(pickForTriage(jobs, {n: 10, isChecked: () => true}), [], 'all checked: nothing to pick');
});

// Seen live (13 Dec 2026, 10 real jobs): 3 of the 10 picked were applied already; each cost a kit and a form read, and none could ever show under Ready to send.
test('only jobs that can still start an application are picked: the schedule\'s own rule', () => {
  const at = (n, more) => ({url: `https://a.example/${n}`, fit: 90, status: 'unreviewed', ...more});
  const list = [at(1, {status: 'applied', stage: 'Applying'}), at(2, {status: 'applied', stage: 'Confirmation received'}), at(3, {status: 'dismissed'}), at(4, {stage: 'Interview'}), at(5, {ineligible: 'needs a permit'}),
    at(6), at(7, {status: 'saved', stage: 'Kit ready'})];
  const urls = options => pickForTriage(list, {n: 10, ...options}).map(job => job.url);
  assert.deepEqual(urls(), [at(6).url, at(7).url]);
  assert.deepEqual(urls({allowIneligible: true}), [at(5).url, at(6).url, at(7).url], 'the person allowed jobs marked not eligible');
  for (const allowIneligible of [false, true]) assert.deepEqual(urls({allowIneligible}), list.filter(job => startable(job, {allowIneligible})).map(job => job.url), 'one rule with lib/apply.js and lib/scheduled-apply.js');
});

// Why (owner's QA, 18 Dec 2026, finding 17): the 10-job scan picked two roles already under Applying (a session open) and spent its reads on them; lib/apply.js starts only fresh jobs.
test('a job already under Applying is not picked: the scan reads fresh jobs only, like lib/apply.js', () => {
  const list = [{url: 'https://a.example/open', fit: 95, status: 'unreviewed', stage: 'Applying'}, {url: 'https://a.example/new', fit: 70, status: 'unreviewed'}];
  assert.deepEqual(pickForTriage(list, {n: 10}).map(job => job.url), ['https://a.example/new']);
});

test('the input is not changed, and a missing fit ranks last', () => {
  const before = jobs.map(job => job.url);
  pickForTriage(jobs, {n: 10});
  assert.deepEqual(jobs.map(job => job.url), before);
  assert.equal(pickForTriage(jobs, {n: 10}).at(-1).url, 'https://a.example/4');
});

test('a job with no read is Not checked, and each read says its mode and reason', () => {
  assert.deepEqual(chipOf(null), {label: 'Not checked', tone: 'neutral', detail: ''});
  const clean = {eligible: true, captcha: false, login: false, accountCreation: false, allFactsSaved: true};
  assert.equal(chipOf(clean).label, 'Can auto-apply');
  assert.equal(chipOf({...clean, allFactsSaved: false}).label, 'Simple form');
  assert.equal(chipOf({...clean, captcha: true}).detail, 'a check that you are human');   // was the raw id 'captcha' (#3548 review)
  assert.equal(chipOf({...clean, eligible: false}).label, 'Skipped');
});

test('before any read the estimate is a first guess of a minute a job, and says so', () => {
  assert.deepEqual(estimateOf(10, []), {seconds: 600, text: 'about 10 minutes', measured: false});
  assert.deepEqual(estimateOf(1, []), {seconds: 60, text: 'about 1 minute', measured: false});
});

test('after reads the estimate is the median of the last ten, so one slow read does not move it', () => {
  const real = estimateOf(10, [40, 42, 44, 46, 48, 50, 52, 54, 56, 400]);
  assert.equal(real.measured, true);
  assert.equal(real.seconds, 490);   // median 49 s a job, ten jobs
  assert.equal(real.text, 'about 8 minutes');
  assert.equal(estimateOf(2, [900, 900, 900, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50]).seconds, 100, 'only the last ten count: three old slow reads are forgotten');
});

test('a short check says seconds, nothing to check says nothing, and bad timings are ignored', () => {
  assert.equal(estimateOf(2, [20, 20]).text, 'about 40 seconds');
  assert.equal(estimateOf(0, [50]).text, '');
  assert.equal(estimateOf(1, [2]).text, 'about 5 seconds', 'a very fast read never says about 0 seconds');
  assert.equal(estimateOf(5, [NaN, -3, 0, Infinity]).measured, false, 'no usable timing is a first guess');
});

// Apply e2e runs 41412195017 and 41447682988 (2 Nov 2026): Start was pressed on the kept copy of the list, 0.67 s before the fresh read landed. There the job just
// saved at fit 90 was still applied at 80, tied with the real-form jobs, so the first of those was read and the saved job's chip never changed.
test('Start picks from the fresh list, never from the kept copy painted before the fresh read landed', async () => {
  const saved = 'https://e2e.recruitee.com/o/submit-form', other = 'https://e2e.recruitee.com/real/other-9b0bc5b0';
  const kept = [{url: other, fit: 80, status: 'unreviewed'}, {url: 'https://e2e.recruitee.com/real/greenhouse-e36f249d', fit: 80, status: 'unreviewed'}, {url: saved, fit: 80, status: 'applied'}];
  const fresh = [kept[0], kept[1], {url: saved, fit: 90, status: 'saved'}];
  assert.equal(pickForTriage(kept, {n: 1})[0].url, other, 'a pick from the kept copy reads the wrong job');
  let shown = kept, settled = false;
  const landed = startListRead();
  const picking = pickWhenFresh(() => shown, listReady, {n: 1});
  picking.then(() => { settled = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(settled, false, 'Start waits while the fresh read is under way');
  shown = fresh;
  landed();
  assert.deepEqual((await picking).map(job => job.url), [saved]);
});

test('with no read under way Start picks at once; a later read makes the next Start wait again', async () => {
  const jobs = [{url: 'https://a.example/1', fit: 70, status: 'unreviewed'}, {url: 'https://a.example/2', fit: 95, status: 'unreviewed'}];
  const landed = startListRead();
  landed();
  assert.deepEqual((await pickWhenFresh(() => jobs, listReady, {n: 1})).map(job => job.fit), [95]);
  const again = startListRead();
  let settled = false;
  pickWhenFresh(() => jobs, listReady, {n: 1}).then(() => { settled = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(settled, false);
  again();
});

// Review of #3548: a reason without a translation key showed as its raw id ("check", "no form") in the chip's detail.
test('every reason the mode table gives is shown translated, never as its raw id', () => {
  const look = {eligible: true, captcha: false, login: false, accountCreation: false, allFactsSaved: null};
  for (const read of [{...look, simple: true, why: ''}, {...look, simple: false, why: 'no form'}, {...look, captcha: true, simple: false, why: 'captcha'}, {...look, captcha: true, simple: false, why: 'check'},
    {...look, login: true, simple: false, why: 'login'}, {...look, accountCreation: true, simple: false, why: 'account'}, {...look, simple: false, why: ''}, {...look, allFactsSaved: true}, {...look, allFactsSaved: false}, {...look, eligible: false}]) {
    const {detail} = chipOf(read);
    assert.ok(detail && !['check', 'no form', 'captcha'].includes(detail), `raw reason shown for ${JSON.stringify(read)}: "${detail}"`);
  }
  assert.equal(chipOf({eligible: true, captcha: true, login: false, accountCreation: false, simple: false, why: 'check'}).detail, 'a check may be in the form');
});

// L2a (owner 7 Nov 2026, "3 general ones, and have substatus"): the sub-status is the chip's detail; "Can auto-apply" is its own status since 13 Dec 2026.
test('the statuses: Can auto-apply, Needs you, Couldn\'t read, each with a sub-status in words', () => {
  const look = {eligible: true, captcha: false, login: false, accountCreation: false, allFactsSaved: null};
  assert.deepEqual(chipOf({...look, simple: true, why: ''}), {label: 'Can auto-apply', tone: 'good', detail: 'No blockers found in the last check'});
  assert.deepEqual(chipOf({...look, captcha: true, simple: false, why: 'captcha'}), {label: 'Needs you', tone: 'warn', detail: 'a check that you are human'});
  assert.deepEqual(chipOf({unreadable: true, why: 'timeout'}), {label: "Couldn't read", tone: 'neutral', detail: 'took too long'});
  assert.deepEqual(chipOf({unreadable: true, why: 'frame'}).detail, 'the form is in a frame');
  assert.equal(chipOf({unreadable: true, why: 'afterApply'}).detail, "the page Apply opened didn't answer", 'a read that went quiet after its Apply press says so (8 Nov 2026)');
  assert.equal(chipOf({unreadable: true, why: 'something new'}).detail, "the page didn't load or couldn't be read", 'an unknown reason never shows its raw id');
  assert.equal(chipOf(null).label, 'Not checked', 'positive control: no read is still Not checked');
});

test('a simple form that lacks saved details says which, three at most and the rest as a count', () => {
  const look = {eligible: true, captcha: false, login: false, accountCreation: false, allFactsSaved: null, simple: true, why: ''};
  const some = labels => ({...look, match: {missing: labels.map(label => ({kind: 'detail', label})), unjudged: 0}});
  assert.deepEqual(chipOf(some(['Notice period'])), {label: 'Simple form', tone: 'info', detail: 'needs your details: Notice period', short: '1 detail needed'});   // the row says the count; the names are its tooltip
  assert.equal(chipOf(some(['Phone', 'Street', 'Notice period', 'Postal code', 'City'])).short, '5 details needed');
  assert.equal(chipOf(some(['Phone', 'Street', 'Notice period', 'Postal code', 'City'])).detail, 'needs your details: Phone, Street, Notice period +2');
  assert.equal(chipOf(some(['Phone', 'Phone'])).detail, 'needs your details: Phone', 'the same detail asked twice is said once');
  assert.equal(chipOf({...look, match: {missing: [], unjudged: 0}}).detail, 'No blockers found in the last check');
});

test('a form that still lacks an answer, or whose answers were not checked, never reads as automatic', () => {
  const look = {eligible: true, captcha: false, login: false, accountCreation: false, allFactsSaved: null, simple: true, why: ''};
  const lacking = [{match: {missing: [{kind: 'detail', label: 'Phone'}], unjudged: 0}}, {match: {missing: [{kind: 'answer', label: 'Do you speak French?'}], unjudged: 0}}, {questions: ['Notice period'], match: {missing: [], unjudged: 1}}, {questions: ['field_1'], match: {missing: [], unjudged: 0, unnamed: 1}}, {questions: ['Notice period']}, {questions: null}, {simple: undefined, allFactsSaved: false}];
  for (const part of lacking) assert.equal(chipOf({...look, ...part}).label, 'Simple form', JSON.stringify(part));
});

test('a question no saved answer covers says "needs your answer", never "your details"; details come first; unjudged answers say so', () => {
  const look = {eligible: true, captcha: false, login: false, accountCreation: false, allFactsSaved: null, simple: true, why: ''};
  assert.equal(chipOf({...look, match: {missing: [{kind: 'answer', label: 'Do you speak French?'}], unjudged: 0}}).detail, 'needs your answer: Do you speak French?');
  assert.equal(chipOf({...look, match: {missing: [{kind: 'answer', label: 'Do you speak French?'}, {kind: 'detail', label: 'Phone'}], unjudged: 0}}).detail, 'needs your details: Phone, Do you speak French?');
  assert.deepEqual(chipOf({...look, questions: ['Notice period']}), {label: 'Simple form', tone: 'info', detail: 'we check your answers again soon'}, 'its questions are kept and matched again by the app (lib/pending-match.js)');
  assert.equal(chipOf({...look, questions: null}).detail, 'answers not checked');
});

test('a box with no question text says so in words, never a raw id', () => {
  const look = {eligible: true, captcha: false, login: false, accountCreation: false, allFactsSaved: null, simple: true, why: '', questions: ['field_1'], match: {missing: [], unjudged: 0, unnamed: 1}};
  assert.equal(chipOf(look).detail, 'a required box has no question text');
});

// Why (13 Dec 2026): "Not checked" with no reason is what the owner saw on every row while Jobadabra's browser was missing.
test('a form nobody could open stays "Not checked" and says why; a page that was opened and not read stays "Couldn\'t read"', () => {
  for (const [why, words] of [['noBrowser', /browser is not downloaded yet/], ['busy', /application was being filled/], ['notStarted', /browser did not start/], ['offline', /this computer was offline/]]) {
    const {label, detail} = chipOf({unreadable: true, why});
    assert.equal(label, 'Not checked', why);
    assert.match(detail, words);
  }
  for (const [why, words] of [['timeout', /took too long/], ['kit', /kit could not be prepared/]]) {
    const {label, detail} = chipOf({unreadable: true, why});
    assert.equal(label, "Couldn't read", why);
    assert.match(detail, words);
  }
  const gone = chipOf({unreadable: true, why: 'posting_gone'});
  assert.equal(gone.label, 'Not open any more');
  assert.match(gone.detail, /no longer online/);
});

// Owner's QA report, 18 Dec 2026, item 13 (P1): one row said "Can auto-apply · nothing needed from you" (the last form check) beside "Needs you" (its session, 5 of 8, page closed).
// The application is newer evidence: while a job has one at work, the row says that application's own step (A55, 21 Dec 2026: #4881 asked for a running Claude terminal, so it never held for a form).
test('a job with an application at work says its step, never the earlier check\'s verdict', async () => {
  const {install} = await import('../../tiny-dom.js');
  install();
  globalThis.window.pilot = new Proxy({state: async () => ({settings: {}})}, {get: (all, key) => all[key] || (async () => null)});
  const {setRead, triageChip} = await import('../../../renderer/pages/jobs-triage.js');
  const job = {url: 'https://jobs.example.test/at-work'}, said = work => { const chip = triageChip(job, {work}); return chip && chip.querySelector('.chip-value').textContent; };
  setRead(job.url, {eligible: true, captcha: false, login: false, accountCreation: false, allFactsSaved: true, simple: true, why: ''});
  assert.equal(said(null), 'Can send itself', 'no application: the check speaks, as what will happen');
  assert.equal(said({stage: 'needs', step: ['AnswerNamed', {question: 'Expected salary', count: 2}]}), '3 questions');
  // Why-changed: these two said a sentence and "In a session" — owner, 23 Dec 2026, on the picture of the new rows: "yes"; the row's status and button say it.
  assert.equal(said({stage: 'needs', step: ['Continue', {fresh: true}]}), '', 'nothing particular to do: no mark, and still not the old check');
  assert.equal(said({stage: 'filling', step: null}), '', 'the app is still filling: no step for the person');
});

// Why (2 Jan 2027, the owner's app on 0.9.129): one job read "5 answers needed" on Jobs and "1 question" under Applying; 4 of the 5 only the application's own form takes.
test('a checked job has one count on Jobs and under Applying: what can be answered here', async () => {
  const {askedHere} = await import('../../../renderer/apply-readiness-view.js');
  const answer = (label, formOnly) => ({kind: 'answer', label, asked: label, ...(formOnly ? {formOnly: true} : {})}), detail = label => ({kind: 'detail', label, asked: label});
  const read = missing => ({simple: true, eligible: true, captcha: false, login: false, accountCreation: false, questions: missing.map(item => ({label: item.label, required: true})), match: {missing, unjudged: 0, unnamed: 0}});
  for (const [missing, count] of [
    [[answer('A', true), answer('B', true), answer('C'), answer('D', true), answer('E', true)], 1],
    [[detail('Notice period'), answer('C'), answer('D', true)], 2],   // both drawers count
    [[answer('C'), answer('D')], 2],
    [[answer('A', true), answer('B', true)], 0],
  ]) {
    const job = read(missing), chip = chipOf(job);
    assert.equal(askedHere(job)?.count || 0, count);
    assert.equal(Number((chip.short || '').match(/\d+/)?.[0] || 0), count, chip.short);
    assert.equal(rowChipOf(job).short.match(/\d+/)?.[0] ?? '0', String(count), rowChipOf(job).short);
  }
});
