// "What was sent" under a confirmed application (renderer/pages/sent-list.js) through the real drawer, and one row for each document in the review (review-rows.js oncePerDocument).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
for (const name of ['setInterval', 'setTimeout']) { const real = globalThis[name]; globalThis[name] = (...args) => real(...args).unref(); }   // the pages' own timers must not hold the test open
globalThis.requestAnimationFrame = callback => setImmediate(callback);
const doc = globalThis.document, find = doc.getElementById.bind(doc);
Object.defineProperty(Object.getPrototypeOf(doc.createElement('button')), 'outerHTML', {configurable: true, get() { return `${this.tagName}|${this.className}|${this.textContent}|${!!this.disabled}`; }});
doc.getElementById = id => { const old = find(id); if (old) return old; const node = doc.createElement('div'); node.id = id; doc.body.append(node); return node; };
const row = (label, value, outcome = 'filled') => ({label, value, outcome, required: true, source: 'profile'}), opened = [];
let runs = [];
const known = {onLiveEvent: () => {}, formFills: async () => ({runs}), formFiles: async () => ['Ada_CV.pdf'], formFileOpen: async (_, name) => { opened.push(name); return {ok: true}; }};
globalThis.window.pilot = new Proxy(known, {get: (all, key) => all[key] || (async () => null)});
const {renderLive, closeLive} = await import('../../../renderer/pages/session-live.js');
const {oncePerDocument} = await import('../../../renderer/review-rows.js');
await import('../../quiet-menu.js');
const tick = async () => { for (let i = 0; i < 12; i += 1) await new Promise(done => setImmediate(done)); };
const run = (url, fields, id = 'r') => ({id, url, fields: {started: '2026-12-23T10:00:00Z', data: {fields}}});
const itemOf = (id, url) => ({id, kind: 'form', url, company: 'Northwind', title: 'Engineer', background: {mode: 'fill', state: 'receipt_confirmed', submittedAt: 5, receiptAt: 6}});
const lines = () => [...doc.querySelectorAll('.sent-list .rv-row')].map(line => line.textContent);

test('the answers are listed under the confirmed card, the CV opens by its name', async t => {
  t.after(closeLive);
  runs = [run('https://jobs.example.test/a', [row('First name', 'Ada'), row('Resume/CV *', 'Ada_CV.pdf'), row('Cover Letter', 'Dear team'), row('Website', '', 'left')])];
  renderLive(itemOf('a', 'https://jobs.example.test/a'), {}); await tick();
  assert.deepEqual(lines(), ['First nameAda', 'CVAda_CV.pdf', 'Cover LetterDear team']);
  assert.equal(doc.querySelector('.sent-list .rv-head').textContent, 'What was sent3 answers');
  const link = doc.querySelector('.sent-list a');
  link.dispatch('click', {preventDefault() {}}); await tick();
  assert.deepEqual(opened, ['Ada_CV.pdf']);
  assert.equal(doc.querySelectorAll('.sent-list button').length, 0, 'to read only');
});

test('the record is found by the job\'s id under another address, and never when two jobs share it', async t => {
  t.after(closeLive);
  const id = '5114768008', job = `https://jobs.example.test/x?gh_jid=${id}`;
  runs = [run(`https://boards.example.test/x/jobs/${id}`, [row('City', 'Zurich')])];
  renderLive(itemOf('b', job), {}); await tick();
  assert.deepEqual(lines(), ['CityZurich']);
  closeLive();
  runs = [run(`https://boards.example.test/x/jobs/${id}`, [row('City', 'Zurich')]), run(`https://other.example.test/y/jobs/${id}`, [row('City', 'Bern')], 'r2')];
  renderLive(itemOf('c', `${job}&n=2`), {}); await tick();
  assert.deepEqual(lines(), []);
});

test('one row for each document: the way that holds it, never an empty one beside it', () => {
  const file = {label: 'Attach', kind: 'file'}, text = {label: 'Enter manually', kind: 'long', doc: 'letter'}, name = {label: 'Name', value: ''};
  const shown = rows => oncePerDocument(rows).map(one => [one.label, one.value]);
  assert.deepEqual(shown([name, {...file, doc: 'cv', value: 'Ada_CV.pdf'}, {...file, doc: 'letter', value: ''}, {...text, value: 'Dear team'}]), [['Name', ''], ['Attach', 'Ada_CV.pdf'], ['Enter manually', 'Dear team']]);
  assert.deepEqual(shown([{...file, doc: 'letter', value: ''}, {...text, value: ''}]), [['Attach', '']], 'nothing in it: said once');
  assert.deepEqual(shown([{...file, value: ''}, {...file, value: ''}]), [['Attach', ''], ['Attach', '']], 'a file nobody can name is no such document');
});

test('the list stays once the application is saved as Sent and has left the list (the other card)', async () => {
  const {renderNextStep} = await import('../../../renderer/pages/session-next-step.js');
  runs = [run('https://jobs.example.test/d', [row('City', 'Zurich')])];
  const {shared} = await import('../../../renderer/pages/shared.js');
  const item = {...itemOf('d', 'https://jobs.example.test/d'), outcome: 'submitted', status: 'done', live: false, endedAt: '2026-12-23T10:05:00Z'};
  shared.openSessionId = 'd';
  renderNextStep(item); await tick();
  assert.deepEqual(lines(), ['CityZurich']);
});
