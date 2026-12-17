// A field that "did not take" its answer says what control it is, in fixed words (extension/page/fill-report.js __jobadabraControlShape), so the next case names its cause.
// 17 Dec 2026, Nebius (careers.nebius.com, Full automation): two selects did not take their answers and the log said only "select". Never a value.
import test from 'node:test';
import assert from 'node:assert/strict';
import {loadJsdom, openPage} from './helpers/page.js';

const JSDOM = await loadJsdom();
const FORM = `<form>
  <select id="worked"><option value="">Select…</option><option value="no">No, I have not</option><option value="yes">Yes</option></select>
  <select id="country" hidden><option value="">--</option><option value="CH">Switzerland</option></select>
  <div id="custom" role="combobox">Select…</div>
</form>`;

test('a select tells whether the answer is one of its options, whether it is shown and whether it holds anything', {skip: !JSDOM}, () => {
  const window = openPage(JSDOM, FORM);
  const shape = (id, answer) => window.__jobadabraControlShape(window.document.getElementById(id), answer);
  window.document.getElementById('worked').getClientRects = () => [{}];   // jsdom has no layout: this one is drawn
  assert.equal(shape('worked', 'No'), 'select:shown:3opts:unlisted:empty', 'the answer "No" is not an option of its own ("No, I have not")');
  assert.equal(shape('worked', 'Yes'), 'select:shown:3opts:listed:empty', 'listed, yet empty: the page did not keep the choice');
  assert.equal(shape('country', 'Switzerland'), 'select:hidden:2opts:listed:empty', 'a hidden native menu behind a drawn one');
  assert.equal(shape('custom', 'Switzerland'), 'div/combobox:shown:0opts:-:set', 'a drawn menu: its words are what it holds');
  assert.equal(window.__jobadabraControlShape(null, 'x'), 'missing');
  assert.ok(!shape('worked', 'No').includes('No'), 'never the answer itself');
  window.close();
});
