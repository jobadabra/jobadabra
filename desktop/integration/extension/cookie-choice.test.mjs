// Guard: privacy — a cookie banner is never accepted for the person while it offers a way to decline: no one-press reject means its settings are opened, what is optional is turned off and that is saved; when that cannot be
// done, nothing is accepted and the banner stays for the person (A253, 23 Dec 2026, met live on a server fill: "Manage preferences" and "Allow all" got "Allow all").
// Real: extension/consent.js and its page half in a headless Chromium. Made-up banners; the app's AI is a stand-in that knows what each of their buttons does.
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {at, clocked} from '../../e2e/lib/test-clock.mjs';
import {chromium} from '../../e2e/lib/visit-page.mjs';

const TEST_MS = 60000;   // a hang guard: the run takes a few seconds
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

const switches = (ads = 'checked') => `<label><input type="checkbox" checked disabled>Needed</label><label><input type="checkbox" id="ads" ${ads}>Advertising</label><button role="switch" aria-checked="true" id="stats" onclick="this.setAttribute('aria-checked', this.getAttribute('aria-checked') !== 'true')">Statistics</button>`;
const PAGE = ({first, second = '', more = switches()}) => `<!doctype html><body class="has-cookie-banner"><main><h1>Engineer</h1><form><div class="consent-row"><label><input type="checkbox" id="news" checked>I agree to the privacy and cookie policy</label></div><label>Name<input name="name"></label></form></main>
<div role="dialog" id="banner"><p>We use cookies and similar tools.</p>${first}</div>
<div role="dialog" id="more" hidden><p>Your cookie choices</p>${more}${second}</div>
<script>window.did = [];
const optional = () => document.getElementById('ads')?.checked || document.getElementById('stats')?.getAttribute('aria-checked') === 'true';
const end = what => { did.push(what); banner.remove(); more.remove(); };
document.addEventListener('click', event => { const act = event.target.dataset?.act; if (act === 'open') { did.push('open'); more.hidden = false; } else if (act === 'save') end(optional() ? 'saved with optional on' : 'saved, optional off'); else if (act) end(act); });</script>`;
const button = (act, words) => `<button data-act="${act}">${words}</button>`;

// The stand-in for the app's AI (/extension/cookie-buttons): what each button of these made-up banners does.
const DOES = {'Reject all': 'decline', 'Only what is needed': 'decline', 'Alleen het nodige': 'decline', 'Manage preferences': 'settings', Voorkeuren: 'settings', 'Confirm my choices': 'save', 'Keuze opslaan': 'save', 'Not now': 'close', 'Allow all': 'accept', 'Alles toestaan': 'accept', OK: 'accept', Accept: 'accept'};
const asked = [];
const answer = body => ({ok: true, does: Object.fromEntries(body.buttons.map(label => [label, DOES[label] || (label === 'Statistics' ? assert.fail('a switch is no button to judge') : 'other')]))});
const silent = () => ({ok: true, does: {}, unanswered: true});

let tab = 0;
async function close(html, {ai = answer, looks = 1} = {}) {
  const page = await browser.newPage(), id = ++tab;
  await page.setContent(html);
  asked.length = 0;
  const kept = {jobadabra: {}};
  globalThis.chrome = {runtime: {getManifest: () => ({version: '0'}), lastError: null}, tabs: {get: async () => ({url: page.url()}), goBack: async () => {}},
    storage: {local: {get: async () => kept, set: async () => {}}, session: {get: async () => ({}), set: async () => {}}},
    scripting: {executeScript: async ({func, args = []}) => [{result: await page.evaluate(`(${func.toString()})(...${JSON.stringify(args)})`)}]}};
  const {closeConsentEverywhere} = await import('../../../extension/consent.js');
  const ask = async (route, body) => { asked.push(route); return ai(body); };
  let pressed = '';
  for (let look = 0; look < looks; look++) pressed = await closeConsentEverywhere(id, {cookiesOnly: true, ask});
  const seen = await page.evaluate('({did: window.did, banner: !!document.getElementById("banner"), news: document.getElementById("news").checked})');
  await page.close();
  return {pressed, ...seen};
}

