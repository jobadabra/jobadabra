// The fill's report says "CV: no place to attach it" only where a CV belongs: the real fillTab and page files on fictional pages, each judged as the extension keeps it (extension/account.js noteRole).
// Why (21 Dec 2026): all 5 such rows in two weeks of the owner's fills were a sign-in, a sign-up, an e-mail code or a job list, so the report blamed a missing CV slot that no page had.
import test from 'node:test';
import assert from 'node:assert/strict';
import {loadJsdom, openPage} from './helpers/page.js';
const JSDOM = await loadJsdom();
const API = 'https://fixture-api.example.test', url = 'https://application.example.test/page';

/** One whole fill of `html`, judged as `judged`, for a person with a CV. -> its CV row, in the summary and in the run sent to the app. */
async function cvRow(html, judged) {
  const dom = openPage(JSDOM, html, {url}), saved = {window: globalThis.window, document: globalThis.document, chrome: globalThis.chrome, fetch: globalThis.fetch};
  const session = judged ? {'role:77': {page: url, ...judged}} : {}, runs = [];
  try {
    Object.assign(globalThis, {window: dom, document: dom.document});
    globalThis.chrome = {runtime: {getManifest: () => ({version: 'fixture'})}, tabs: {get: async () => ({url})},
      storage: {session: {get: async key => ({[key]: session[key]}), set: async () => {}}, local: {get: async () => ({workerUrl: API, token: 'fictional'}), set: async () => {}}},
      scripting: {executeScript: async ({func, args}) => (func ? [{result: await func(...args || [])}] : [{}])}};
    globalThis.fetch = async (address, init) => {
      const at = new URL(address);
      assert.equal(at.origin, API, 'never the live app or a service');
      if (at.pathname === '/extension/run') runs.push(JSON.parse(init.body));
      return Response.json(at.pathname === '/extension/me' ? {contact: {email: 'ada@example.test', first_name: 'Ada'}, resume: {name: 'cv.pdf', type: 'application/pdf', data: 'JVBERi0='}} : {});
    };
    const {fillTab} = await import('../../extension/flow.js');
    const {judgedPage} = await import('../../extension/account.js');
    const summary = await fillTab({id: 77, url}, {workerUrl: API, token: 'fictional', clickDropdowns: false}, {useAI: false, judged: await judgedPage(77, url)});   // as background.js fillOpenedTabNow gives it
    const of = trace => trace.find(row => row.source === 'your CV')?.reason;
    assert.ok(Array.isArray(summary.trace), `the fill reported its fields: ${JSON.stringify(summary)}`);
    assert.equal(of(runs[0].trace), of(summary.trace), 'the run the app keeps says the same');
    return of(summary.trace);
  } finally { dom.close(); Object.assign(globalThis, saved); }
}

const MISSED = 'no place to attach it was found on this page', byFields = {role: 'form', byFields: true};
const EMAIL = '<label for="e">Email</label><input id="e" type="email" required>', FILTERS = '<label for="s">Search</label><input id="s" type="text"><label for="d">Department</label><input id="d" type="text"><label for="o">Office</label><input id="o" type="text">';
const NAME = '<label for="n">First name</label><input id="n" autocomplete="given-name">';
for (const [name, html, judged, expected] of [
  ['a sign-in page', `<form>${EMAIL}<button>Continue</button></form>`, {role: 'account'}, undefined],
  ['an e-mail code page', '<form><label for="c">Code</label><input id="c" required><button>Verify</button></form>', {role: 'account'}, undefined],
  ['a job list taken for its fields', `<form>${FILTERS}</form>`, byFields, undefined],
  ['an application form whose CV slot was not found', `<form>${EMAIL}<div>Drop your CV here</div><button>Apply</button></form>`, {role: 'form'}, MISSED],
  ['a form on the posting itself, taken for its fields', `<form>${NAME}${FILTERS}<div>Drop your CV here</div></form>`, byFields, MISSED],
  ['a page nobody judged', `<form>${EMAIL}</form>`, null, MISSED],
]) test(`${name}: ${expected ? 'says no place for the CV was found' : 'says nothing about a CV'}`, {skip: !JSDOM}, async () => {
  assert.equal(await cvRow(html, judged), expected);
});
