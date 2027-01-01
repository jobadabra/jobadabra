// Guard: safety — the click the app holds as a Send is the one on the button the AI named, before the page gets it; "Next" and a field are never one (lib/page-press.js, double-send table O3).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {onControl} from '../../lib/page-press.js';

const HTML = `<style>*{margin:0;padding:0}button,input{display:block;width:200px;height:40px}</style>
<input id="name"><button type="button">Next</button><button type="submit"><span>Send  application</span></button><div id="host"></div>
<script>document.getElementById('host').attachShadow({mode: 'open'}).innerHTML = '<style>button{display:block;width:200px;height:40px}</style><button>Send application</button>';</script>`;
const click = (x, y) => ({t: 'mouse', type: 'mousePressed', button: 'left', x, y});

test('only a click or a key on the named button counts, also inside a shadow root', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(HTML);
    const cdp = await page.context().newCDPSession(page);
    const on = message => onControl(cdp, message, 'Send application');
    assert.equal(await on(click(100, 100)), true, 'the button, through its inner span');
    assert.equal(await on(click(100, 140)), true, 'inside the shadow root');
    assert.equal(await on(click(100, 60)), false, '"Next"');
    assert.equal(await on(click(100, 20)), false, 'a field');
    await page.focus('button[type=submit]');
    assert.equal(await on({t: 'key', key: 'Enter'}), true);
    await page.focus('#name');
    assert.equal(await on({t: 'key', key: ' '}), false);
    assert.equal(await onControl(cdp, click(100, 100), ''), false, 'no button named: nothing is guessed');
  } finally { await browser.close(); }
});
