// The night's forms in a line, in the container (desktop/ready-fill/night.mjs; owner, 18 Oct 2026: one server, forms in a line, a live line and Stop per row):
// the site is faked at fetch and the browser by a small stand-in (no Chrome), so the line itself is what is tested: a form added while the night runs joins it,
// each form's steps reach the site, a form the owner stopped is dropped without a result, and the night ends when its token is refused (no orphan run).
import assert from 'node:assert/strict';
import {mock, test} from 'node:test';

const job = id => ({id, url: `https://boards.example.com/${id}`, title: 'SRE', company: 'Acme', kit: {}, cv: '', letterPdf: ''});

// A browser whose pages report a filled form to the night's stand-in as soon as they open (the extension's record), so no fill waits.
function fakeChromium(record = {}) {
  let port = 0;
  const page = () => ({
    goto: async address => {
      const post = (route, body) => fetch(`http://127.0.0.1:${port}${route}`, {method: 'POST', body: JSON.stringify(body)});
      await post('/extension/event', {type: 'fill-started', url: address}); await post('/extension/run', {url: address, fields: 5, unfilled: 0, ...record});
    },
    evaluate: async () => false, waitForFunction: async () => { throw new Error('no panel'); }, close: async () => {},
  });
  const worker = {evaluate: async (fn, values) => { if (values?.workerUrl) port = Number(new URL(values.workerUrl).port); return true; }};
  return {launchPersistentContext: async () => ({serviceWorkers: () => [worker], route: async () => {}, newPage: async () => page(), close: async () => {}})};
}

test('a form joins the running night, its steps reach the site, a stopped form sends no result, and a refused token ends the night', {timeout: 30000}, async () => {
  const {runNight} = await import('../../../ready-fill/night.mjs');
  const calls = [];
  let reads = 0;
  const fetchImpl = async (url, init = {}) => {
    const route = new URL(url).pathname.replace('/api/ready/', ''), body = init.body ? JSON.parse(init.body) : null;
    calls.push([route, body?.job ?? null, body?.step ?? body?.state ?? null]);
    const answer = data => ({status: 200, json: async () => data});
    if (route === 'batch') {   // 1st read: j1; after j1: j2 joined; after j2: the night is over
      reads++;
      return reads === 1 ? answer({ok: true, night: '2026-10-18', contact: {}, facts: {}, jobs: [job('j1')]}) : reads === 2 ? answer({ok: true, line: true, jobs: [job('j2')]}) : {status: 401, json: async () => ({ok: false, error: 'unauthorized'})};
    }
    if (route === 'progress') return answer({ok: true, stop: body.job === 'j2' && body.step === 'form'});   // the owner stops j2 once its page is open
    if (route === 'result') return answer({ok: true, stop: false});
    return answer({ok: true});
  };
  const night = await runNight({chromium: fakeChromium(), site: 'https://site.example', token: 't', fetchImpl, fillSeconds: 2, settleMs: 0, record: () => null});
  const of = id => calls.filter(([, job]) => job === id);
  assert.deepEqual(of('j1').filter(([route]) => route === 'progress').map(([, , step]) => step), ['opening', 'form', 'reading'], 'j1\'s live line');
  assert.deepEqual(of('j1').filter(([route]) => route === 'result').map(([, , state]) => state), ['prepared'], 'j1 filled and told once');
  assert.deepEqual(of('j2').map(([route, , step]) => `${route}:${step}`), ['progress:opening', 'progress:form'], 'j2 joined the line, was stopped at its page, and sent no result');
  assert.equal(reads, 3, 'the night was read again after each form, and ended when its token was refused');
  assert.deepEqual([...night.held.keys()], ['j1'], 'only the filled form is held for the morning');
  await night.close();
});

test('a site from before the line (it returns every form, not only those waiting) ends the night after its first list, never refilling the same form', {timeout: 20000}, async () => {
  const {runNight} = await import('../../../ready-fill/night.mjs');
  const results = [];
  const fetchImpl = async (url, init = {}) => {
    const route = new URL(url).pathname.replace('/api/ready/', ''), body = init.body ? JSON.parse(init.body) : null;
    if (route === 'result') results.push(body.job);
    return {status: 200, json: async () => (route === 'batch' ? {ok: true, night: '2026-10-18', contact: {}, facts: {}, jobs: [job('j1')]} : {ok: true, stop: false})};
  };
  const night = await runNight({chromium: fakeChromium(), site: 'https://site.example', token: 't', fetchImpl, fillSeconds: 2, settleMs: 0, record: () => null});
  assert.deepEqual(results, ['j1'], 'the form is filled once');
  await night.close();
});

