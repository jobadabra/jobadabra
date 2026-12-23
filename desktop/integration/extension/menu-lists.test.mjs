/* global window, document */
// Guard: safety — the fill opens menus on an employer's page to read their choices (extension/page/menu-lists.js): it never picks there, never presses a control not proven to be a closed menu, never
// opens one while the person types, and leaves the page as it was. Why (19 Dec 2026, owner's 0.9.72 test): menus that list their choices only while open were asked about without them, so a yes/no
// question got a place, a languages menu nothing, the panel said "could not be read" and an agreement was drawn as a text box. Real Chrome on the recorded page of that shape; no network, no AI.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {at, capOf, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {functionSource} from '../../e2e/ladder-capture.mjs';
import {PAGE_FILES} from '../../../extension/page-files.js';
import {submissionPage} from '../../../extension/background-submit.js';

const source = file => fs.readFileSync(new URL(`../../../extension/${file}`, import.meta.url), 'utf8');
const RECORDED = fs.readFileSync(new URL('../../e2e/recorded/menus-listed-when-open-1/form.html', import.meta.url), 'utf8');
const PANEL = ['panel-form.js', 'page/open-asks.js', 'page/review-payload.js'];
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });
const LIMIT = 60000;
const timed = (name, body) => test(name, {timeout: LIMIT + 15000}, clocked(LIMIT, body));

/** Run `act` on a page holding `html` with the fill's and the panel's scripts. */
async function on(html, act) {
  const page = await browser.newPage();
  onHang(() => page.close());
  try {
    page.setDefaultTimeout(capOf(30000));
    at('opening the form');
    await page.route('**/*', route => route.fulfill({contentType: 'text/html; charset=utf-8', body: html}));
    await page.goto('https://jobs.example.com/apply');
    for (const file of [...PAGE_FILES, ...PANEL]) await page.addScriptTag({content: source(file)});
    at('the check');
    return await act(page);
  } finally { await page.close(); }
}
const readMenus = page => page.evaluate(() => window.__jobadabraReadMenus());
const rows = page => page.evaluate(async () => Object.fromEntries((await window.__jobadabraDescribeForm()).map(row => [row.label, row])));
const held = page => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[role=combobox]')].map(el => [el.dataset.q || el.id, el.dataset.value || ''])));
const answer = (field, value, use = 'fill', category = 'normal') => ({field, value, use, category, confidence: 'high'});
/** One fill with `answers` by question. -> its summary */
const fill = async (page, answers, letter = '') => {
  const form = await rows(page);
  const list = answers.map(([label, ...rest]) => answer(form[label].field, ...rest));
  return page.evaluate(([all, text]) => window.__jobadabraExtensionFill(all, {first_name: 'Test', email: 'test@example.com', phone: '+41790000000'}, null, text, false), [list, letter]);
};
const RESIDE = 'Do you currently reside in the location specified for this role?', BEFORE = 'Have you ever worked for us before?', LANGS = 'Which languages do you speak?', POLICY = 'I have read the Candidates Privacy Policy.';

timed('a closed menu\'s choices are read by the fill, and nothing on the page is picked or left open', () => on(RECORDED, async page => {
  assert.deepEqual((await rows(page))[RESIDE].options, undefined, 'the closed page does not say');
  const counts = await readMenus(page);
  assert.deepEqual([counts.opened, counts.listed, counts.stopped], [4, 4, '']);
  const form = await rows(page);
  assert.deepEqual([form[RESIDE].options, form[LANGS].options, form[LANGS].multiple, form[RESIDE].multiple], [['Yes', 'No'], ['English', 'French', 'German', 'Romanian', 'Russian'], true, undefined]);
  assert.deepEqual(form[POLICY].options, ['Acknowledge/Confirm']);
  assert.deepEqual(await held(page), {reside: '', before: '', langs: '', policy: ''});
  assert.equal(await page.locator('[aria-expanded=true]').count(), 0);
  assert.equal((await readMenus(page)).opened, 0, 'one opening per menu');
}));

timed('a place is refused for a yes/no menu: never picked, never proposed; a listed answer still is', () => on(RECORDED, async page => {
  await readMenus(page);
  await fill(page, [[RESIDE, 'Geneva, Switzerland', 'propose'], [BEFORE, 'Geneva, Switzerland']]);
  assert.deepEqual([(await held(page)).reside, (await held(page)).before], ['', '']);
  assert.equal(await page.evaluate(() => document.getElementById('reside').dataset.jobadabraSuggested), undefined);
  await fill(page, [[RESIDE, 'Yes', 'propose']]);
  assert.equal(await page.evaluate(() => document.getElementById('reside').dataset.jobadabraSuggested), 'Yes');
  assert.equal((await held(page)).reside, '', 'a proposal is not typed');
}));

