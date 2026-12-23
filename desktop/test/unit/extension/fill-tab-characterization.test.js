// Characterizes one tab's fill ordering, arguments, stops, retries and reports without any live services.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fillTab, PAGE_FILES} from '../../../../extension/flow.js';
import {crashCopyWritten, pushDecisions} from '../../../../extension/log.js';
import {disarmRecordUpdate} from '../../../../extension/ladder/record-update.js';

const TAB = {id: 719, url: 'https://forms.example.test/apply#step'};
const PROFILE = {first_name: 'Ada'};
const RESUME = {name: 'cv.pdf'};
const QUESTION = {field: 'q', label: 'Availability', type: 'text', required: true};
const AI = {answers: [{field: 'q', value: 'Soon', confidence: 'high'}], eligible: true, usd: 0.02, cover_letter: 'AI letter'};
const CONFIG = {workerUrl: 'https://fake.invalid', token: 'fake', repairAct: false};
// The app's fill switches (Settings → Apply → Filling), asked first on every fill (extension/fill-settings.js).
const FILLING = {ok: true, checkEligibility: true, clickDropdowns: false, acceptConsents: true, testMode: false};
// Why-changed: the app always says the Consent boxes setting; a missing value now means the person decides (23 Dec 2026).
const ME = {contact: PROFILE, resume: RESUME, acceptConsents: true};
// The first pass always says what is kept of the person's answers, an empty list too: the page then forgets the last fill's list, so the next job on the same page never gets them (app-core/test/fill-person-wins.test.js).
const NOTHING_KEPT = {...RESUME, keptAnswers: []};