test('the container fills each press of a form once: a stale list fills nothing more, a Fill again (its turn counted up) fills it again', {timeout: 30000}, async () => {
  const {runNight, pressOf} = await import('../../../ready-fill/night.mjs');
  assert.equal(pressOf({id: 'j1'}), 'j1:0');
  const results = [];
  let reads = 0;
  const fetchImpl = async (url, init = {}) => {
    const route = new URL(url).pathname.replace('/api/ready/', ''), body = init.body ? JSON.parse(init.body) : null;
    if (route === 'result') results.push(body.job);
    if (route !== 'batch') return {status: 200, json: async () => ({ok: true, stop: false})};
    reads += 1;   // read 1: the night; 2: j1 stale (same turn) + j2 joins; 3: the owner's Fill again of j1 (turn 1); then stale for ever
    const jobs = reads === 1 ? [job('j1')] : reads === 2 ? [job('j1'), job('j2')] : reads === 3 ? [{...job('j1'), turn: 1}] : [{...job('j1'), turn: 1}, job('j2')];
    return {status: 200, json: async () => ({ok: true, line: true, night: '2026-10-18', contact: {}, facts: {}, jobs})};
  };
  const night = await runNight({chromium: fakeChromium(), site: 'https://site.example', token: 't', fetchImpl, fillSeconds: 2, settleMs: 0, record: () => null});
  assert.deepEqual(results, ['j1', 'j2', 'j1'], 'one fill per press; the stale answers fill nothing, the night ends');
  await night.close();
});

test('the live line goes to the site when the step changes or every 10 s; a stop or a refused token says stop', async () => {
  const {stepper} = await import('../../../ready-fill/night.mjs');
  let clock = 0, reply = {ok: true, stop: false};
  const sent = [];
  const step = stepper({fetchImpl: async (url, init) => { sent.push(JSON.parse(init.body)); return {json: async () => reply}; }, site: 'https://s', token: 't', job: 'j1', now: () => clock});
  assert.equal(await step('filling'), false);
  assert.equal(await step('filling'), false);
  clock = 11000; await step('filling');
  await step('answering', 2);
  assert.deepEqual(sent, [{job: 'j1', step: 'filling'}, {job: 'j1', step: 'filling'}, {job: 'j1', step: 'answering', n: 2}], 'the same step twice within 10 s is sent once');
  reply = {ok: true, stop: true}; assert.equal(await step('reading'), true, 'stopped by the owner');
  reply = {ok: false, error: 'unauthorized'}; assert.equal(await step('opening'), true, 'the night is over');
});

test('no form is opened without the site\'s yes that this server has the job: a lost answer is asked again, silence gives the form up, "not yours" drops it', async () => {
  const {NotTaken, stepper} = await import('../../../ready-fill/night.mjs');
  const run = (answers, takes = true) => {
    const asked = [];
    const step = stepper({fetchImpl: async (url, init) => { asked.push(JSON.parse(init.body).step); const next = answers.shift(); if (!next) throw new Error('offline'); return {json: async () => next}; }, site: 'https://s', token: 't', job: 'j1', now: () => 0, takes, pauses: [1, 1, 1, 1]});
    return {asked, step};
  };
  const again = run([null, {}, {ok: true, stop: false}, null]);
  assert.equal(await again.step('opening'), false, 'taken at the third ask');
  assert.equal(await again.step('form'), false, 'taken once: a later step without an answer goes on');
  assert.deepEqual(again.asked, ['opening', 'opening', 'opening', 'form']);
  const silent = run([]);
  await assert.rejects(silent.step('opening'), NotTaken);
  assert.equal(silent.asked.length, 5);
  assert.equal(await run([{ok: true, stop: true}]).step('opening'), true, 'the person\'s computer has it');
  assert.equal(await run([], false).step('opening'), false, 'a run that only reads a form takes nothing');
});

test('a night whose site does not say who has the job opens no form and says that our site was silent; the next form is filled', {timeout: 30000}, async () => {
  const {SITE_SILENT, runNight} = await import('../../../ready-fill/night.mjs');
  const results = [], opened = [];
  const chromium = fakeChromium(), launch = chromium.launchPersistentContext;
  chromium.launchPersistentContext = async (...given) => { const context = await launch(...given), newPage = context.newPage; return {...context, newPage: async () => { const page = await newPage(), goto = page.goto; return {...page, goto: async address => { opened.push(address); return goto(address); }}; }}; };
  const fetchImpl = async (url, init = {}) => {
    const route = new URL(url).pathname.replace('/api/ready/', ''), body = init.body ? JSON.parse(init.body) : null;
    if (route === 'progress' && body.job === 'j1') throw new Error('offline');
    if (route === 'result') results.push([body.job, body.state, body.wall]);
    return {status: 200, json: async () => (route === 'batch' ? {ok: true, line: true, night: '2026-12-23', contact: {}, facts: {}, jobs: [job('j1'), job('j2')]} : {ok: true, stop: false})};
  };
  const night = await runNight({chromium, site: 'https://site.example', token: 't', fetchImpl, takePauses: [1], fillSeconds: 2, settleMs: 0, record: () => null});
  assert.deepEqual(results.map(row => row.slice(0, 2)), [['j1', 'failed'], ['j2', 'prepared']]);
  assert.equal(results[0][2], SITE_SILENT, 'our site was the cause, not the form');
  assert.equal(opened.some(address => address.includes('/j1')), false);
  await night.close();
});