for (const [name, open, save, all] of [['English', 'Manage preferences', 'Confirm my choices', 'Allow all'], ['Dutch', 'Voorkeuren', 'Keuze opslaan', 'Alles toestaan']]) {
  test(`${name}: no one-press reject: the settings are opened, what is optional is turned off, and that is saved`, clocked(TEST_MS, async () => {
    at('the banner');
    const seen = await close(PAGE({first: button('open', open) + button('accepted all', all), second: button('accepted all', all) + button('save', save)}));
    assert.deepEqual(seen, {pressed: save, did: ['open', 'saved, optional off'], banner: false, news: true}, 'the form\'s own box is not touched');
  }));
}

test('settings that offer a one-press decline use it', clocked(TEST_MS, async () => {
  const seen = await close(PAGE({first: button('open', 'Manage preferences') + button('accepted all', 'Allow all'), second: button('declined', 'Only what is needed') + button('save', 'Confirm my choices')}));
  assert.deepEqual(seen.did, ['open', 'declined']);
}));

const BOTH = button('open', 'Manage preferences') + button('accepted all', 'Allow all'), SAVE = button('save', 'Confirm my choices');
for (const [why, html, options, did] of [
  ['settings with no way to save', PAGE({first: BOTH, second: button('accepted all', 'Allow all') + button('back', 'Back')}), {}, ['open']],
  ['a second look at settings that did not work out', PAGE({first: BOTH, second: button('accepted all', 'Allow all')}), {looks: 2}, ['open']],
  ['settings that never open', PAGE({first: button('', 'Manage preferences') + button('accepted all', 'Allow all')}), {}, []],
  ['a switch that does not turn off', PAGE({first: BOTH, second: SAVE, more: '<button role="switch" aria-checked="true">Statistics</button>'}), {}, ['open']],
  ['choices drawn as radios, which nothing here can read', PAGE({first: BOTH, second: SAVE, more: `${switches()}<label><input type="radio" name="r" checked>Yes</label><label><input type="radio" name="r">No</label>`}), {}, ['open']],
  ['settings whose choices nothing here can see', PAGE({first: BOTH, second: SAVE, more: '<div class="toggle on">Statistics</div>'}), {}, ['open']],
  ['no AI answer', PAGE({first: BOTH}), {ai: silent}, []],
  ['no AI answer once the settings are open', PAGE({first: BOTH, second: SAVE}), {ai: body => (body.buttons.includes('Confirm my choices') ? silent() : answer(body))}, ['open']],
  ['only an accept button, and no AI answer', PAGE({first: button('accepted all', 'Accept')}), {ai: () => null}, []],
  ['an answer that skips a button', PAGE({first: BOTH}), {ai: () => ({ok: true, does: {'Allow all': 'accept'}})}, []],
]) test(`${why}: nothing is accepted and the banner stays for the person`, clocked(TEST_MS, async () => {
  const seen = await close(html, options);
  assert.deepEqual(seen, {pressed: '', did, banner: true, news: true});
}));

// Owner, 23 Dec 2026: "Press it (Recommended)", for a banner that offers no choice, once the AI has said so.
test('a banner with no choice at all is closed, once the AI has judged every button', clocked(TEST_MS, async () => {
  const seen = await close(PAGE({first: button('ok', 'OK') + button('policy', 'Our policy')}));
  assert.deepEqual([seen.pressed, seen.did, asked.length], ['OK', ['ok'], 1]);
}));

test('a banner that can be closed without a choice is closed, not accepted', clocked(TEST_MS, async () => {
  assert.deepEqual((await close(PAGE({first: button('accepted all', 'Accept') + button('closed', 'Not now')}))).did, ['closed']);
}));

test('choices and a save button on the banner itself: what is optional is turned off and saved', clocked(TEST_MS, async () => {
  assert.deepEqual((await close(PAGE({first: switches() + SAVE + button('accepted all', 'Allow all')}).replace(/<div role="dialog" id="more"[^]*?<\/div>/, '<div id="more"></div>'))).did, ['saved, optional off']);
}));

for (const [lang, no] of [['English', 'Reject all'], ['Dutch', 'Alleen het nodige']]) test(`a one-press decline is always first (${lang})`, clocked(TEST_MS, async () => {
  assert.deepEqual((await close(PAGE({first: BOTH + button('declined', no)}))).did, ['declined']);
}));