timed('every language the menu offers is picked, what it does not offer is named, and no level is chosen', () => on(RECORDED.replace("'English', 'French'", "'English', 'French (native)'"), async page => {
  await readMenus(page);
  const summary = await fill(page, [[LANGS, 'English && Romanian && Russian && Romansh && French'], [BEFORE, 'No']]);
  assert.deepEqual([(await held(page)).langs, (await held(page)).before], ['English|Romanian|Russian', 'No']);
  assert.ok(summary.todo.some(line => /Romansh, French/.test(line)), summary.todo.join(' / '));
  assert.deepEqual(await page.evaluate(() => { const el = document.querySelector('[data-q=langs]'); return [JSON.parse(el.dataset.jobadabraPicks), window.__jobadabraReadBack.writtenByUs(el)]; }), [['english', 'romanian', 'russian'], true], 'each pick noted, for the check before Submit');
  assert.equal(await page.locator('[aria-expanded=true]').count(), 0);
}));

// A menu that closes after each pick, opens 60 ms after a press and keeps the old list in the page 250 ms for its closing animation (Codex on #4973).
const CLOSING = `<label for="m">Languages</label><div><button type="button" id="m" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-controls="l" data-jobadabra-several></button></div><script>(() => {
  const m = document.getElementById('m'), taken = []; let list = null;
  const close = () => { const old = list; list = null; m.setAttribute('aria-expanded', 'false'); setTimeout(() => old?.remove(), 250); };
  m.addEventListener('click', () => { if (list) return close(); m.setAttribute('aria-expanded', 'true'); setTimeout(() => {
    const mine = list = document.createElement('div'); mine.id = 'l'; mine.setAttribute('role', 'listbox');
    for (const name of ['English', 'French', 'German']) { const o = document.createElement('div'); o.setAttribute('role', 'option'); o.textContent = name;
      o.addEventListener('click', () => { if (list !== mine) return; taken.push(name); m.textContent = taken.join(', '); close(); }); mine.append(o); }
    document.body.append(mine); }, 60); });
})()</script>`;
timed('a menu that closes after each pick gets every answer, though its old list is still leaving the page', () => on(CLOSING, async page => {
  const result = await page.evaluate(() => window.__jobadabraControls.setCustomSelect(document.getElementById('m'), 'English && German && French'));
  assert.deepEqual([result, await page.textContent('#m')], [{ok: true}, 'English, German, French']);
}));

timed('an agreement drawn as a menu is never picked, whatever the answer says', () => on(RECORDED, async page => {
  await readMenus(page);
  await fill(page, [[POLICY, 'Acknowledge/Confirm'], [BEFORE, 'No']]);
  assert.equal((await held(page)).policy, '');
}));

timed('the panel reads each question once, by its words, and reports how the form draws it', () => on(RECORDED, async page => {
  await readMenus(page);
  const summary = await fill(page, [[BEFORE, 'No']], 'Dear team');
  const labels = summary.trace.map(row => row.label);
  assert.equal(summary.trace.find(row => row.label === LANGS).required, true);
  assert.equal((await rows(page))[LANGS].required, true);
  assert.ok(labels.includes('Cover Letter') && !labels.some(label => /apply-|\(required\)/.test(label)), labels.join(' / '));
  const {fields, asks} = await page.evaluate(() => {
    const list = window.__jobadabraPanelForm.fields();
    return {fields: list.map(({label, required, filled, unread}) => [label, required, filled, !!unread]), asks: window.__jobadabraOpenAsks(list, label => /privacy/i.test(label))};
  });
  assert.deepEqual(fields, [['First Name', true, true, false], ['Email', true, true, false], ['Phone', true, true, false], ['Cover Letter', false, true, false],
    [RESIDE, true, false, false], [BEFORE, true, true, false], [LANGS, true, false, false], [POLICY, true, false, false]]);
  assert.deepEqual(asks.map(({label, type, options, multiple, agreement, section}) => [label, type, options.length, multiple, agreement, section]),
    [[RESIDE, 'combobox', 2, false, false, 'Your application'], [LANGS, 'combobox', 5, true, false, 'Your application'], [POLICY, 'combobox', 1, false, true, 'Your application']]);
  assert.match(asks[2].text, /We keep your data for two years\. Read the Candidates Privacy Policy\./);
  assert.deepEqual(asks[2].links, [{text: 'Candidates Privacy Policy', url: 'https://jobs.example.com/privacy'}]);
  assert.equal(new Set(asks.map(ask => ask.key)).size, 3);
}));

