/* global window, document */
// Where the fill's "Click to choose" hint and outline go on a menu built of a text box beside its arrow (page/fill-menus.js fieldBox): round the whole field, the words on a line under it.
// Why (24 Dec 2026, owner's screenshots: "the yellow borders/UI seems broken"): the hint went in beside the text box inside the menu's own row, squeezed against the arrow and wrapped over it.
// Real Chrome, the real page scripts, a page shaped like that form and the real react-select; no network, no AI, nothing is sent.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {capOf, onHang} from '../../e2e/lib/test-clock.mjs';
import {inlineVendor} from '../../e2e/lib/page-replay.mjs';
import {PAGE_FILES} from '../../../extension/page-files.js';

const FIELD = '.c{display:flex;align-items:center;border:1px solid #ddd;min-height:46px;padding:0 10px}.v{display:grid;flex:1}.v>*{grid-area:1/1}.i{display:flex;gap:10px}.row{display:flex;gap:8px}.small{width:200px}.row .tel{flex:1}';
const SHAPED = `<!doctype html><style>body{width:900px;font:15px sans-serif}${FIELD}</style>
<label for=loc>Location *</label><div class="c" id=locbox><div class="v"><div>Select your city</div><input id=loc role=combobox></div><div class="i"><span>⌄</span></div></div>
<label for=cc>Phone *</label><div class=row id=phonerow><div class="c small" id=ccbox><div class="v"><div>S...</div><input id=cc role=combobox></div><div class="i"><span>×</span><span>⌄</span></div></div><input class=tel id=tel value="+41 79 000 00 00"></div>`;
const REACT_SELECT = inlineVendor(fs.readFileSync(new URL('../../e2e/recorded/react-select-real-library-1/form.html', import.meta.url), 'utf8'));

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

/** The page with the fill's scripts, one menu armed. -> {box: the outlined element's id or class, hint: its box, field: the field's box, holdsOther, sameRow} */
async function armed(html, field, answer) {
  const page = await browser.newPage({viewport: {width: 1000, height: 600}});
  onHang(() => page.close());
  try {
    page.setDefaultTimeout(capOf(30000));
    await page.route('**/*', route => route.fulfill({contentType: 'text/html; charset=utf-8', body: html}));
    await page.goto('https://jobs.example.com/apply');
    for (const file of PAGE_FILES) await page.addScriptTag({content: fs.readFileSync(new URL(`../../../extension/${file}`, import.meta.url), 'utf8')});
    return await page.evaluate(([id, value]) => {
      const input = document.getElementById(id) || document.querySelector(`[name="${id}"]`) || document.querySelector('[role=combobox], input[id*=react-select]');
      if (!window.__jobadabraFillKit.armCombo(input.id || id, value)) return null;
      const outlined = [...document.querySelectorAll('*')].find(el => el.style.outline.includes('3px')), hint = document.querySelector('.jobadabra-badge');
      const near = hint.getBoundingClientRect(), box = outlined.getBoundingClientRect();
      return {outlined: outlined.id || outlined.className, holdsInput: outlined.contains(input), holdsOther: !!outlined.querySelector('#tel'),
        hintHeight: near.height, under: near.top >= box.bottom - 1, hintInside: outlined.contains(hint), fieldWidth: box.width};
    }, [field, answer]);
  } finally { await page.close(); }
}

test('a menu of a text box beside its arrow: the outline goes round the whole field and the hint sits on one line under it', async () => {
  const got = await armed(SHAPED, 'loc', 'Geneva, Switzerland');
  assert.equal(got.outlined, 'locbox', 'the whole field is outlined, not the text box inside it');
  assert.ok(got.holdsInput && !got.hintInside && got.under, `the hint is under the field, outside it: ${JSON.stringify(got)}`);
  assert.ok(got.hintHeight < 24, `one line, not squeezed beside the arrow: ${got.hintHeight}px`);
});

test('a phone\'s country beside its number: only the country menu is outlined, and the hint goes under the row', async () => {
  const got = await armed(SHAPED, 'cc', 'Switzerland');
  assert.equal(got.outlined, 'ccbox', 'the country menu only');
  assert.equal(got.holdsOther, false, 'the number beside it is never outlined');
  assert.ok(got.under && got.hintHeight < 24, `under the row, on one line: ${JSON.stringify(got)}`);
});

test('the real react-select: the hint is under its control, on one line', async () => {
  const got = await armed(REACT_SELECT, 'country', 'Switzerland');
  assert.ok(got && got.holdsInput && !got.hintInside && got.under && got.hintHeight < 24, JSON.stringify(got));
});
