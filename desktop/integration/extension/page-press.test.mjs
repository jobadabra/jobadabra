// Guard: safety — the click the app holds as a Send is the one on the button the AI named, before the page gets it; "Next" and a field are never one (lib/page-press.js, double-send table O3).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {onControl} from '../../lib/page-press.js';

const HTML = `<style>*{margin:0;padding:0}button,input{display:block;width:200px;height:40px}</style>
<form onsubmit="return false"><input id="name"><input id="box" type="checkbox"><input id="pick" role="combobox"><button>Send application</button></form><button type="button">Next</button><button type="submit"><span>Send  application</span></button><div id="host"></div>
<script>document.getElementById('host').attachShadow({mode: 'open'}).innerHTML = '<style>button{display:block;width:200px;height:40px}</style><button>Send application</button>';</script>`;
const click = (x, y) => ({t: 'mouse', type: 'mousePressed', button: 'left', x, y});

test('only a click or a key on the named button counts, also inside a shadow root', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(HTML);
    const cdp = await page.context().newCDPSession(page);
    const on = message => onControl(cdp, message, 'Send application');
    const middle = async selector => { const box = await page.locator(selector).boundingBox(); return click(box.x + box.width / 2, box.y + box.height / 2); };
    assert.equal(await on(await middle('body > button[type=submit] span')), true, 'the button, through its inner span');
    assert.equal(await on(await middle('#host button')), true, 'inside the shadow root');
    assert.equal(await on(await middle('body > button[type=button]')), false, '"Next"');
    assert.equal(await on(await middle('#name')), false, 'a field');
    await page.focus('body > button[type=submit]');
    assert.equal(await on({t: 'key', key: 'Enter'}), true);
    assert.equal(await on({t: 'key', key: ' '}), true);
    // Why (1 Jan 2027, Server applying's read): a space in a name, or Enter picking from a list, is no Submit; one that does send is heard from the page itself.
    for (const field of ['#name', '#box', '#pick']) {
      await page.focus(field);
      for (const key of [' ', 'Enter']) assert.equal(await on({t: 'key', key}), false, `${key === ' ' ? 'Space' : key} in ${field}`);
    }
    assert.equal(await onControl(cdp, await middle('body > button[type=submit]'), ''), false, 'no button named: nothing is guessed');
  } finally { await browser.close(); }
});