timed('two fields with one label are two rows with keys that stay', () => on('<form><h3>Job 1</h3><label for="a">Start date *</label><input id="a"><h3>Job 2</h3><label for="b">Start date *</label><input id="b"></form>', async page => {
  const look = () => page.evaluate(() => window.__jobadabraOpenAsks(window.__jobadabraPanelForm.fields(), () => false).map(({label, section, key}) => [label, section, key]));
  const first = await look();
  assert.deepEqual(first.map(([label, section]) => [label, section]), [['Start date', 'Job 1'], ['Start date', 'Job 2']]);
  assert.notEqual(first[0][2], first[1][2]);
  assert.deepEqual(await look(), first);
}));

timed('reporting the open questions changes nothing the form judge or the seal before Submit reads, and writes on the page once', () => on(RECORDED, async page => {
  await readMenus(page);
  await fill(page, [[BEFORE, 'No']], 'Dear team');
  const seen = async () => ({seal: (await page.evaluate(`(${submissionPage})('inspect', {control: 'Send application'})`)).seal, sketch: JSON.stringify(await page.evaluate(functionSource('account-fill.js', 'export function accountSketch')))});
  const report = () => page.evaluate(async () => {
    let writes = 0;
    const watch = new window.MutationObserver(list => { writes += list.length; });
    watch.observe(document.documentElement, {subtree: true, childList: true, attributes: true, characterData: true});
    const rows = window.__jobadabraOpenAsks(window.__jobadabraPanelForm.fields(), () => false).length;
    writes += watch.takeRecords().length;
    return {rows, writes};
  });
  const before = await seen();
  assert.ok(before.seal && before.sketch.length > 100);
  assert.deepEqual(await report(), {rows: 3, writes: 3}, 'the key of each open question, nothing else');
  assert.deepEqual(await seen(), before);
  assert.deepEqual(await report(), {rows: 3, writes: 0});
}));

// A page of one control each; `did` counts what a press there did.
const one = (control, script = '') => `<!doctype html><html><body><form><label for="m">Pick one *</label>${control}<input id="other" aria-label="Other"><button type="submit">Send</button></form><script>
window.did = 0; const m = document.getElementById('m'); document.querySelector('form').addEventListener('submit', event => { event.preventDefault(); window.did += 100; });
m.addEventListener('click', () => { window.did += 1; ${script} });</script></body></html>`;
const MENU = 'id="m" role="combobox" aria-haspopup="listbox" aria-expanded="false"';
const toggle = 'const open = m.getAttribute("aria-expanded") !== "true"; m.setAttribute("aria-expanded", String(open));';
const did = page => page.evaluate(() => window.did);

timed('a control not proven to be a closed menu is never pressed', async () => {
  for (const control of [`<button type="submit" ${MENU}></button>`, `<button ${MENU}></button>`, `<a href="/next"><button type="button" ${MENU}></button></a>`,
    '<button type="button" id="m" role="combobox" aria-haspopup="dialog" aria-expanded="false"></button>', '<button type="button" id="m" role="combobox" aria-haspopup="listbox"></button>',
    `<button type="button" ${MENU}>Submit application</button>`]) {
    await on(one(control), async page => { assert.equal((await readMenus(page)).opened, 0, control); assert.equal(await did(page), 0, control); });
  }
});

const SECOND = '<label for="n">Second *</label><button type="button" id="n" role="combobox" aria-haspopup="listbox" aria-expanded="false" onclick="window.did += 10"></button>';
/** What reading a page of two menus did, when pressing the first runs `script`. */
const afterPress = script => on(one(`<button type="button" ${MENU}></button>${SECOND}`, script), async page => ({...await readMenus(page),
  ...await page.evaluate(() => ({did: window.did, open: document.querySelectorAll('[aria-expanded=true]').length, read: document.getElementById('m').hasAttribute('data-jobadabra-listed')}))}));

timed('a dialog that opens instead of a list ends the reading', async () => {
  const seen = await afterPress('document.body.insertAdjacentHTML("beforeend", "<div role=dialog>Sign in</div>");');
  assert.deepEqual([seen.stopped, seen.did], ['a dialog opened', 1]);
});

timed('another page address ends the reading', async () => {
  const seen = await afterPress('history.pushState({}, "", "/step-2");');
  assert.deepEqual([seen.stopped, seen.did], ['the page moved on', 1]);
});

