// A recorded form with an invisible check's corner badge: the extension's own read finds no check to solve, so its `ready` carries no site check and the app holds nothing for one.
// Why (23 Dec 2026, A221, seen live; owner: "Yes, ignore the badge (Recommended)"): the badge was listed as an unsolved check, and every such form was handed over as captcha_runtime.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {loadJsdom, openPage} from './helpers/page.js';
import {siteCheckIn} from '../../extension/background-submit.js';

const JSDOM = await loadJsdom();
// The recorder drops the badge's frame and its address's query: both are put back as the invisible check draws them.
const recorded = () => fs.readFileSync(new URL('../../desktop/e2e/recorded/chosen-picklist-judged-1/form.html', import.meta.url), 'utf8').replace(/<script[\s\S]*?<\/script>/g, '')
  .replace('<div class="grecaptcha-logo"></div>', '<div class="grecaptcha-logo"><iframe width="256" height="60" src="https://www.recaptcha.net/recaptcha/enterprise/anchor?ar=1&amp;size=invisible"></iframe></div>');

/** What the extension reads on `html`: whether a check of the site's stands unsolved (the flag it sends with `ready`). */
function readCheck(html) {
  const {window} = openPage(JSDOM, html);
  // jsdom lays nothing out: the badge and its frame get the place a 1024 x 768 window draws them at.
  window.Element.prototype.getBoundingClientRect = function () { return this.matches('.grecaptcha-badge') ? {width: 256, height: 60, left: 954, right: 1210, top: 694, bottom: 754} : {width: 256, height: 60, left: 0, right: 256, top: 0, bottom: 60}; };
  try {
    for (const file of ['i18n-format.js', 'panel-i18n.js', 'panel-form.js']) window.eval(fs.readFileSync(new URL(`../../extension/${file}`, import.meta.url), 'utf8'));
    globalThis.__jobadabraPanelForm = window.__jobadabraPanelForm;
    return siteCheckIn();
  } finally { delete globalThis.__jobadabraPanelForm; window.close(); }
}

test('a recorded form with only the corner badge has no check to solve; one with a check in the page does', () => {
  const inline = '<form><input required><div><iframe title="check"></iframe><textarea name="g-recaptcha-response" hidden></textarea></div></form>';
  assert.deepEqual([readCheck(recorded()), readCheck(inline)], [false, true]);
});
