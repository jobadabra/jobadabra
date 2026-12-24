// Guard: safety — the phone's list of a held form (desktop/ready-fill/live-fields.mjs): it shows what the page holds, a change goes into its own box and no other, and no change ever sends the form.
// A fictional local page with a frame, a real headless Chromium, the live view over a stand-in channel; no network, no AI.
import assert from 'node:assert/strict';
/* global window, document */
import fs from 'node:fs';
import http from 'node:http';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {pollUntil} from '../../e2e/lib/wait-on-state.mjs';
import {submitOf} from '../../ready-fill/held-send.mjs';
import {attachLive} from '../../ready-fill/live.mjs';

const PAGE = `<!doctype html><body><form action="/sent" method="post">
<label for="name">First name</label><input id="name" required value="Alex">
<label for="years">Years of experience</label><input id="years" type="number" required>
<label for="why">Why us?</label><textarea id="why" required></textarea>
<label for="notice">Notice period</label><select id="notice" required><option value="">Choose</option><option value="1">1 month</option><option value="2">2 months</option></select>
<fieldset><legend>Do you need a visa?</legend><label><input type="radio" name="visa" value="y" required>Yes</label><label><input type="radio" name="visa" value="n">No</label></fieldset>
<label><input id="terms" type="checkbox" required>I agree</label>
<label for="start">Start date</label><input id="start" type="date">
<label for="cv">CV</label><input id="cv" type="file" required>
<label for="secret">Password</label><input id="secret" type="password" value="hidden-word">
<button>Submit</button></form>
<iframe src="/frame" style="width:600px;height:200px"></iframe>
<script>window.typed = []; addEventListener('input', e => typed.push((e.target.id || e.target.name) + ':' + e.isTrusted));</script>`;
const FRAME = '<!doctype html><label for="city">City</label><input id="city" required value="Geneva">';