// Chrome and HTTP are the boundaries: page callbacks run against these deterministic page helpers.
async function run(options = {}, scenario = {}) {
  const saved = {chrome: globalThis.chrome, fetch: globalThis.fetch, window: globalThis.window, document: globalThis.document};
  const calls = [], fills = [], steps = [], requests = [], session = {...scenario.cache}, local = {...scenario.legacySettings};
  const form = scenario.form || [QUESTION];
  let fillCount = 0;
  const record = (name, value) => { calls.push(name); return value; };
  const page = {
    __jobadabraDescribeForm: settled => {
      if (!settled && fillCount && scenario.rereadError) throw new Error('fixture form disappeared');
      return record(settled ? 'settled form' : 'form', structuredClone(settled ? scenario.finalForm ?? [] : fillCount ? scenario.afterFirst ?? form : form));
    },
    __jobadabraCheckboxQuestions: () => [],
    __jobadabraProfileEntries: () => record('profile fields', scenario.profileEntries || []),
    __jobadabraPageText: () => record('page text', 'Fictional posting'),
    __jobadabraControls: {fingerprints: () => record('fingerprints', scenario.prints || [])},
    __jobadabraUpload: {cvCandidates: () => record('upload titles', scenario.titles || [])},
    __jobadabraExtensionFill: (...args) => {
      fills.push(structuredClone(args)); record('fill'); fillCount++;
      if (scenario.fillError) return scenario.fillError;
      if (scenario.heldPass === fillCount) return {held: true};
      return {filled: fillCount === 1 ? 1 : 2, unfilledRequired: 1, todo: ['Review'], trace: structuredClone(scenario.trace || [])};
    },
    __jobadabraArmedCount: () => record('armed', 0),
    __jobadabraSnapshots: (...args) => { record('snapshots'); scenario.onSnapshots?.(...args); return {q: 'scrubbed'}; },
    __jobadabraRetypeWiped: ms => record(`retype ${ms}`, ms ? scenario.retyped || 0 : 0),
    __jobadabraRetypeGaveUp: () => record('gave up', []),
    __jobadabraReadBack: {pass: () => record('read back', scenario.readBack || [])},
    __jobadabraAttempts: {drain: () => record('drain', scenario.spent || []), summary: () => record('tries', scenario.tries || null)},
  };
  globalThis.window = page;
  globalThis.document = {documentElement: {dataset: {}}, getElementById: () => null, getElementsByName: () => []};
  globalThis.chrome = {
    runtime: {getManifest: () => ({version: 'test'})},
    tabs: {get: async () => ({url: scenario.moved ? 'https://forms.example.test/next' : TAB.url})},
    storage: {
      session: {get: async key => (String(key).startsWith('fill:') ? record('cache', {[key]: session[key]}) : {[key]: session[key]}), set: async values => { Object.assign(session, values); }},
      local: {get: async () => ({...CONFIG, ...local}), set: async values => { Object.assign(local, values); }},
    },
    scripting: {executeScript: async ({func, args = [], files, target, world}) => {
      assert.equal(target.tabId, TAB.id);
      if (files) {
        record(files[0] === 'guard-bridge.js' ? 'bridge' : 'inject');
        if (files[0] !== 'guard-bridge.js') {
          assert.deepEqual(files, PAGE_FILES); assert.equal(world, 'MAIN');
          if (scenario.injectError) throw new Error('injection refused');
        } else { assert.equal(target.allFrames, true); if (scenario.bridgeError) throw new Error('bridge refused'); }
        return [{}];
      }
      if (scenario.tabClosed && func.toString().includes('__jobadabraPageText')) throw new Error(`No tab with id: ${TAB.id}.`);
      if (func.name === 'onTop') return [{result: null}];
      if (func.name === 'openClosedSections') return [{result: record('sections', 0)}];
      if (func.name === 'markCardId') record('card id');
      return [{result: await func(...args)}];
    }},
  };
  globalThis.fetch = async (url, init) => {
    assert.equal(new URL(url).origin, 'https://fake.invalid', 'all requests stay in the fake transport');
    const path = new URL(url).pathname, body = init?.body && JSON.parse(init.body);
    requests.push({path, body, method: init?.method, headers: init?.headers});
    if (path !== '/extension/log') record(path);
    if (path === '/extension/answer' && scenario.aiError) throw new Error('offline answer');
    const replies = {'/extension/fill-settings': {...FILLING, ...scenario.filling}, '/extension/me': scenario.me ?? ME, '/extension/answer': scenario.ai ?? AI,
      '/extension/aliases': {aliases: ['meaning']}, '/extension/recipes': {recipes: {shape: 'recipe'}},
      '/extension/pick-upload': {title: 'CV document'}, '/extension/run': {id: 'run-id', url: 'https://fake.invalid/run'}};
    return new Response(JSON.stringify(replies[path] || {}), {status: 200});
  };
  try {
    let result, error;
    try { result = await fillTab(TAB, {...CONFIG, ...scenario.config}, {...options, onStep: text => steps.push(text)}); }
    catch (caught) { error = caught; }
    await pushDecisions();
    await crashCopyWritten();   // the push never waits for storage: the stored copy is read after its own write
    return {result, error, calls, fills, steps, requests, session, page,
      decisions: (local['jp-decisions'] || []).map(({text, fields}) => ({text, fields})),
      run: requests.find(request => request.path === '/extension/run')?.body};
  } finally {
    disarmRecordUpdate(TAB.id);
    Object.assign(globalThis, saved);
  }
}

// Dropping an injection, changing a fill argument, or moving verification ahead of typing breaks this sequence.
test('AI off: inject, fill, verify and report in order, preserving arguments and result', async () => {
  const got = await run({useAI: false, jobUrl: 'https://posting.example.test/job#anchor'}, {cache: {[`session:${TAB.id}`]: 'a191'}});   // A191: a tab the app opened knows its session
  assert.ifError(got.error);
  assert.deepEqual(got.calls, ['/extension/fill-settings', '/extension/event', 'sections', 'inject', 'bridge', 'fingerprints', '/extension/aliases', 'upload titles', '/extension/me', 'form', 'fill', 'armed', 'snapshots', 'retype 15000', 'settled form', 'gave up', 'read back', 'drain', 'tries', 'retype 0', 'card id', '/extension/event', '/extension/run']);
  assert.deepEqual(got.fills, [[[], PROFILE, NOTHING_KEPT, '', true]]);
  assert.deepEqual(got.steps, ['Reading the form…', 'Filling the form…']);
  const {card, ...result} = got.result;
  assert.deepEqual(result, {filled: 1, unfilledRequired: 0, todo: ['Review'], trace: [], usd: undefined, aiError: null, coverLetter: undefined, aiEligible: null, forced: ''});
  assert.equal(card.ai, 'off'); assert.equal(card.kit, false);
  assert.equal(got.run.url, 'https://posting.example.test/job'); assert.equal(got.run.pageUrl, TAB.url);
  assert.deepEqual(got.run.debug.steps.map(item => item.step), ['filled the page']);
  assert.deepEqual(got.requests.filter(item => item.path === '/extension/event').map(item => item.body), [
    {type: 'fill-started', url: 'https://posting.example.test/job', session: 'a191', tab: TAB.id}, {type: 'fill-done', url: 'https://posting.example.test/job', session: 'a191', tab: TAB.id, filled: 1, left: 1}]);
  assert.equal(got.requests.find(item => item.path === '/extension/run').headers.Authorization, 'Bearer fake');
});

