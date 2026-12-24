/* global document, getComputedStyle, window */
// The quit pop-up with a real keyboard, layer 2 (owner, 13 Dec 2026): ⌘Q and then Enter never turns anything on and never quits; Escape is Keep working; turning on never quits. The pop-up's own module and styles in
// real Chrome: the hidden demo window has no keyboard focus. It sits in this folder because only this layer's CI job has a browser. The app side (shutdown, a window that hangs) is test/guards/safety/quit-popup.test.js. No network, no account: every answer of the app is given here.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {after, before, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {chromium} from '../../e2e/lib/visit-page.mjs';

const DESKTOP = fileURLToPath(new URL('../..', import.meta.url));
const TYPES = {'.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2'};
const STYLES = [...fs.readFileSync(path.join(DESKTOP, 'renderer/index.html'), 'utf8').matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(match => `<link rel="stylesheet" href="${match[1]}">`).join('');
const SEARCH = {title: 'Find jobs', note: 'Jobs found so far stay saved.', waits: true}, FORMS = {title: '2 applications being filled', note: 'Acme, Globex.', waits: false};

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

/** The pop-up as the app opens it. `on`: what the app answers to "turn on" ('never' = no answer). -> {page, said(): the words the window sent the app, tell(state), text(), focus()}. */
async function open({kind = 'off', rows = [SEARCH, FORMS], on = {ok: true}, width = 900, locale = 'en', under = false} = {}) {
  const page = await browser.newPage({viewport: {width, height: 800}});
  await page.route('**/*', route => {
    const name = decodeURIComponent(new URL(route.request().url()).pathname), file = path.join(DESKTOP, name);
    if (name === '/renderer/quit.html') return route.fulfill({contentType: 'text/html', body: `<!doctype html><meta charset="utf-8">${STYLES}<body></body>`});
    return fs.existsSync(file) && fs.statSync(file).isFile() ? route.fulfill({contentType: TYPES[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file)}) : route.fulfill({status: 404, body: ''});
  });
  await page.goto('http://app.example/renderer/quit.html');
  await page.evaluate(async ({view, on: answer, locale: language, under: already}) => {
    if (already) { const first = Object.assign(document.createElement('dialog'), {id: 'under', className: 'save-dialog panel-dialog', textContent: 'An earlier question'}); document.body.append(first); first.showModal(); }
    (await import('/i18n/index.js')).setLocale(language);
    const said = window.said = [];
    window.pilot = {quitPopup: async given => { said.push(given.said); return given.said === 'check' ? {ok: true, known: false, on: false} : {ok: true}; },
      hostedOn: async () => (answer === 'never' ? new Promise(() => {}) : answer), hostedState: async () => ({copiedAt: 'now'}), onQuitPopup: callback => { window.fromApp = callback; }};
    (await import('/renderer/pages/quit-popup.js')).init();
    window.fromApp(view);
  }, {view: {id: 'quit-1', rows, offer: {kind, hours: 24, days: 14}}, on, locale, under});
  return {page, said: () => page.evaluate(() => window.said), tell: state => page.evaluate(given => window.fromApp({id: 'quit-1', state: given}), state),
    text: () => page.evaluate(() => document.getElementById('quit-dialog')?.innerText || ''), focus: () => page.evaluate(() => document.activeElement?.textContent || ''), press: name => page.getByRole('button', {name, exact: true}).click()};
}

test('Enter right after the pop-up opens is Keep working, in every state it can open in; so is Escape', async () => {
  for (const kind of ['off', 'setup', 'on', 'github', '']) for (const key of ['Enter', 'Escape']) {
    const {page, said, text, focus} = await open({kind});
    assert.equal(await focus(), 'Keep working', kind);
    await page.keyboard.press(key);
    assert.deepEqual(await said(), ['drawn', 'keep'], `${kind} ${key}`);
    assert.equal(await text(), '', 'closed');
    await page.close();
  }
});

test('Turn on Always on: on is said after the answer, the app stays open, and Enter is still Keep working', async () => {
  const {page, said, text, focus, press} = await open();
  assert.match(await text(), /every day, even when this computer is off[\s\S]*at least every 14 days/);
  await press('Turn on Always on');
  await page.getByRole('heading', {name: 'Always on is on'}).waitFor();
  assert.deepEqual(await said(), ['drawn', 'turning', 'settled']);
  assert.equal(await focus(), 'Keep working');
  assert.match(await text(), /If you quit now, this stops:[\s\S]*Find jobs[\s\S]*Quit\nKeep working/);
  await page.close();
});

test('while it turns on, the button is busy and Quit anyway and Keep working still work', async () => {
  for (const [name, word] of [['Quit anyway', 'quit'], ['Keep working', 'keep']]) {
    const {page, said, press} = await open({on: 'never'});
    await press('Turn on Always on');
    const busy = page.getByRole('button', {name: 'Turn on Always on'});
    assert.deepEqual([await busy.isDisabled(), await busy.getAttribute('aria-busy')], [true, 'true']);
    await press(name);
    assert.deepEqual(await said(), ['drawn', 'turning', word]);
    await page.close();
  }
});

test('the site said no: the pop-up stays, says why, and can be tried again', async () => {
  const {page, text, press} = await open({on: {ok: false, status: 402, error: 'Your free trial is used up.'}});
  await press('Turn on Always on');
  await page.getByRole('alert').waitFor();
  assert.match(await text(), /Always on is not on\s+Your free trial is used up\./);
  assert.equal(await page.getByRole('button', {name: 'Turn on Always on'}).isDisabled(), false);
  await page.close();
});

test('set up first: the address is asked in the same pop-up, then it is on', async () => {
  const {page, said, press} = await open({kind: 'setup'});
  await press('Set up Always on');
  const turn = page.getByRole('button', {name: 'Turn on Always on'});
  assert.equal(await turn.isDisabled(), true, 'no address yet');
  await page.locator('#quit-email').fill('alex@example.com');
  await turn.click();
  await page.getByRole('heading', {name: 'Always on is on'}).waitFor();
  assert.deepEqual(await said(), ['drawn', 'turning', 'settled']);
  await page.close();
});

test('Quit when done: says what it waits for and what still stops; Escape takes it back; failed work is said and no longer listed as running', async () => {
  const first = await open();
  assert.equal(await first.page.getByRole('button', {name: 'Quit when done'}).count(), 1);
  await first.press('Quit when done');
  assert.match(await first.text(), /quits when this is done[\s\S]*It waits for this:[\s\S]*Find jobs[\s\S]*This still stops when it quits:[\s\S]*2 applications being filled[\s\S]*Quit now\nKeep working/);
  assert.doesNotMatch(await first.text(), /Jobs found so far/, 'the work it waits for shows only its name');
  assert.match(await first.text(), /Acme, Globex/);
  await first.page.keyboard.press('Escape');
  assert.deepEqual(await first.said(), ['drawn', 'done', 'keep']);
  const broke = await open();
  await broke.press('Quit when done');
  await broke.tell({name: 'slow'});
  assert.match(await broke.text(), /takes longer than usual/);
  await broke.tell({name: 'broke', what: 'Find jobs'});
  assert.equal(await broke.page.getByRole('heading').innerText(), 'Find jobs did not finish');
  assert.equal(await broke.page.getByRole('button', {name: 'Turn on Always on'}).count(), 0, 'no offer beside a failure');
  assert.equal(await broke.focus(), 'Keep working');
  assert.match(await broke.text(), /If you quit now, this stops:\s+2 applications being filled/, 'the search has ended');
  assert.equal(await broke.page.getByRole('button', {name: 'Quit when done'}).count(), 0, 'nothing left to wait for');
  await broke.page.keyboard.press('Enter');
  assert.deepEqual(await broke.said(), ['drawn', 'done', 'keep']);
  const forms = await open({rows: [FORMS]});
  assert.equal(await forms.page.getByRole('button', {name: 'Quit when done'}).count(), 0, 'the app cannot wait for a form');
  for (const {page} of [first, broke, forms]) await page.close();
});

test('every button stays inside the pop-up on one row, at the smallest window, in all 7 languages', async () => {
  const wrong = [];
  for (const locale of ['en', 'de', 'fr', 'it', 'es', 'ro', 'ru']) for (const kind of ['off', 'setup']) {
    const {page} = await open({kind, width: 640, locale});
    const shape = await page.evaluate(() => {
      const box = document.getElementById('quit-dialog').getBoundingClientRect(), all = [...document.querySelectorAll('#quit-dialog .dialog-foot button')].map(node => node.getBoundingClientRect());
      return {rows: new Set(all.map(one => Math.round(one.top))).size, tall: all.filter(one => one.height > 48).length, out: all.filter(one => one.left < box.left || one.right > box.right).length};
    });
    if (shape.rows !== 1 || shape.tall || shape.out) wrong.push(`${locale} ${kind} ${JSON.stringify(shape)}`);
    await page.close();
  }
  assert.deepEqual(wrong, []);
});

test('A238: a question already open hides under the quit question, unanswered, and is there again after Keep working', async () => {
  const {page, press} = await open({kind: 'on', under: true});
  const seen = () => page.evaluate(() => { const under = document.getElementById('under'); return {open: under.open, shown: getComputedStyle(under).visibility, answer: under.returnValue}; });
  assert.deepEqual(await seen(), {open: true, shown: 'hidden', answer: ''});
  await press('Keep working');
  assert.deepEqual(await seen(), {open: true, shown: 'visible', answer: ''});
  await page.close();
});

test('A265: what a quit loses decides the title and the main button; the first focus always stays, so Enter never quits', async () => {
  const there = {title: '1 application being filled', note: 'Beta.', waits: false, server: true}, here = {title: '1 application being filled', note: 'Acme.', waits: false, goesOn: true};
  for (const [name, kind, rows, title, main] of [['all on our servers', 'on', [there], 'You can quit safely', 'Quit'], ['some there, some here', 'on', [there, here], 'Jobadabra is still working', 'Keep working'], ['all wait here, Always on is on', 'on', [here], 'Your applications will pause', 'Quit'],
    ['all wait here, nothing to offer', '', [here], 'Your applications will pause', 'Quit'], ['a search would be lost too', 'on', [SEARCH, here], 'Jobadabra is still working', 'Keep working'], ['Always on is offered', 'off', [here], 'Keep searching with your computer off', 'Turn on Always on']]) {
    const {page, focus, said} = await open({kind, rows});
    assert.equal(await page.getByRole('heading').innerText(), title, name);
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#quit-dialog .dialog-foot button.primary')].map(node => node.textContent)), [main], name);
    assert.equal(await focus(), 'Keep working', name);
    assert.equal(await page.getByRole('button', {name: 'Stop all and quit'}).count(), 1, `${name}: once`);
    await page.keyboard.press('Enter');
    assert.deepEqual(await said(), ['drawn', 'keep'], name);
    await page.close();
  }
});

test('A239: work that ends while the question is open leaves it; with nothing left it says so', async () => {
  const {page, said, tell, text, focus} = await open({kind: 'off'});
  await tell({name: 'rows', rows: [SEARCH]});
  assert.match(await text(), /Find jobs/);
  assert.doesNotMatch(await text(), /being filled/, 'the fill that ended is gone');
  await tell({name: 'rows', rows: []});
  assert.match(await text(), /^Nothing is running any more\s+Stay open\s+Quit$/, 'no offer of Always on for work that is over');
  const main = () => page.evaluate(() => [...document.querySelectorAll('#quit-dialog .dialog-foot button.primary')].map(node => node.textContent));
  assert.deepEqual(await main(), ['Quit'], 'owner, 23 Dec 2026: Quit is the main button then');
  assert.equal(await focus(), 'Stay open', 'Enter still never quits by itself');
  assert.deepEqual(await said(), ['drawn'], 'it never quits by itself');
  await page.close();
});

test('only sent applications waiting on their page: the title asks to finish them and Enter opens them; beside other work it is the usual question', async () => {
  const waits = count => ({title: 'waits for you', note: 'Acme.', waits: false, onPage: count});
  for (const [rows, title, main] of [[[waits(1)], 'Finish this application first?', 'Open the application'], [[waits(2)], 'Finish these applications first?', 'Open the applications'], [[waits(1), SEARCH], 'Jobadabra is still working', 'Keep working']]) {
    const {page, said, text, focus} = await open({kind: '', rows});
    assert.ok((await text()).startsWith(title), title);
    assert.match(await text(), /Quit anyway/);
    assert.equal(await focus(), main);
    await page.keyboard.press('Enter');
    assert.deepEqual(await said(), ['drawn', 'keep']);
    await page.close();
  }
});
