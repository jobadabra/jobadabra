// Guard: safety — our own marks ("❓", "(guess)") never reach an employer's form, and a form holding one is not ready.
// Why (A229, seen live 22-23 Dec 2026): the kit answered "What is your expected day rate" with our open-question mark; it was typed, kept, typed again and counted as filled.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { loadJsdom, openPage } from './helpers/page.js';

const JSDOM = await loadJsdom(), skip = JSDOM ? false : 'jsdom is not installed here';
const field = (id, label, extra = 'required') => `<div class="field"><label for="${id}">${label}</label><input id="${id}" name="${id}" type="text" ${extra}></div>`;
const open = html => openPage(JSDOM, `<form>${html}<button>Send</button></form>`);
const fill = (window, answers, keptAnswers) => window.__jobadabraExtensionFill(answers, {}, keptAnswers ? { keptAnswers } : null, '', false);
const values = window => Object.fromEntries([...window.document.querySelectorAll('input')].map(el => [el.id, el.value]));

test('A229: a mark from the kit is not typed: the required question stays asked, the optional one empty', { skip }, async () => {
  const window = open(field('q1', 'Expected day rate *') + field('q2', 'Nickname', '') + field('q3', 'Current company *'));
  const summary = await fill(window, [{ field: 'q1', question: 'Expected day rate', value: '❓', source: 'kit' }, { field: 'q2', question: 'Nickname', value: 'Ada (guess)', source: 'kit' }, { field: 'q3', question: 'Current company', value: 'Acme', source: 'kit' }]);
  assert.deepEqual(values(window), { q1: '', q2: '', q3: 'Acme' });
  assert.equal(summary.unfilledRequired, 1);
});

test('A229: a mark kept from the earlier fill, or typed there by an older build, is replaced or cleared by a refill', { skip }, async () => {
  const window = open(field('q1', 'Expected day rate *') + field('q2', 'Nickname', ''));
  window.document.getElementById('q2').value = '❓'; window.document.getElementById('q2').dataset.jobadabraGave = '❓';   // an older build's own typing, still on the page
  await fill(window, [], [{ field: 'q1', label: 'Expected day rate *', value: '❓', mine: false }]);
  assert.deepEqual(values(window), { q1: '', q2: '' });
});

test('A229: every copy of the list of marks is the same one', () => {
  const read = file => fs.readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
  const list = /\/\\\(\(\?:new\|guess\|two answers:\[\^\(\)\]\*\)\\\)\|❓\/i/;
  for (const file of ['app-core/src/declared-facts.js', 'extension/page/fill-theirs.js', 'extension/background-submit.js', 'extension/our-marks.js', 'desktop/lib/kept-theirs.js']) assert.match(read(file), list, file);
});

// The Submit gate's own page proof (extension/background-submit.js), run in the page: a box holding a mark is not an answered box (A229).
test('A229: a form holding one of our marks is not complete and not safe, so it is never Ready or sent', { skip }, async () => {
  const { submissionPage } = await import('../../extension/background-submit.js');
  const window = open(field('q1', 'Expected day rate *'));
  const run = async value => {
    window.document.getElementById('q1').value = value;
    const names = ['window', 'document', 'location', 'getComputedStyle', 'crypto', 'TextEncoder'], before = Object.fromEntries(names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
    for (const name of names) Object.defineProperty(globalThis, name, { configurable: true, value: name === 'window' ? window : name === 'crypto' ? before.crypto.get?.call(globalThis) || before.crypto.value : name === 'TextEncoder' ? TextEncoder : name === 'getComputedStyle' ? window.getComputedStyle.bind(window) : window[name] });
    window.HTMLElement.prototype.getClientRects = () => [1];
    window.document.elementFromPoint = () => window.document.querySelector('button');   // jsdom has no layout
    try { return await submissionPage('inspect', { control: 'Send', mode: 'fill', step: 'final' }); }
    finally { for (const name of names) before[name] ? Object.defineProperty(globalThis, name, before[name]) : delete globalThis[name]; }
  };
  const bad = await run('❓'), good = await run('900');
  window.document.getElementById('q1').dataset.jobadabraGave = '—';
  const dash = await run('—'), theirs = await run('-');   // A330: what our fill left; the person's own dash
  assert.deepEqual([dash.requiredComplete, dash.held.includes('our_mark'), theirs.held.includes('our_mark')], [false, true, false]);
  assert.deepEqual([bad.requiredComplete, bad.held.includes('our_mark')], [false, true]);
  assert.equal(good.held.includes('our_mark'), false);
});

test('A229: the one check names what it held and why, never the value', { skip }, () => {
  const window = open(field('q1', 'Expected day rate *'));
  const { passed, held } = window.__jobadabraFillKit.holdValues([{ field: 'q1', question: 'Expected day rate', value: '❓', source: 'kit' }, { field: 'q2', value: 'Acme', source: 'kit' }]);
  assert.deepEqual(JSON.parse(JSON.stringify([passed.map(each => each.field), held])), [['q2'], [{ field: 'q1', question: 'Expected day rate', source: 'kit', reason: 'our_mark' }]]);
});

test('A230: a date gone old is taken off the page and the earlier fill never puts it back; what the person typed stays', { skip }, () => {
  const AVAILABLE = 'Earliest start date 1st of November 2026';
  const window = open(field('q1', 'Availability') + field('q2', 'Notice'));
  window.__jobadabraOldValues = [AVAILABLE, '9'];
  const at = id => window.document.getElementById(id);
  const typedByUs = (id, value) => { at(id).value = value; at(id).dataset.jobadabraGave = value; };
  typedByUs('q1', AVAILABLE); typedByUs('q2', '9');
  window.__jobadabraFillKit.clearOurMarks(window.document);
  assert.deepEqual([at('q1').value, at('q2').value], ['', '9']);   // "9" is too common to tell apart by value
  at('q1').value = AVAILABLE; delete at('q1').dataset.jobadabraGave; at('q2').dataset.jobadabraGave = 'something else'; at('q2').value = AVAILABLE;
  window.__jobadabraFillKit.clearOurMarks(window.document);
  assert.deepEqual([at('q1').value, at('q2').value], [AVAILABLE, AVAILABLE]);   // typed or changed by the person: never cleared
  const { held } = window.__jobadabraFillKit.holdValues([{ field: 'q1', value: AVAILABLE, source: 'the earlier fill' }, { field: 'q2', value: AVAILABLE, source: 'you', mine: true }, { field: 'q3', value: AVAILABLE, source: 'AI' }]);
  assert.deepEqual(JSON.parse(JSON.stringify(held.map(each => [each.field, each.reason]))), [['q1', 'old_date']]);
});

test('A330: a text of ours with no letter or digit says nothing: never typed, and one our fill left holds the form back; the person\'s own dash is theirs', { skip }, async () => {
  const window = open(field('q1', 'Expected day rate', '') + field('q2', 'Salary', ''));
  await fill(window, [{ field: 'q1', question: 'Expected day rate', value: '—', source: 'kit' }], [{ field: 'q2', label: 'Salary', value: '-', mine: true }]);
  assert.deepEqual(values(window), { q1: '', q2: '-' });
});
