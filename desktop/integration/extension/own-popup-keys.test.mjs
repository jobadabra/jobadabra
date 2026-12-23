/* global document, window */
// The app's own question pop-up with a real keyboard, layer 2 (owner, 13 Dec 2026: the system boxes became our own): Enter never deletes, Escape and × are Cancel, and ⌘Q over an open question leaves that question as it was.
// The modules and styles in real Chrome: the hidden demo window has no keyboard focus. It sits in this folder because only this layer's CI job has a browser. The app side is test/guards/safety/own-popup.test.js. No network, no account.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {after, before, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {chromium} from '../../e2e/lib/visit-page.mjs';

const DESKTOP = fileURLToPath(new URL('../..', import.meta.url));
const TYPES = {'.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2'};
const STYLES = [...fs.readFileSync(path.join(DESKTOP, 'renderer/index.html'), 'utf8').matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(match => `<link rel="stylesheet" href="${match[1]}">`).join('');
const DELETE = {id: 'ask-1', title: 'Delete it?', text: 'It is gone for good.', buttons: ['Cancel', 'Delete'], defaultId: 0, cancelId: 0, type: 'warning', danger: true};
const ASK = {id: 'ask-2', title: 'Sign in again?', text: 'Searches are paused.', buttons: ['Sign in', 'Later'], defaultId: 0, cancelId: 1, then: 'sign-in'};

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

/** A page with our pop-ups' modules, as the app starts them. -> {page, show(view), said(): what the window answered, ran(): the actions run in the window}. */
async function open({width = 900, locale = 'en'} = {}) {
  const page = await browser.newPage({viewport: {width, height: 800}});
  await page.route('**/*', route => {
    const name = decodeURIComponent(new URL(route.request().url()).pathname), file = path.join(DESKTOP, name);
    if (name === '/renderer/ask.html') return route.fulfill({contentType: 'text/html', body: `<!doctype html><meta charset="utf-8">${STYLES}<body></body>`});
    return fs.existsSync(file) && fs.statSync(file).isFile() ? route.fulfill({contentType: TYPES[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file)}) : route.fulfill({status: 404, body: ''});
  });
  await page.goto('http://app.example/renderer/ask.html');
  await page.evaluate(async language => {
    (await import('/i18n/index.js')).setLocale(language);
    window.said = []; window.ran = [];
    window.pilot = {ownPopup: async given => { window.said.push([given.id, given.said]); return {ok: true}; }, onOwnPopup: callback => { window.ask = callback; },
      quitPopup: async given => { window.said.push(['quit', given.said]); return given.said === 'check' ? {ok: true, known: false, on: false} : {ok: true}; }, onQuitPopup: callback => { window.askQuit = callback; }};
    const own = await import('/renderer/own-popup.js');
    own.init({'sign-in': () => window.ran.push('sign-in')});
    window.confirmPopup = own.confirmPopup;
    (await import('/renderer/pages/quit-popup.js')).init();
  }, locale);
  return {page, show: view => page.evaluate(given => window.ask(given), view), said: () => page.evaluate(() => window.said), ran: () => page.evaluate(() => window.ran)};
}

test('a question that deletes: Enter, Escape and × are Cancel; only its own button deletes', async () => {
  for (const [how, answer] of [['Enter', 0], ['Escape', 0], ['Close', 0], ['Delete', 1]]) {
    const {page, show, said} = await open();
    await show(DELETE);
    if (how === 'Enter' || how === 'Escape') await page.keyboard.press(how); else await page.getByRole('button', {name: how, exact: true}).click();
    assert.deepEqual(await said(), [['ask-1', 'drawn'], ['ask-1', answer]], how);
    assert.equal(await page.locator('.own-popup').count(), 0, 'closed');
    await page.close();
  }
});

test('a question with a step to take: Enter takes it, here in the window; Later takes nothing', async () => {
  for (const [key, answer, ran] of [['Enter', 0, ['sign-in']], ['Escape', 1, []]]) {
    const one = await open();
    await one.show(ASK);
    await one.page.keyboard.press(key);
    assert.deepEqual([(await one.said()).at(-1), await one.ran()], [['ask-2', answer], ran], key);
    await one.page.close();
  }
});

test('A239: the words of an open question change; its buttons, the focus and the answer stay the person\'s', async () => {
  const {page, show, said} = await open();
  await show({id: 'ask-3', title: '2 applications', text: '•  Acme\n•  Beta\n\nThey go on.', buttons: ['Keep working', 'Stop and quit', 'Hand over and quit'], defaultId: 0, cancelId: 0, stay: true, type: 'question'});
  await page.getByRole('button', {name: 'Stop and quit'}).focus();
  await show({id: 'ask-3', update: {title: 'One application', text: '•  Beta\n\nIt goes on.'}});
  assert.equal(await page.getByRole('dialog', {name: 'One application'}).count(), 1);
  assert.deepEqual(await page.locator('.own-popup .dialog-lead').allTextContents(), ['•  Beta', 'It goes on.']);
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Stop and quit');
  assert.deepEqual(await said(), [['ask-3', 'drawn']], 'nothing was answered');
  await show({id: 'ask-99', update: {title: 'No such question', text: ''}});
  await page.keyboard.press('Escape');
  assert.deepEqual((await said()).at(-1), ['ask-3', 0]);
  await page.close();
});

test('a page\'s question: a yes is true, Enter on one that deletes is false', async () => {
  const {page} = await open();
  const answer = async (danger, key) => {
    const asked = page.evaluate(given => window.confirmPopup('Replace it? The old text goes.', 'Replace', {danger: given}), danger);
    await page.locator('.own-popup[open]').waitFor();
    await page.keyboard.press(key);
    return asked;
  };
  assert.deepEqual([await answer(false, 'Enter'), await answer(true, 'Enter'), await answer(false, 'Escape')], [true, false, false]);
  await page.close();
});

test('⌘Q over an open question: the quit pop-up is on top; after Keep working the question is still there and still answers', async () => {
  const {page, show, said} = await open();
  await show(DELETE);
  await page.evaluate(() => window.askQuit({id: 'quit-1', rows: [{title: 'Find jobs', note: '', waits: true}], offer: {kind: '', hours: 24, days: 3}}));
  await page.keyboard.press('Escape');
  assert.deepEqual((await said()).at(-1), ['quit', 'keep']);
  assert.equal(await page.locator('.own-popup[open]').count(), 1, 'Escape closed the quit pop-up only');
  await page.getByRole('button', {name: 'Delete', exact: true}).click();
  assert.deepEqual((await said()).at(-1), ['ask-1', 1]);
  await page.close();
});

test('the app closes a pop-up whose reason is over: it answers Cancel and runs nothing', async () => {
  const {page, show, ran} = await open();
  await show(ASK); await show({id: 'ask-2', close: true});
  assert.deepEqual([await page.locator('.own-popup').count(), await ran()], [0, []]);
  await page.close();
});

test('the two notices that are pop-ups keep every button inside, at the smallest window, in all 7 languages', async () => {
  const {messages} = await import('../../i18n/catalogs/own-popup.js'), wrong = [];
  for (const [locale, words] of Object.entries(messages)) for (const [yes, text] of [['signInLinkedin', 'linkedinPaused'], ['showChrome', 'linkedinPaused']]) {
    const {page, show} = await open({width: 640, locale});
    await show({...ASK, text: words[text], buttons: [words[yes], words.later]});
    const out = await page.evaluate(() => {
      const box = document.querySelector('.own-popup').getBoundingClientRect(), all = [...document.querySelectorAll('.own-popup .dialog-foot button')].map(node => node.getBoundingClientRect());
      return all.some(one => one.left < box.left || one.right > box.right || one.height > 48) || new Set(all.map(one => Math.round(one.top))).size !== 1;
    });
    if (out) wrong.push(`${locale} ${yes}`);
    await page.close();
  }
  assert.deepEqual(wrong, []);
});
