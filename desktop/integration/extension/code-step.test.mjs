// Guard: safety — the code a site e-mails after Send goes into the form only as the person gave it, is never read back, and only the page's own sending button is pressed.
// A real Chromium (headless, never a window) on fictional local pages, driven by ready-fill/code-step.mjs over CDP. Nothing here reaches a real site.
/* global document, window */
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import {test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {CLOSE_MS, at, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {PAGE_FILES} from '../../../extension/page-files.js';
import {clearCode, pressCode, readCode, useCode} from '../../ready-fill/code-step.mjs';
import {codeAsked, createCodeStep, noteCodeAsked} from '../../lib/code-step.js';
import {readAnswers} from '../../ready-fill/form-answers.mjs';
import {handoffOf, pageFacts} from '../../ready-fill/live.mjs';

const TEST_MS = 45000, CODE = 'K7QX92MB';   // a hang guard: the browser starts in ~1 s, the pages are local
const boxes = n => Array.from({length: n}, (_, i) => `<input class="c" maxlength="1" aria-label="${i ? i + 1 : 'Security code'}" required style="width:32px">`).join('');
// The page moves to the next box by itself and empties the boxes of a wrong code, as hosted forms do.
const EIGHT = `<!doctype html><title>Apply</title><form id="f" onsubmit="send(event)"><label for="n">Name</label><input id="n" value="Ada Example" required>
<fieldset><legend>Security code</legend><p>We sent a code to <b>ada@example.com</b>.</p>${boxes(8)}<p id="say"></p></fieldset><button type="button" onclick="document.title='RESENT'">Resend</button><button>Submit application</button></form>
<script>const all=[...document.querySelectorAll('.c')];all.forEach((b,i)=>b.addEventListener('input',()=>{if(b.value&&all[i+1])all[i+1].focus();}));window.sent=[];
function send(e){e.preventDefault();window.sent.push(all.map(b=>b.value).join(''));if(window.sent.at(-1)!=='GOODCODE'){document.getElementById('say').textContent='Incorrect code';all.forEach(b=>{b.value='';});}else document.body.textContent='Thank you';}</script>`;
const ONE = '<!doctype html><title>Verify</title><form onsubmit="document.title=\'SENT\';return false"><label for="o">Code</label><input id="o" autocomplete="one-time-code"><button>Verify</button></form>';
// The owner's second live page, 23 Dec 2026, with example names: a form's embed page, alone in its tab or inside an employer's page, with eight boxes and no fieldset.
const EMBED = `<!doctype html><title>Apply</title><form onsubmit="document.title='SENT';return false"><label for="n">Name</label><input id="n" value="Ada Example"><div><p>A verification code was sent to ada@example.com. To submit your application, enter the 8-character code to confirm you're a human.</p><label for="s0">Security code</label>
<div>${Array.from({length: 8}, (_, i) => `<div><input id="s${i}" type="text" maxlength="1" autocomplete="off" aria-label="Security code ${i + 1}"></div>`).join('')}</div></div><button type="submit">Submit application</button></form>`;
const HOLDER = src => `<!doctype html><title>Careers</title><h1>Engineer</h1><div style="height:1500px"></div><iframe src="${src}" width="700" height="700"></iframe>`;
const PLAIN = '<!doctype html><title>Apply</title><form><label for="a">Day</label><input id="a" maxlength="2" style="width:40px"><label for="b">Month</label><input id="b" maxlength="2" style="width:40px"><label for="y">Year</label><input id="y" maxlength="4" style="width:60px"><label for="i">Initial</label><input id="i" maxlength="1"><button>Submit</button></form>';

test('the code step on a page: asked, typed, refused, sent, and never read back', {timeout: TEST_MS + CLOSE_MS + 5000}, clocked(TEST_MS, async t => {
  const pages = {'/eight': EIGHT, '/one': ONE, '/plain': PLAIN, '/embed': EMBED, '/holder': HOLDER('/embed')};
  const server = http.createServer((req, res) => { res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(pages[req.url] || ''); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  onHang(() => server.close()); t.after(() => server.close());
  const browser = await chromium.launch({headless: true});
  onHang(() => browser.close()); t.after(() => browser.close());
  const page = await browser.newPage(), open = async path => { await page.goto(`http://127.0.0.1:${server.address().port}${path}`); return page.context().newCDPSession(page); };

  at('eight boxes');
  let cdp = await open('/eight');
  assert.deepEqual(await readCode(cdp), {boxes: 8, filled: 0, address: 'ada@example.com', answered: false});
  assert.equal((await pageFacts(cdp)).left.length, 1, 'one code is one thing left, not eight');
  assert.deepEqual(await useCode(cdp, 'K7Q'), {ok: false, why: 'length'});
  assert.deepEqual(await pressCode(cdp, 'Submit application'), {ok: false, why: 'empty'});
  assert.deepEqual(await useCode(cdp, ' K7QX-92MB '), {ok: true}, 'spaces and a dash of the e-mail are not part of it');
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('.c')].map(box => box.value).join('')), CODE);
  const read = await readCode(cdp);
  assert.deepEqual([read.filled, read.answered], [8, false]);
  at('never read back');
  assert.equal(JSON.stringify([read, await pageFacts(cdp)]).includes(CODE), false);
  assert.deepEqual((await readAnswers(cdp)).map(row => row.label), ['Name'], 'the review has no row for a code');
  await page.evaluate(() => document.forms[0].insertAdjacentHTML('beforeend', '<textarea id="g-recaptcha-response" name="g-recaptcha-response">CHECKANSWER</textarea>'));
  assert.deepEqual((await handoffOf(cdp)).snapshot.fields.map(field => field.value), ['Ada Example'], 'what is kept of the form has neither the code nor a robot check\'s answer');
  await page.evaluate(() => document.getElementById('g-recaptcha-response').remove());
  for (const file of PAGE_FILES) await page.addScriptTag({path: new URL(`../../../extension/${file}`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')});
  // The guard that holds a Send during a fill is among them, as on a code page that loaded new: the person's own Send below still goes through.
  assert.deepEqual(await page.evaluate(() => window.__jobadabraFieldValues().map(row => row.value)), ['Ada Example'], 'the fill record and what stood at Send have none of its letters');
  at('refused');
  assert.deepEqual(await pressCode(cdp, 'Submit application'), {ok: true});
  await page.waitForFunction(() => window.sent.length === 1);
  const after = await readCode(cdp);
  assert.deepEqual([after.filled, after.answered], [0, true], 'the page answered and asks again');
  at('sent');
  await useCode(cdp, 'GOODCODE'); await clearCode(cdp);
  assert.equal((await readCode(cdp)).filled, 0);
  await useCode(cdp, 'GOODCODE'); await pressCode(cdp, 'Submit application');
  await page.waitForFunction(() => document.body.textContent === 'Thank you');
  assert.deepEqual([await readCode(cdp), await page.title()], [null, 'Apply'], 'Resend was never pressed');

  at('one box');
  cdp = await open('/one');
  assert.deepEqual([(await readCode(cdp)).boxes, await useCode(cdp, '123456'), await pressCode(cdp, 'Submit application')], [1, {ok: true}, {ok: true}], 'the code form\'s own button');
  await page.waitForFunction(() => document.title === 'SENT');
  at('an embed page, alone and in a frame');
  for (const [path, frame] of [['/embed', () => page.mainFrame()], ['/holder', () => page.frames()[1]]]) {
    cdp = await open(path);
    assert.deepEqual(await readCode(cdp), {boxes: 8, filled: 0, address: 'ada@example.com', answered: false}, path);
    assert.deepEqual([await useCode(cdp, CODE), await pressCode(cdp, 'Submit application')], [{ok: true}, {ok: true}], path);
    await frame().waitForFunction(() => document.title === 'SENT');
  }
  at('no code');
  assert.equal(await readCode(await open('/plain')), null, 'a date in three boxes and an initial are no code');
}));

// Most employers show the form of another site inside their page: the browser runs that frame in its own process, and the app reaches it by its own address.
test('a form of another site inside the employer\'s page: the app finds the code step, types the code and presses Send there', {timeout: TEST_MS + CLOSE_MS + 5000}, clocked(TEST_MS, async t => {
  const server = http.createServer((req, res) => { res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(req.url === '/embed' ? EMBED : HOLDER(`http://localhost:${server.address().port}/embed`)); });
  await new Promise(resolve => server.listen(0, resolve));
  onHang(() => server.close()); t.after(() => server.close());
  const port = await new Promise(resolve => { const probe = net.createServer().listen(0, '127.0.0.1', () => { const free = probe.address().port; probe.close(() => resolve(free)); }); });
  const browser = await chromium.launch({headless: true, args: [`--remote-debugging-port=${port}`, '--site-per-process']});
  onHang(() => browser.close()); t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.frames()[1].waitForSelector('#s7');
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(), tab = list.find(row => row.type === 'page' && row.title === 'Careers');
  assert.ok(list.some(row => row.type === 'iframe' && row.parentId === tab.id), 'the form is a target of its own');
  const step = createCodeStep({page: async () => tab.webSocketDebuggerUrl, background: () => ({submittedAt: 5, state: 'needs_user_handoff', reason: 'captcha_runtime'}), control: async () => 'Submit application'});
  at('the judge said a code');
  await noteCodeAsked('framed', {botCheck: true, codeAsked: true}, step.boxes);
  assert.equal(codeAsked('framed'), true);
  assert.deepEqual(await step.look('framed'), {asks: true, boxes: 8, filled: 0, address: 'ada@example.com', sending: false, refused: false});
  at('typed and sent');
  assert.deepEqual([await step.use('framed', CODE), await step.send('framed')], [{ok: true}, {ok: true}]);
  await page.frames()[1].waitForFunction(() => document.title === 'SENT');
}));