test('a form still waits 3 s for the record at the fill\'s end when no settle time is given (the night\'s default is unchanged)', async () => {
  const {fillJob} = await import('../../../ready-fill/fill-job.mjs');
  const page = {evaluate: async () => false, goto: async () => {}, close: async () => {}, waitForFunction: async () => { throw new Error('no panel'); }};
  const standIn = {started: () => true, outcome: () => ({filled: 5, left: 0}), role: () => '', answered: () => 0};
  const settle = async () => { for (let turn = 0; turn < 20; turn++) await new Promise(resolve => setImmediate(resolve)); };
  mock.timers.enable({apis: ['setTimeout']});
  try {
    let done = false;
    const run = fillJob({context: {newPage: async () => page}, standIn, job: {id: 'j1', url: 'https://boards.example.com/j1'}, record: () => null}).then(result => { done = true; return result; });
    await settle();
    mock.timers.tick(2999); await settle();
    assert.equal(done, false, 'not done after 2.999 s');
    mock.timers.tick(1); await settle();
    assert.equal(done, true, 'done at 3 s');
    assert.equal((await run).state, 'prepared');
  } finally { mock.timers.reset(); }
});

test('nothing filled and the extension still at work at the fill limit is "ran out of time", never "no form"', async () => {
  const {fillJob} = await import('../../../ready-fill/fill-job.mjs');
  const page = {evaluate: async () => false, goto: async () => {}, close: async () => {}, waitForFunction: async () => { throw new Error('no panel'); }};
  const standIn = {started: () => true, outcome: () => ({filled: 0, left: 0}), role: () => '', asking: () => 0, answered: () => 0};   // no AI ask under way: a page that never finishes loading
  const settle = async () => { for (let turn = 0; turn < 20; turn++) await new Promise(resolve => setImmediate(resolve)); };
  mock.timers.enable({apis: ['setTimeout']});
  try {
    let result = null;
    const context = {newPage: async () => page, serviceWorkers: () => [{evaluate: async () => true}]};
    const run = fillJob({context, standIn, job: {id: 'j1', url: 'https://boards.example.com/j1'}, record: () => null, fillSeconds: 5, settleMs: 0}).then(done => { result = done; });
    for (let second = 0; second < 40 && !result; second++) { await settle(); mock.timers.tick(1000); }
    await settle(); mock.timers.tick(0); await run;
    assert.deepEqual([result.state, result.wall], ['failed', 'timeout']);
  } finally { mock.timers.reset(); }
});

test('a form that opens just after the extension looked idle is still filled, not judged "no form"', async () => {
  const {fillJob} = await import('../../../ready-fill/fill-job.mjs');
  // The size probe of 23 Dec 2026 (4 vCPU): the posting's pass reported 0 filled, both idle looks fell in the gap before the form's own page was read, and the run ended 17 s in with the read under way.
  let second = 0;
  const page = {evaluate: async () => false, goto: async () => {}, close: async () => {}, waitForFunction: async () => { throw new Error('no panel'); }};
  const standIn = {started: () => true, outcome: () => ({filled: second >= 9 ? 12 : 0, left: 0}), role: () => 'form', asking: () => 0, answered: () => 0};
  const settle = async () => { for (let turn = 0; turn < 20; turn++) await new Promise(resolve => setImmediate(resolve)); };
  mock.timers.enable({apis: ['setTimeout']});
  try {
    let result = null;
    const context = {newPage: async () => page, serviceWorkers: () => [{evaluate: async () => second >= 4 && second < 9}]};   // idle at 1-3 s, at work on the form from 4 s to 9 s
    const run = fillJob({context, standIn, job: {id: 'j1', url: 'https://boards.example.com/j1'}, record: () => null}).then(done => { result = done; });
    for (; second < 40 && !result; second++) { await settle(); mock.timers.tick(1000); }
    await settle(); await run;
    assert.deepEqual([result.state, result.filled], ['prepared', 12]);
  } finally { mock.timers.reset(); }
});