async function opened(t, {listFields = true} = {}) {
  let sent = 0;
  const server = http.createServer((req, res) => { if (req.url === '/sent') sent++; res.setHeader('content-type', 'text/html'); res.end(req.url === '/frame' ? FRAME : PAGE); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({headless: true});
  t.after(async () => { await browser.close(); server.close(); });
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const heard = [], edits = [];
  let input;
  await attachLive({send: m => heard.push(m), onMessage: fn => { input = fn; }, onClose: () => {}}, await page.context().newCDPSession(page), {listFields, onEdited: () => edits.push(1)});
  const list = () => heard.findLast(m => m.kind === 'fields')?.fields, field = label => list().find(f => f.label === label);
  const set = async (label, value) => { const id = field(label).id; await input({t: 'set', id, value}); return heard.findLast(m => m.kind === 'set' && m.id === id).ok; };
  return {page, heard, edits, input: m => input(m), list, field, set, sent: () => sent};
}

test('the list shows every question with its answer and what is left; a password is never read', {timeout: 60000}, async t => {
  const me = await opened(t);
  assert.equal(me.list(), undefined, 'nothing before the viewer asks');
  await me.input({t: 'fields'});
  assert.deepEqual(me.list().map(f => [f.label, f.type, f.value, f.left]), [['First name', 'text', 'Alex', false], ['Years of experience', 'number', '', true], ['Why us?', 'long', '', true], ['Notice period', 'list', '', true],
    ['Do you need a visa?', 'choice', '', true], ['I agree', 'tick', '', true], ['Start date', 'date', '', false], ['CV', 'page', '', true], ['Password', 'page', '', false], ['City', 'text', 'Geneva', false]]);
  assert.deepEqual(me.field('Do you need a visa?').options.map(o => o.text), ['Yes', 'No']);
  assert.ok(!JSON.stringify(me.heard.filter(m => m.kind !== 'frame' && m.kind !== 'first')).includes('hidden-word'));
});

test('each change goes into its own box, as typed by a person, the list follows, and nothing is sent', {timeout: 60000}, async t => {
  const me = await opened(t);
  await me.input({t: 'fields'});
  for (const [label, value] of [['First name', 'Sam'], ['Years of experience', '9'], ['Why us?', 'Line one\nline two'], ['Notice period', '1'], ['Do you need a visa?', '1'], ['I agree', 'yes'], ['Start date', '2027-01-15'], ['City', 'Zurich']]) {
    assert.equal(await me.set(label, value), true, label);
    assert.equal(me.field(label).value, value, `${label} in the list`);
  }
  assert.deepEqual(await me.page.evaluate(() => [...document.forms[0].elements].filter(e => !['file', 'password', 'submit', 'fieldset'].includes(e.type)).map(e => (['radio', 'checkbox'].includes(e.type) ? e.checked : e.value))),
    ['Sam', '9', 'Line one\nline two', '1', false, true, true, '2027-01-15']);
  assert.equal(await me.page.frames()[1].evaluate(() => document.getElementById('city').value), 'Zurich');
  const typed = await me.page.evaluate(() => window.typed);
  for (const each of ['name:true', 'years:true', 'why:true']) assert.ok(typed.includes(each), `${each}: the page heard real typing`);
  assert.equal(me.edits.length, 8);
  assert.equal(await me.set('First name', ''), true);
  assert.equal(me.field('First name').left, true, 'an emptied required answer is left again');
  assert.equal(await me.set('First name', 'Sam\n'), true);   // an Enter among the words
  assert.equal(me.sent(), 0);
});

test('a change to a box that is gone, a value that is no choice, a file or a password changes nothing', {timeout: 60000}, async t => {
  const me = await opened(t);
  await me.input({t: 'fields'});
  const gone = me.field('First name').id;
  await me.page.evaluate(() => { const old = document.getElementById('name'), box = old.cloneNode(); box.value = 'New'; old.replaceWith(box); });
  await me.input({t: 'set', id: gone, value: 'Wrong'});
  assert.deepEqual([me.heard.findLast(m => m.kind === 'set').ok, await me.page.inputValue('#name')], [false, 'New']);
  assert.notEqual(me.field('First name').id, gone, 'the new box has its own number');
  assert.deepEqual([await me.set('Notice period', '9'), await me.set('Do you need a visa?', '7'), await me.set('Password', 'x'), await me.set('CV', '/etc/hosts')], [false, false, false, false]);
  for (const id of ['', 'x', '0:999', '0:1); alert(1', null]) await me.input({t: 'set', id, value: 'x'});
  assert.equal(await me.page.inputValue('#secret'), 'hidden-word');
  await pollUntil(async () => me.heard.filter(m => m.kind === 'set').length >= 10, Boolean, {capMs: 5000, tickMs: 20});
});

test('an answer the site writes its own way went in; one the site put back did not', {timeout: 60000}, async t => {
  const me = await opened(t);
  await me.page.evaluate(() => {
    const box = document.getElementById('name');
    box.addEventListener('blur', () => { box.value = box.value.startsWith('07') ? box.value.replace(/(\d{3})(\d{3})(\d{2})/, '$1 $2 $3 ') : 'Alexander'; });
  });
  await me.input({t: 'fields'});
  assert.deepEqual([await me.set('First name', '0791234567'), me.field('First name').value], [true, '079 123 45 67']);
  assert.equal(await me.set('First name', 'Sam'), false, 'other words stand in the box');
  assert.equal(await me.set('First name', 'Alex'), false, 'the old answer, which holds these letters, was kept');
});

test('the form\'s own column is told, and a look scrolls to the check beside the sending button and presses nothing', {timeout: 60000}, async t => {
  const me = await opened(t);
  await me.page.evaluate(() => {
    document.body.insertAdjacentHTML('afterbegin', '<input aria-label="Search" style="position:absolute;right:0;top:0;width:90px">');
    Object.assign(document.forms[0].style, {display: 'block', margin: '0 0 0 400px', width: '400px'});
    for (const box of document.forms[0].querySelectorAll('input:not([type=radio]):not([type=checkbox]),select,textarea')) Object.assign(box.style, {display: 'block', width: '400px', boxSizing: 'border-box'});
    document.querySelector('button').insertAdjacentHTML('beforebegin', '<div style="height:3000px"></div><iframe id="check" sandbox srcdoc="check" style="width:300px;height:70px"></iframe>');
  });
  await me.input({t: 'fields'});
  const {area} = me.heard.findLast(m => m.kind === 'fields'), {width, left} = await me.page.evaluate(() => ({width: window.innerWidth, left: document.getElementById('name').getBoundingClientRect().left}));
  assert.ok(Math.abs(area.x * width - left) < 3 && Math.abs(area.w * width - 400) < 3, JSON.stringify(area));
  await me.input({t: 'look'});
  const look = me.heard.findLast(m => m.kind === 'look'), top = await me.page.evaluate(() => document.getElementById('check').getBoundingClientRect().top);
  assert.ok(top > 0 && top < 720, `the check is in view: ${top}`);
  assert.ok(Math.abs(look.x * width - left) < 5, JSON.stringify(look));
  assert.equal(me.sent(), 0);
});

test('a view that is not the person\'s own gets no list and changes nothing', {timeout: 60000}, async t => {
  const me = await opened(t, {listFields: false});
  await me.input({t: 'fields'});
  await me.input({t: 'set', id: '0:1', value: 'x'});
  await me.input({t: 'look'});
  assert.equal(me.heard.some(m => m.kind === 'look'), false);
  assert.deepEqual([me.list(), await me.page.inputValue('#name')], [undefined, 'Alex']);
});

// Why (24 Dec 2026, the first real held form): both kept their things under one page name, so after a fill that attached a file the phone was told of no question, and after the list a Send found no reader.
test('the list and the Send\'s own reader stand on one page, whichever came first', {timeout: 60000}, async t => {
  const extensionDir = fileURLToPath(new URL('../../../extension', import.meta.url)), sketches = [];
  const send = page => submitOf(page, {extensionDir, judge: async (_client, sketch) => { sketches.push(sketch); return {}; }});
  for (const first of ['reader', 'list']) {
    const me = await opened(t);
    if (first === 'reader') await send(me.page);
    await me.input({t: 'fields'});
    assert.equal(me.list().length, 10, `${first} first: every question is listed`);
    assert.equal(await me.set('Years of experience', '9'), true);
    await send(me.page);
    assert.ok(sketches.pop()?.controls.length, `${first} first: the Send still reads the form`);
    assert.equal(me.sent(), 0);
  }
});

test('no page name is made by both the held form\'s code and the extension', () => {
  const made = folder => new Set(fs.readdirSync(new URL(folder, import.meta.url), {recursive: true}).filter(name => /\.m?js$/.test(name)).flatMap(name => [...fs.readFileSync(new URL(name, new URL(folder, import.meta.url)), 'utf8').matchAll(/(?:globalThis|window)\.(__jobadabra\w+) *(?:\|\|)?=(?!=)/g)].map(([, own]) => own)));
  const ours = made('../../ready-fill/'), theirs = made('../../../extension/');
  assert.ok(ours.has('__jobadabraListed') && theirs.has('__jobadabraAsked'));
  assert.deepEqual([...ours].filter(name => theirs.has(name)), []);
});