test('no kit: ask before the first fill, await afterwards, then fill only the AI answers and cache them', async () => {
  const got = await run();
  assert.ifError(got.error);
  assert.deepEqual(got.calls.filter(item => ['fill', '/extension/answer', 'cache', 'page text'].includes(item)), ['cache', 'page text', 'fill', '/extension/answer', 'fill']);
  assert.deepEqual(got.fills, [[[], PROFILE, NOTHING_KEPT, '', true], [[{...AI.answers[0], question: 'Availability', source: 'Claude (on the page)'}], {}, null, 'AI letter', true]]);
  assert.deepEqual(got.steps, ['Reading the form…', 'Filling the form…', "AI is answering 1 required question and checking you're eligible…"]);
  assert.deepEqual(got.session['fill:719'], {url: 'https://forms.example.test/apply', ai: AI, test: false, asked: ['q']});
  assert.equal(got.result.filled, 3); assert.equal(got.result.usd, 0.02); assert.equal(got.result.coverLetter, 'AI letter');
  assert.deepEqual(got.run.debug.steps.map(item => item.step), ['read the form', 'filled the page', 'AI answered (after the fill)', "filled the AI's answers"]);
  assert.ok(got.decisions.some(item => item.text === 'first fields filled' && item.fields.waiting === 1));
});

test('kit answers are mapped with review confidence and no AI call for covered fields', async () => {
  const got = await run({kitAnswers: [{field: 'q', answer: 'Tomorrow', question: 'Availability', needs_review: true, category: 'fact', declares: 'none'}]});
  assert.ifError(got.error);
  assert.deepEqual(got.fills[0][0], [{field: 'q', value: 'Tomorrow', question: 'Availability', source: 'kit', confidence: 'low', category: 'fact', declares: 'settled'}]);
  assert.equal(got.requests.some(item => item.path === '/extension/answer'), false);
  assert.equal(got.result.card.kit, true);
});

// Claude review on #4991: an older kit says nothing about declarations (`declares` missing), so what can be one by the form's shape is typed only when an AI judged it; the rest is typed as before.
test('an older kit: a choice is asked of the AI, and with the AI off, or failing, offered and never typed; one marked a declaration is not even offered', async () => {
  const form = [{...QUESTION, label: 'Can you travel?', type: 'select', options: ['Yes', 'No']}];
  const kitAnswers = [{field: 'q', answer: 'No', question: 'Can you travel?', category: 'fact'}];
  const offer = {field: 'q', value: 'No', question: 'Can you travel?', source: 'kit', confidence: 'low', category: 'fact', use: 'propose'};
  const asked = await run({kitAnswers, hasKit: true}, {form});
  assert.deepEqual([asked.fills[0][0], asked.fills[1][0][0].source], [[], 'Claude (on the page)']);
  const off = await run({kitAnswers, hasKit: true, useAI: false}, {form});
  assert.deepEqual(off.fills.map(fill => fill[0]), [[offer]]);
  const failed = await run({kitAnswers, hasKit: true}, {form, aiError: true});
  assert.deepEqual(failed.fills.map(fill => fill[0]), [[], [offer]]);
  const person = await run({kitAnswers: [{...kitAnswers[0], declares: 'person'}], hasKit: true, useAI: false}, {form});
  assert.deepEqual(person.fills.map(fill => fill[0]), [[]]);
});

test('an older kit: an ordinary answer is typed, with the AI on (no call) and off', async () => {
  const form = [{...QUESTION, label: 'Notice period', type: 'text', options: []}], kitAnswers = [{field: 'q', answer: '3 months', question: 'Notice period', category: 'fact'}];
  for (const useAI of [true, false]) {
    const got = await run({kitAnswers, hasKit: true, useAI}, {form});
    assert.deepEqual(got.fills.map(fill => fill[0].map(each => [each.value, each.use])), [[['3 months', undefined]]], `AI ${useAI ? 'on' : 'off'}`);
    assert.equal(got.requests.some(item => item.path === '/extension/answer'), false);
  }
});