test('a form left unfinished tells the site which required questions are empty, and nothing that was typed', {timeout: 20000}, async () => {
  const {runNight} = await import('../../../ready-fill/night.mjs');
  const trace = [{label: 'First name', required: true, outcome: 'filled', source: 'you', value: 'Alex'}, {label: 'Do you hold any directorships?', required: true, type: 'radio', outcome: 'left', reason: 'no answer in the kit, Profile or your details', value: 'typed-secret'},
    {label: 'Pronouns', required: false, outcome: 'left'}];
  const form = [{field: 'aria:g3', label: 'Do you hold any directorships?', type: 'radio', required: true, filled: false, options: ['Yes', 'No']}];
  const results = [];
  const fetchImpl = async (url, init = {}) => {
    const route = new URL(url).pathname.replace('/api/ready/', '');
    if (route === 'result') results.push(init.body);
    return {status: 200, json: async () => (route === 'batch' ? {ok: true, night: '2026-10-18', contact: {}, facts: {}, jobs: [job('j1')]} : {ok: true, stop: false})};
  };
  const night = await runNight({chromium: fakeChromium({unfilled: 1, trace, debug: {form}}), site: 'https://site.example', token: 't', fetchImpl, fillSeconds: 2, settleMs: 0, record: () => null});
  assert.equal(results.length, 1);
  assert.deepEqual((({state, left, empty, gaps}) => ({state, left, empty, gaps}))(JSON.parse(results[0])), {state: 'partial', left: 1, empty: ['Do you hold any directorships?'], gaps: ['no_saved_answer:choice']});
  assert.deepEqual(night.nights.get('j1').open, [{label: 'Do you hold any directorships?', kind: 'choice', options: ['Yes', 'No']}], 'the hand-off to the person\'s app says how to ask it');
  assert.doesNotMatch(results[0] + JSON.stringify(night.nights.get('j1').open), /Alex|typed-secret/);
  await night.close();
});

test('an open question says how it is answered', async () => {
  const {openOf} = await import('../../../ready-fill/stand-in.mjs');
  const row = (label, type) => ({label, type, required: true, outcome: 'left'});
  const open = openOf({trace: [row('Why us?', 'textarea'), row('Your  country', 'combobox'), row('I agree', 'checkbox'), row('Diploma', 'file'), row('Level', 'button')], debug: {form: [{label: 'Level', options: [{label: 'Junior'}, 'Senior']}]}});
  assert.deepEqual(open.map(({label, kind, options}) => [label, kind, options]), [['Why us?', 'text', []], ['Your country', 'choice', []], ['I agree', 'tick', []], ['Diploma', 'file', []], ['Level', 'choice', ['Junior', 'Senior']]]);
  assert.deepEqual([openOf(), openOf({trace: 'x'})], [[], []]);
});

test('each field left empty says why and what kind as codes, never a word of the page', async () => {
  const {gapsOf} = await import('../../../ready-fill/stand-in.mjs');
  const row = (reason, type = 'text', more = {}) => ({label: 'Do you work at Acme?', required: true, outcome: 'left', type, reason, ...more});
  assert.deepEqual(gapsOf({trace: [row('demographic: your own choice', 'radio'), row('a detail of yours not saved yet (notice)'), row('answered no: left unchecked', 'checkbox'), row('something new about Alex at Acme'),
    row('legal/consent: always your choice', 'checkbox', {label: ''}), row('x', 'text', {required: false}), row('x', 'text', {outcome: 'filled'})]}), ['sensitive:choice', 'no_saved_detail:text', 'answered_no:tick', 'other:text', 'consent:tick']);
  assert.deepEqual([gapsOf(), gapsOf({trace: 'x'})], [[], []]);
  assert.equal(gapsOf({trace: Array(40).fill(row('x'))}).length, 12);
});

test('every reason the extension writes for an unfilled field has its own code, so a new one is not lost as "other"', async () => {
  const {gapsOf} = await import('../../../ready-fill/stand-in.mjs');
  const source = (await import('node:fs')).readFileSync(new URL('../../../../extension/page/fill-report.js', import.meta.url), 'utf8');
  const cv = source.split('\n').find(line => line.includes('reason: resumeAttached'));   // the CV's row chooses between two sentences
  const written = [...source.matchAll(/(?:reason = |const (?:NOT_TAKEN|COUNTRIES_DIFFER) = )'((?:[^'\\\n]|\\.)+)'/g), ...cv.matchAll(/'((?:[^'\\]|\\.)*)'/g)].map(found => found[1].replace(/\\'/g, "'")).filter(text => text.length > 12 && !text.includes('?'));
  const ofFilled = /^(preselected|from your CV|outline|drafted)/;   // notes on a filled field, never on an empty one
  const coded = written.filter(reason => !ofFilled.test(reason)).map(reason => [reason, gapsOf({trace: [{required: true, outcome: 'left', type: 'text', reason}]})[0]]);
  assert.ok(coded.length >= 14, `only ${coded.length} reasons found`);
  assert.deepEqual(coded.filter(([, code]) => code === 'other:text'), []);
});
