/* global window, document */
// ID references in a shadow-root form resolve only within the control's own tree, even when another tree reuses the same ID.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {PAGE_FILES} from '../../../extension/page-files.js';

let browser, page;
before(async () => {
  browser = await chromium.launch(); page = await browser.newPage();
  await page.setContent('<body><span id="field-label">External field label</span><span id="menu-label">External menu label</span><span id="group-label">External group label</span><span id="phone-error">External phone error</span><div id="choices" role="listbox"><div role="option">External option</div></div><div id="choice-group"></div><div id="host"></div></body>');
  await page.evaluate(() => {
    document.getElementById('host').attachShadow({mode: 'open'}).innerHTML = `
      <span id="field-label">Local field *</span><input id="field" aria-labelledby="field-label">
      <span id="menu-label">Local menu *</span><div role="listbox" id="choices"><div role="option">Local option</div></div>
      <div role="combobox" id="menu" aria-labelledby="menu-label" aria-controls="choices"></div>
      <span id="phone-error">Local phone error</span><input id="phone" name="phone" type="tel" aria-describedby="phone-error">
      <span id="group-label">Local group</span><div id="group" role="radiogroup" aria-labelledby="group-label"><span role="radio" id="radio" aria-labelledby="field-label"></span><span role="radio">No</span></div>
      <label for="choice-group">Local choice question</label><div id="choice-group"><button type="button">Yes</button><button type="button">No</button></div>`;
    window.__jobadabraNoGuard = true;
  });
  for (const file of PAGE_FILES) await page.addScriptTag({content: fs.readFileSync(new URL(`../../../extension/${file}`, import.meta.url), 'utf8')});
});
after(async () => { await browser?.close(); });

test('ARIA ID references in a shadow-root form use local labels, required marks, group names, and listbox options', async () => {
  const result = await page.evaluate(() => {
    const root = document.getElementById('host').shadowRoot;
    const field = root.getElementById('field'), menu = root.getElementById('menu'), group = root.getElementById('group');
    window.__jobPilottoFillKnownFields([{field: 'phone', value: '+12025550123'}]);
    return {
      label: window.__jobadabraFillKit.labelOf(field),
      required: window.__jobadabraRequired.marked(field),
      menuLabel: window.__jobadabraAsked.menus().find(item => item.el === menu)?.label,
      options: window.__jobadabraReadBack.choicesOf(menu),
      groupName: window.__jobadabraOwnName(group)?.text,
      radioName: window.__jobadabraFillKit.radioOps.nameOf(root.getElementById('radio')),
      phoneError: window.__jobadabraRefusedPhones().find(item => item.field === 'phone')?.message,
    };
  });
  assert.deepEqual(result, {
    label: 'Local field', required: true, menuLabel: 'Local menu', options: ['Local option'],
    groupName: 'Local group', radioName: 'Local field', phoneError: 'Local phone error',
  });
});

test('a label for a group in one shadow tree resolves its local target', async () => {
  const fields = await page.evaluate(() => window.__jobadabraFillKit.radioOps.ariaFields());
  assert.ok(fields.some(field => field.field === 'aria:choice-group'), 'the label names the group in its own tree despite the duplicate outside it');
});

test('a wrapper id cannot hide a unique input from real typing', async () => {
  const found = await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<div id="city"><input name="city" id="city-input"></div>');
    window.__jobadabraNoteNotTaken('city', 'London');
    return window.__jobadabraNotTakenSpots().some(spot => spot.field === 'city');
  });
  assert.equal(found, true);
});

test('identical ARIA group keys never press an option in the wrong component', async () => {
  const clicks = await page.evaluate(() => {
    let pressed = 0;
    for (const title of ['First', 'Second']) {
      const host = document.createElement('div');
      document.body.append(host);
      const root = host.attachShadow({mode: 'open'});
      root.innerHTML = '<div role="radiogroup" id="repeat" aria-label="' + title + '"><button type="button" role="radio">Yes</button><button type="button" role="radio">No</button></div>';
      root.addEventListener('click', () => { pressed++; });
    }
    window.__jobadabraFillKit.radioOps.pickAriaRadio('repeat', 'Yes');
    return pressed;
  });
  assert.equal(clicks, 0);
});