test('hasKit with no matching answers fills first and asks later without the eligibility stop', async () => {
  const got = await run({hasKit: true}, {ai: {...AI, eligible: false}});
  assert.ifError(got.error);
  assert.deepEqual(got.calls.filter(item => ['fill', '/extension/answer'].includes(item)), ['fill', '/extension/answer', 'fill']);
  assert.equal(got.fills[1][3], ''); assert.equal(got.result.ineligible, undefined);
  assert.equal(got.session['fill:719'], undefined);
  assert.equal(got.steps[2], 'AI is answering 1 required question…');
});

const cached = ai => ({'fill:719': {url: 'https://forms.example.test/apply', ai, test: false, asked: ['q']}});
test('reuse accepts cached answers in the first pass without asking again', async () => {
  const got = await run({}, {cache: cached(AI)});
  assert.deepEqual(got.fills[0][0], [{...AI.answers[0], source: 'Claude (on the page)'}]);
  assert.equal(got.fills.length, 1); assert.equal(got.requests.some(item => item.path === '/extension/answer'), false);
});

test('reuse false asks again despite cached answers', async () => {
  const got = await run({reuse: false}, {cache: cached(AI)});
  assert.equal(got.calls.includes('cache'), false); assert.equal(got.fills.length, 2);
});

for (const cache of [true, false]) {
  test(`ineligible ${cache ? 'cached' : 'later'} answer stops at the original boundary`, async () => {
    const ai = {...AI, eligible: false, eligibility_note: 'Needs a permit'};
    const got = await run({}, {ai, cache: cache ? cached(ai) : {}});
    assert.ifError(got.error);
    assert.equal(got.result.ineligible, true); assert.equal(got.result.note, 'Needs a permit');
    assert.equal(got.result.partly, cache ? undefined : true); assert.equal(got.result.usd, cache ? 0 : 0.02);
    assert.equal(got.fills.length, cache ? 0 : 1); assert.equal(got.run, undefined);
  });
  test(`force keeps filling after an ineligible ${cache ? 'cached' : 'later'} answer`, async () => {
    const ai = {...AI, eligible: false};
    const got = await run({force: true}, {ai, cache: cache ? cached(ai) : {}});
    assert.ifError(got.error); assert.equal(got.result.ineligible, undefined);
    assert.equal(got.result.forced, 'fill anyway'); assert.ok(got.run);
  });
}

test('eligibility setting off preserves filling and the verdict', async () => {
  const got = await run({}, {ai: {...AI, eligible: false}, filling: {checkEligibility: false}});
  assert.ifError(got.error); assert.equal(got.result.ineligible, undefined); assert.ok(got.run);
});

test('explicit cover letter wins and approved PDF and consent setting travel with the resume', async () => {
  const me = {...ME, coverLetterText: 'Saved letter', coverLetterFile: {name: 'letter.pdf'}, coverLetterStatus: {state: 'approved'}, acceptConsents: false};
  const got = await run({coverLetter: 'Explicit letter', me});
  assert.deepEqual(got.fills[0].slice(1), [PROFILE, {...NOTHING_KEPT, coverLetterFile: me.coverLetterFile, coverLetterStatus: me.coverLetterStatus}, 'Explicit letter', false]);
  assert.equal(got.fills[1][3], 'Explicit letter'); assert.equal(got.fills[1][4], false);
  assert.equal(got.calls.includes('/extension/me'), false);
});

test('page refuses injection: reject before reading details or filling', async () => {
  const got = await run({}, {injectError: true});
  assert.equal(got.error.message, 'injection refused'); assert.deepEqual(got.calls, ['/extension/fill-settings', '/extension/event', 'sections', 'inject']);
  assert.deepEqual(got.steps, ['Reading the form…']); assert.equal(got.run, undefined);
});

