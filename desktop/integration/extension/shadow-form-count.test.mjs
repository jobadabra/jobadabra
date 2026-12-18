// A form built of web components keeps its fields in open shadow roots: the page's counts (page-reads.js shapeOfPage) see them, as the AI's sketch and the fill do.
// Why (18 Dec 2026, owner's app, a one-click application page drawn by web components): the AI judged the page a form (rung 2), but the count saw 0 fields (it read the light DOM only),
// so the self-correction "a form with no fields" (fill-flow-read.js correctPage) forgot the right answer and the digest called the page a posting: the form was never filled.
// The SHAPE, not a site: a custom element whose open shadow root holds the inputs. A real headless Chrome runs the extension's own count.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {shapeOfPage} from '../../../extension/page-reads.js';

const SHADOW_FORM = `<body><h1>Apply</h1><apply-form></apply-form>
<script>
  customElements.define('apply-field', class extends HTMLElement {
    connectedCallback() { const root = this.attachShadow({mode: 'open'}); root.innerHTML = this.getAttribute('html'); }
  });
  customElements.define('apply-form', class extends HTMLElement {
    connectedCallback() {
      const root = this.attachShadow({mode: 'open'});
      root.innerHTML = '<form><label>First name<input name="first" required></label><label>Email<input name="email" type="email"></label>'
        + '<apply-field html="&lt;label&gt;Phone&lt;input type=tel&gt;&lt;/label&gt;"></apply-field>'
        + '<label>Why us?<textarea></textarea></label><label>CV<input type="file"></label><button>Submit</button></form>';
    }
  });
</script></body>`;
const LIGHT_FORM = '<body><form><label>First name<input name="first"></label><label>Why us?<textarea></textarea></label><input type="file"></form></body>';

async function countsOn(html) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(html);
    return await page.evaluate(shapeOfPage);
  } finally { await browser.close(); }
}

test('the owner\'s case: fields drawn in open shadow roots (nested too) are counted, so a form the AI called a form is never "a form with no fields"', async () => {
  const counts = await countsOn(SHADOW_FORM);
  assert.deepEqual([counts.fields, counts.textareas, counts.files, counts.anyFiles], [3, 1, 1, 1]);
});

test('positive control: a form in the page itself is counted as before', async () => {
  const counts = await countsOn(LIGHT_FORM);
  assert.deepEqual([counts.fields, counts.textareas, counts.files, counts.anyFiles], [1, 1, 1, 1]);
});