timed('a menu whose words changed ends the reading', async () => {
  const seen = await afterPress(`${toggle} m.textContent = "Zurich";`);
  assert.deepEqual([seen.stopped, seen.did, seen.open], ['a menu changed', 2, 0]);
});

timed('a menu that loads its list slowly is closed unread and left as it was', async () => {
  const seen = await afterPress(`${toggle} setTimeout(() => document.body.insertAdjacentHTML("beforeend", "<div role=listbox id=l><div role=option>Late</div></div>"), 2000); m.setAttribute("aria-controls", "l");`);
  assert.deepEqual([seen.read, seen.open], [false, 0]);
});

timed('a list that shows only a part of its choices is not taken as whole', () => on(one(`<button type="button" ${MENU}></button>`, `${toggle} document.getElementById("l")?.remove(); m.setAttribute("aria-controls", "l");
  if (open) document.body.insertAdjacentHTML("beforeend", "<div role=listbox id=l style='height:40px;overflow:auto'><div style='height:4000px'><div role=option>Albania</div><div role=option>Austria</div></div></div>");`), async page => {
  const counts = await readMenus(page);
  assert.deepEqual([counts.opened, counts.listed], [1, 0]);
}));

timed('no menu opens while the person types, and one that is open closes when they start', async () => {
  await on(RECORDED, async page => {
    await page.click('#first'); await page.keyboard.type('Ada');
    const counts = await readMenus(page);
    assert.deepEqual([counts.opened, counts.stopped, await page.inputValue('#first')], [0, 'the person is typing', 'Ada']);
  });
  await on(RECORDED.replace('}, 60);', '}, 600);'), async page => {
    await page.evaluate(() => { window.reading = window.__jobadabraReadMenus(); });
    await page.waitForSelector('[aria-expanded=true]');
    await page.keyboard.press('Shift');
    const counts = await page.evaluate(() => window.reading);
    assert.deepEqual([counts.opened, counts.listed, counts.stopped, await page.locator('[aria-expanded=true]').count()], [1, 0, 'the person is typing', 0]);
  });
});

// A243 (27, 23 Dec 2026, seen live): the choices of a box that searches a list were never read, so the drawer asked for free text the list then refused.
const search = (id, value, shuts, opens = 'click') => `<p><label for="${id}">${id} *</label><input id="${id}" value="${value}" role="combobox" aria-expanded="false" aria-required="true"></p><script>(() => { const box = document.getElementById("${id}"); let list = null;
  const shut = () => { list?.remove(); list = null; box.setAttribute("aria-expanded", "false"); };
  const open = () => { shut(); window.opened = (window.opened || 0) + 1; list = document.createElement("div"); list.id = "${id}-list"; list.setAttribute("role", "listbox"); box.setAttribute("aria-controls", list.id); box.setAttribute("aria-expanded", "true");
    for (const name of ["LinkedIn", "Podcast", "Other"].filter(each => each.toLowerCase().includes(box.value.toLowerCase()))) { const item = document.createElement("div"); item.setAttribute("role", "option"); item.textContent = name; list.append(item); } document.body.append(list); };
  box.addEventListener("${opens}", open); box.addEventListener("input", open); ${shuts} })();</script>`;
for (const [how, shuts, opens] of [['Escape', 'box.addEventListener("keydown", event => { if (event.key === "Escape") shut(); });'], ['leaving the box', 'box.addEventListener("blur", shut);', 'focus'], ['a press elsewhere', 'document.addEventListener("mousedown", event => { if (event.target !== box) shut(); });', 'mousedown']]) {
  timed(`a search box's list, closed by ${how}, is read once with nothing typed, offered as choices that may not be all, and left closed and empty`, () => on(`<form>${search('Heard', '', shuts, opens)}${search('Source', 'LinkedIn', shuts, opens)}</form>`, async page => {
    const counts = await readMenus(page);
    assert.deepEqual([counts.opened, counts.listed, counts.stopped], [1, 1, ''], 'the box that holds words is not opened');
    const [ask, all, box] = await page.evaluate(() => [window.__jobadabraOpenAsks(window.__jobadabraPanelForm.fields(), () => false).find(each => /Heard/.test(each.label)), window.__jobadabraPanelForm.choicesOf(document.getElementById('Heard'), null), document.getElementById('Heard').value]);
    assert.deepEqual([ask.options, ask.search, all, box, await page.locator('[role=option]').count()], [['LinkedIn', 'Podcast', 'Other'], true, null, '', 0]);
  }));
}