test('isolated bridge failure is optional; recipes, aliases and upload choice still arrive before the fill', async () => {
  const got = await run({useAI: false}, {bridgeError: true, prints: ['shape'], titles: ['Import', 'CV document']});
  assert.ifError(got.error); assert.deepEqual(got.page.__jobadabraRecipes, {shape: 'recipe'});
  assert.deepEqual(got.page.__jobadabraAliases, ['meaning']); assert.deepEqual(got.page.__jobadabraUploadChoice, {resume: 'CV document'});
  assert.ok(got.calls.indexOf('/extension/recipes') < got.calls.indexOf('fill'));
});

test('fill leaves required fields: snapshot, retype, settle and report the page outcome', async () => {
  const trace = [{field: 'q', label: 'Availability', type: 'text', required: true, outcome: 'left', reason: 'answer given, but the field did not take it'}];
  const got = await run({useAI: false}, {trace, finalForm: [QUESTION], retyped: 2, onSnapshots: (targets, secrets) => {
    assert.deepEqual(targets, [{label: 'Availability', field: 'q'}]); assert.deepEqual(secrets, ['Ada']);
  }});
  assert.ifError(got.error); assert.equal(got.result.unfilledRequired, 1); assert.equal(got.result.trace[0].outcome, 'left');
  assert.equal(got.result.card.causes.not_taken, 1); assert.deepEqual(got.run.snapshots, {q: 'scrubbed'});
  assert.equal(got.run.debug.steps[1].step, 'typed 2 boxes again that the page emptied');
});

test('AI failure after first fill is reported, leaving the first pass intact', async () => {
  const got = await run({}, {aiError: true});
  assert.ifError(got.error); assert.equal(got.result.aiError, 'offline answer'); assert.equal(got.result.filled, 1);
  assert.deepEqual(got.run.debug.errors, ['Claude (after the fill): offline answer']);
});

for (const heldPass of [1, 2]) test(`held page at pass ${heldPass} stops before verification`, async () => {
  const got = await run({}, {heldPass});
  assert.deepEqual(got.result, {held: true, layer: null, note: 'a dialog covers the form', usd: 0});
  assert.equal(got.calls.includes('snapshots'), false); assert.equal(got.run, undefined);
});

test('errored page fill returns its error before dropdowns or verification', async () => {
  const got = await run({useAI: false}, {fillError: {error: 'broken control', pageError: 'at control'}});
  assert.deepEqual(got.result, {error: 'broken control', pageError: 'at control', filled: 0, trace: [], todo: [], usd: 0});
  assert.equal(got.calls.includes('armed'), false); assert.equal(got.run, undefined);
});

test('dropdowns on uses the shared debugger turn even when no menu is armed', async () => {
  const got = await run({useAI: false}, {filling: {clickDropdowns: true}});
  assert.ifError(got.error); assert.deepEqual(got.steps, ['Reading the form…', 'Filling the form…', 'Choosing the drop-down answers…']);
  assert.deepEqual(got.run.debug.steps.map(item => item.step), ['filled the page', 'clicked dropdowns']);
});

test('an early ask keeps its eligibility result but skips fields filled on the first pass', async () => {
  const optional = {field: 'opt', label: 'Extra details', type: 'text', required: false};
  const got = await run({}, {form: [QUESTION, optional], afterFirst: [{...QUESTION, filled: true}, optional]});
  assert.ifError(got.error);
  assert.deepEqual(got.requests.filter(item => item.path === '/extension/answer').map(item => item.body.fields.map(row => row.field)), [['q', 'opt']]);
  assert.equal(got.steps[2], "AI is answering 1 optional question and checking you're eligible…");
  assert.equal(got.fills.length, 1, 'the result for a newly filled field must not overwrite it');
  assert.equal(got.result.aiEligible, true);
});


test('a failed post-fill read reports why no answers were applied and preserves the eligibility result', async () => {
  const got = await run({}, {rereadError: true});
  assert.ifError(got.error);
  assert.equal(got.result.aiEligible, true);
  assert.equal(got.result.aiError, 'the form could not be read after the first fill');
  assert.equal(got.fills.length, 1);
  assert.equal(got.requests.filter(item => item.path === '/extension/answer').length, 1);
  assert.equal(got.session[`fill:${TAB.id}`], undefined);
});

