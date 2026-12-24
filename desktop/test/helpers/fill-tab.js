// One tab's fill played through the extension's own code with Chrome and HTTP faked: shared by the fill characterization test and the journeys.
import assert from 'node:assert/strict';
import {fillTab, PAGE_FILES} from '../../../extension/flow.js';
import {crashCopyWritten, pushDecisions} from '../../../extension/log.js';
import {disarmRecordUpdate} from '../../../extension/ladder/record-update.js';

export const TAB = {id: 719, url: 'https://forms.example.test/apply#step'};
export const PROFILE = {first_name: 'Ada'};
export const RESUME = {name: 'cv.pdf'};
export const QUESTION = {field: 'q', label: 'Availability', type: 'text', required: true};
export const AI = {answers: [{field: 'q', value: 'Soon', confidence: 'high'}], eligible: true, usd: 0.02, cover_letter: 'AI letter'};
export const CONFIG = {workerUrl: 'https://fake.invalid', token: 'fake', repairAct: false};
// The app's fill switches (Settings → Apply → Filling), asked first on every fill (extension/fill-settings.js).
export const FILLING = {ok: true, checkEligibility: true, clickDropdowns: false, acceptConsents: true, testMode: false};
// Why-changed: the app always says the Consent boxes setting; a missing value now means the person decides (23 Dec 2026).
export const ME = {contact: PROFILE, resume: RESUME, acceptConsents: true};
// The first pass always says what is kept of the person's answers, an empty list too: the page then forgets the last fill's list, so the next job on the same page never gets them (app-core/test/fill-person-wins.test.js).
export const NOTHING_KEPT = {...RESUME, keptAnswers: []};

// Chrome and HTTP are the boundaries: page callbacks run against these deterministic page helpers.
export async function run(options = {}, scenario = {}) {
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
    if (path === '/extension/answer' && scenario.app) return scenario.app(body);   // the app's own entry instead of a canned reply
    if (path === '/extension/answer' && body.drafts) { if (!scenario.drafts) throw new Error('no second reply'); return new Response(JSON.stringify(scenario.drafts), {status: 200}); }   // the drafted answers, once checked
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
