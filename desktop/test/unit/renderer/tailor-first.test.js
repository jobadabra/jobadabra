// Tailor CV where the person decides (owner, 13 Dec 2026): the pill is a button, one run per job, and "Tailor your CV first?" before Apply. Drives the real Jobs rows.
// Safety: closed, or a tailoring that failed, starts no application: nothing goes out with the main CV when a tailored one was asked for.
import assert from 'node:assert/strict';
import {beforeEach, test} from 'node:test';
import {answerPopup, install} from '../../tiny-dom.js';

install();
const realInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => realInterval(...args).unref();
const doc = globalThis.document, found = doc.getElementById.bind(doc);
doc.getElementById = id => {
  let node = found(id);
  if (!node) {
    node = doc.createElement('div'); node.id = id; doc.body.append(node);
    if (id.startsWith('nav-')) { const dot = doc.createElement('span'); dot.className = 'nav-dot'; node.append(dot); }
  }
  return node;
};
const $ = id => doc.getElementById(id), calls = [];
let tailored = {ok: true}, held = Promise.resolve(), browser = {step: 'ready'};
globalThis.window.pilot = new Proxy({
  backgroundBrowserState: async () => browser, backgroundBrowserStart: async () => ({step: 'download', bytes: 0, total: 1}),
  applyReadiness: async () => ({kit: {ok: true}, check: null}),
  applyOne: async url => { calls.push(['apply', url]); return {background: true, ok: true, message: 'Queued.'}; },
  tailorCv: async (code, name, url, options) => { calls.push(['tailor', code, options]); await held; return tailored; },
  saveSettings: async patch => { calls.push(['save', patch.tailorOffer]); return {...shared.state.settings, ...patch}; },
}, {get: (all, key) => all[key] || (async () => null)});
const {shared} = await import('../../../renderer/pages/shared.js');
const {jobsState} = await import('../../../renderer/pages/jobs-state.js');
const {renderJobs} = await import('../../../renderer/pages/jobs-render.js');
const {wireRowApply} = await import('../../../renderer/pages/jobs-apply-row.js');
const {showBrowserProgress} = await import('../../../renderer/pages/browser-progress.js');
const {sayRefused, toastMessage} = await import('../../../renderer/pages/startup.js');
const {tailorRun} = await import('../../../renderer/tailor-run.js');
const {offerAfter, offerFor, offerOn} = await import('../../../renderer/tailor-offer.js');
wireRowApply({startedApplying: () => {}, confirm: async () => true, toastMessage, sayRefused});

const make = (more = {}) => ({url: 'https://jobs.example.test/one', code: 'one', title: 'Engineer', company: 'Acme', stage: 'Kit ready', status: 'saved', kit: true, skills: [], fit: 70, fit_detail: {evidence: {reachable: 78}}, ...more});
function draw(more) {
  const job = make(more);
  shared.allJobs = [job]; jobsState.filters = ['saved']; jobsState.statFilter = null;
  $('sort-by').value = 'best'; $('filter-text').value = ''; $('toasts').replaceChildren();
  renderJobs();
  return job;
}
const row = () => $('jobs-body').querySelector('.job-row'), pill = () => row().querySelector('.gain-button');
const settle = () => new Promise(resolve => setImmediate(resolve));
async function apply(yes) {   // true: Tailor and apply; false: Apply as is; nothing: no question comes
  const done = row().querySelector('button.row-main').listeners.click[0]({}); await settle(); if (yes !== undefined) await answerPopup(yes); await done; }
const did = () => calls.map(([what]) => what).filter(what => what !== 'save');
beforeEach(() => { calls.length = 0; tailored = {ok: true}; held = Promise.resolve(); shared.openedInChrome.clear(); shared.state = {settings: {}}; });

test('the pill is a button that tailors, busy while it runs; a second press joins the same run; won points are no button', async () => {
  let go; held = new Promise(resolve => { go = resolve; });
  const job = draw();
  assert.match(pill().textContent, /\+8 · Tailor CV/);
  pill().click(); await settle(); renderJobs();
  assert.equal(pill().disabled, true);
  const again = tailorRun(job); go(); await again;
  assert.deepEqual(did(), ['tailor']); assert.equal(job.tailored, true);
  draw({tailored: true, fit: 78, fit_detail: {evidence: {before: 70}}});
  assert.equal(pill(), null); assert.match(row().textContent, /\+8 from tailoring/);
});

test('Tailor and apply: the CV first, its window closed, then the application', async () => {
  draw(); await apply(true);
  assert.deepEqual(did(), ['tailor', 'apply']); assert.deepEqual(calls.find(([what]) => what === 'tailor')[2], {show: false});
});

test('closed with ×, or the tailoring failed: no application starts, and the failure says why', async () => {
  draw(); const pressed = row().querySelector('button.row-main').listeners.click[0]({}); await settle();
  doc.querySelector('.own-popup .icon-button').click(); await pressed;
  assert.deepEqual(calls, []);
  tailored = {ok: false, error: 'The posting has no text'};
  draw(); await apply(true);
  assert.deepEqual(did(), ['tailor']); assert.match($('toasts').textContent, /Not applied[\s\S]*The posting has no text/);
});

test('a hidden-browser mode without its browser gets it before any question or tailoring; then the question, the CV and the application follow', async () => {
  const dialog = Object.assign($('apply-needs-dialog'), {open: false, showModal() { this.open = true; }, close() { this.open = false; }});
  browser = {step: 'none'}; showBrowserProgress(browser);
  shared.state = {settings: {apply: {mode: 'fill'}}}; draw();
  const done = row().querySelector('button.row-main').listeners.click[0]({});
  await settle(); await settle();
  assert.equal(dialog.open, true); assert.deepEqual(calls, []); assert.equal(doc.querySelector('.own-popup'), null);
  browser = {step: 'ready'}; showBrowserProgress(browser);
  await settle(); await settle();
  assert.equal(dialog.open, false);
  await answerPopup(true); await done;
  assert.deepEqual(did(), ['tailor', 'apply']);
});

test('Apply as is twice in a row: asked no more, said once, and the third Apply starts at once', async () => {
  draw(); await apply(false); draw(); await apply(false);
  assert.deepEqual(calls.filter(([what]) => what === 'save').map(([, offer]) => offer), [{off: false, asIs: 1}, {off: true, asIs: 0}]);
  assert.match($('toasts').textContent, /won’t ask this again/);
  draw(); await apply();
  assert.deepEqual(did(), ['apply', 'apply', 'apply']);
});

test('asked only when there is something to win and no tailored CV; a "Tailor and apply" starts the count again', () => {
  assert.equal(offerFor(make(), {}).possible, 8);
  for (const job of [make({tailored: true}), make({fit_detail: {}}), make({code: ''}), make({status: 'applied'}), make({stale: true})]) assert.equal(offerFor(job, {}), null);
  assert.equal(offerFor(make(), {tailorOffer: {off: true}}), null);
  assert.deepEqual(offerAfter({tailorOffer: {asIs: 1}}, 'tailor'), {tailorOffer: {off: false, asIs: 0}});
  assert.equal(offerOn(undefined), true);
});