test('a pending answer follows one regenerated field ID and leaves duplicate labels alone', async () => {
  const other = {field: 'u', label: 'Project code', type: 'text'};
  const got = await run({}, {form: [QUESTION, other], afterFirst: [
    {...QUESTION, field: 'q-new'}, {...other, field: 'u-new'}, {...other, field: 'u-other'},
  ], ai: {...AI, answers: [...AI.answers, {field: 'u', value: 'Fabricated code'}]}});
  assert.ifError(got.error);
  assert.equal(got.steps[2], "AI is answering 1 required question and checking you're eligible…");
  assert.deepEqual(got.fills[1][0].map(({field, value}) => [field, value]), [['q-new', 'Soon']]);
  assert.equal(got.requests.filter(item => item.path === '/extension/answer').length, 1);
});

test('a pending contact correction reaches the page ownership check without raising the open count', async () => {
  const contact = {field: 'contact-name', label: 'Preferred First & Last Name', type: 'text'};
  const correction = {field: contact.field, value: 'Ada Tester', use: 'fill', category: 'contact'};
  const got = await run({}, {form: [QUESTION, contact], afterFirst: [QUESTION, {...contact, filled: true}],
    profileEntries: [{field: contact.field}], ai: {...AI, answers: [...AI.answers, correction]}});
  assert.ifError(got.error);
  assert.equal(got.steps[2], "AI is answering 1 required question and checking you're eligible…");
  assert.deepEqual(got.fills[1][0].map(({field, value}) => [field, value]), [['q', 'Soon'], ['contact-name', 'Ada Tester']]);
});

test('a pending custom dropdown answer follows the regenerated custom control', async () => {
  const custom = {...QUESTION, type: 'select', custom: true, options: ['Soon', 'Later']};
  const native = {...custom, field: 'q-native', custom: false};
  const got = await run({}, {form: [custom], afterFirst: [{...custom, field: 'q-custom'}, native]});
  assert.ifError(got.error);
  const asks = got.requests.filter(item => item.path === '/extension/answer');
  assert.equal(asks.length, 1);
  assert.equal(asks[0].body.fields[0].type, 'combobox');
  assert.equal(got.steps[2], "AI is answering 1 required question and checking you're eligible…");
  assert.deepEqual(got.fills[1][0].map(({field, value}) => [field, value]), [['q-custom', 'Soon']]);
});

test('a failed kit reread reports the form error without starting an answer request', async () => {
  const got = await run({hasKit: true}, {rereadError: true});
  assert.ifError(got.error);
  assert.equal(got.result.aiError, 'the form could not be read after the first fill');
  assert.equal(got.fills.length, 1);
  assert.equal(got.requests.filter(item => item.path === '/extension/answer').length, 0);
});


test('an unavailable settings endpoint keeps the saved consent opt-out in both fill passes', async () => {
  const got = await run({}, {filling: {ok: false}, legacySettings: {acceptConsents: false},
    me: {...ME, acceptConsents: true}});
  assert.ifError(got.error);
  assert.deepEqual(got.fills.map(args => args[4]), [false, false]);
});


test('a tab closed while gathering question context does not become an AI error', async () => {
  const {result, error, requests} = await run({}, {tabClosed: true});
  assert.equal(error, undefined);
  assert.ok(result);
  assert.equal(result.aiError, null);
  assert.ok(!requests.some(item => item.path === '/extension/answer'));
});

// A71, 21 Dec 2026: a wrong "No" to the right to work could be typed from the kit with no second reading.
test('a kit\'s knockout answer is asked of the AI, never typed from the kit; with the AI off, or failing, it is offered', async () => {
  const form = [{...QUESTION, label: 'Do you have the right to work in France?', type: 'radio', options: ['Yes', 'No']}];
  const kitAnswers = [{field: 'q', answer: 'No', question: form[0].label, category: 'knockout', declares: 'none'}];
  const offered = got => got.fills.map(fill => fill[0].map(each => [each.value, each.source, each.use]));
  const asked = await run({kitAnswers, hasKit: true}, {form});
  assert.deepEqual([asked.fills[0][0], asked.fills[1][0][0].source], [[], 'Claude (on the page)']);
  assert.deepEqual(offered(await run({kitAnswers, hasKit: true, useAI: false}, {form})), [[['No', 'kit', 'propose']]]);
  assert.deepEqual(offered(await run({kitAnswers, hasKit: true}, {form, aiError: true})), [[], [['No', 'kit', 'propose']]]);
});
