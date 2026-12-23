/* global window, document */
// page/deep-dom.js: the page scripts' lookups see fields in open shadow roots, never our own panel's, and a component drawn again right after a lookup is read afresh, not from the kept list.
// Why (Claude review on #4879): a 250 ms kept list served detached roots after a re-render, so a read-back saw the old field. Real headless Chrome.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';

const DEEP = fs.readFileSync(new URL('../../../extension/page/deep-dom.js', import.meta.url), 'utf8');
let browser, page;
before(async () => {
  browser = await chromium.launch(); page = await browser.newPage();
  await page.setContent(`<body><input id="light"><div id="host"></div><div id="jobadabra-panel"></div><script>
    document.getElementById('host').attachShadow({mode: 'open'}).innerHTML = '<input id="deep" value="old">';
    document.getElementById('jobadabra-panel').attachShadow({mode: 'open'}).innerHTML = '<input id="ours">';
  </script></body>`);
  await page.addScriptTag({content: DEEP});
});
after(async () => { await browser?.close(); });

test('fields in the page and in open shadow roots are found; our own panel\'s are not', async () => {
  assert.deepEqual(await page.evaluate(() => window.__jobadabraDeep.all('input').map(el => el.id)), ['light', 'deep']);
  assert.equal(await page.evaluate(() => window.__jobadabraDeep.byId('ours')), null);
});

test('a component drawn again right after a lookup is read afresh, not from the kept list', async () => {
  const values = await page.evaluate(() => {
    const before = window.__jobadabraDeep.byId('deep').value;
    const fresh = document.createElement('div');
    fresh.attachShadow({mode: 'open'}).innerHTML = '<input id="deep" value="new">';
    document.getElementById('host').replaceWith(fresh);
    return [before, window.__jobadabraDeep.byId('deep')?.value];
  });
  assert.deepEqual(values, ['old', 'new']);
});

test('a component added right after a lookup, in the same task, is found at once', async () => {
  const found = await page.evaluate(() => {
    window.__jobadabraDeep.all('input');   // a lookup keeps the list
    const late = document.createElement('div');
    late.attachShadow({mode: 'open'}).innerHTML = '<input id="late">';
    document.body.append(late);
    return !!window.__jobadabraDeep.byId('late');
  });
  assert.equal(found, true);
});

test('field keys reused in separate components cannot route an answer to the first component', async () => {
  for (const file of ['radios', 'browser-form-fastpath']) await page.addScriptTag({content: fs.readFileSync(new URL(`../../../extension/page/${file}.js`, import.meta.url), 'utf8')});
  const result = await page.evaluate(() => {
    for (const label of ['Yes', 'No']) {
      const host = document.createElement('div');
      host.attachShadow({mode: 'open'}).innerHTML = '<input id="answer"><input type="radio" name="choice" aria-label="' + label + '">';
      document.body.append(host);
    }
    window.__jobadabraNoGuard = true;
    const ops = window.__jobadabraRadios({norm: s => s, labelOf: el => el.getAttribute('aria-label'), questionOf: () => '', LEGAL: /consent/, visible: () => true});
    const picked = ops.pickRadio('choice', 'Yes');
    const {skipped} = window.__jobPilottoFillKnownFields([{field: 'answer', value: 'Test'}]);
    const [, secondKey] = ops.nativeGroups().keys();
    const scopedPick = ops.pickRadio(secondKey, 'No');
    return {picked, scopedPick, checked: window.__jobadabraDeep.all('input[type=radio][name="choice"]').map(el => el.checked),
      skipped, values: window.__jobadabraDeep.all('#answer').map(el => el.value)};
  });
  assert.deepEqual(result, {picked: false, scopedPick: true, checked: [false, true], skipped: ['answer'], values: ['', '']});
});

test('a checkbox key must identify a single box across components', async () => {
  await page.evaluate(() => {
    window.__jobadabraFillKit = {LEGAL: /consent/, labelOf: el => el.id, questionOf: () => ''};
    for (const key of ['id', 'name']) {
      const host = document.createElement('div');
      host.attachShadow({mode: 'open'}).innerHTML = '<input type="checkbox" ' + key + '="shared">';
      document.body.append(host);
    }
    document.body.insertAdjacentHTML('beforeend', '<input type="checkbox" id="single">');
  });
  await page.addScriptTag({content: fs.readFileSync(new URL('../../../extension/page/fill-checks.js', import.meta.url), 'utf8')});
  const result = await page.evaluate(() => {
    const {setCheckbox} = window.__jobadabraFillKit;
    return [setCheckbox('shared', 'yes'), setCheckbox('single', 'yes'), ...window.__jobadabraDeep.all('input[type=checkbox]').map(el => el.checked)];
  });
  assert.deepEqual(result, [false, true, true, false, false]);
});

test('attaching a root to an existing host needs no unrelated document mutation', async () => {
  assert.equal(await page.evaluate(() => {
    const host = document.createElement('div');
    document.body.append(host);
    const deep = window.__jobadabraDeep;
    if (deep.byId('hydrated')) return false;
    host.attachShadow({mode: 'open'}).innerHTML = '<input id="hydrated">';
    return deep.byId('hydrated') === host.shadowRoot.firstChild;
  }), true);
});

test('real typing never retries a key that was ambiguous when the answer was recorded', async () => {
  for (const file of ['aim.js', 'fill-verify.js']) await page.addScriptTag({content: fs.readFileSync(new URL(`../../../extension/page/${file}`, import.meta.url), 'utf8')});   // in the order of page-files.js
  const counts = await page.evaluate(() => {
    const hosts = ['id', 'name'].map(key => {
      const host = document.createElement('div');
      host.attachShadow({mode: 'open'}).innerHTML = '<input ' + key + '="retry-key">';
      document.body.append(host);
      return host;
    });
    window.__jobadabraNoteNotTaken('retry-key', 'Test');
    const count = () => window.__jobadabraNotTakenSpots().length;
    const both = count();
    hosts[1].remove();
    const afterRemoval = count();
    window.__jobadabraNoteNotTaken('retry-key', 'Test');
    const unique = count();
    document.body.append(hosts[1]);
    return [both, afterRemoval, unique, count()];
  });
  assert.deepEqual(counts, [0, 0, 1, 0]);
});
