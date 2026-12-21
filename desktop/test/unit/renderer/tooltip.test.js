// A149 (owner, 22 Dec 2026): every icon-only button has a tooltip name, and there is one tooltip, never a native title beside it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {place, tipOf} from '../../../renderer/tooltip.js';

const fake = (attrs = {}, text = '') => ({textContent: text, dataset: {}, matches: () => true, getAttribute: name => attrs[name] ?? null, removeAttribute: name => { delete attrs[name]; }, attrs});

test('an icon-only button says its aria-label; a native title is moved so there is only one', () => {
  assert.equal(tipOf(fake({'aria-label': 'Copy'})), 'Copy');
  const titled = fake({title: 'Scales', 'aria-label': 'Scales'});
  assert.equal(tipOf(titled), 'Scales');
  assert.equal(titled.attrs.title, undefined, 'the native title is gone');
  titled.attrs.title = 'Resumes';
  assert.equal(tipOf(titled), 'Resumes', 'a title set again later replaces the words kept before');
  assert.equal(titled.attrs.title, undefined, 'and is moved again');
  assert.equal(tipOf(fake({'aria-label': 'Save'}, 'Save')), '', 'a button with words has no tooltip');
  assert.equal(tipOf(fake({'aria-label': '↺ Start again'})), 'Start again', 'no glyph before the words');
});

test('the tooltip stays inside the window: centred, clamped at the edges, above when there is no room below', () => {
  const view = {width: 400, height: 300}, size = {width: 120, height: 24};
  assert.deepEqual(place({left: 190, top: 100, bottom: 136, width: 36}, size, view), {left: 148, top: 142});
  assert.equal(place({left: 0, top: 100, bottom: 136, width: 36}, size, view).left, 8);
  assert.equal(place({left: 390, top: 100, bottom: 136, width: 36}, size, view).left, 272);
  assert.equal(place({left: 190, top: 270, bottom: 296, width: 36}, size, view).top, 240);
});

test('no icon-only button in the window markup is without a name', () => {
  const html = fs.readFileSync(new URL('../../../renderer/index.html', import.meta.url), 'utf8');
  const bare = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)]
    .filter(([, attrs, inner]) => !inner.replace(/<[^>]*>/g, '').trim() && /<i data-icon|<svg/.test(inner) && !/aria-label=|title=|data-i18n-aria-label=|data-i18n-title=|id="ss-tell"/.test(attrs) && !/<span id=/.test(inner))   // ss-tell is named by pages/report.js; a span with an id holds words drawn at run time
    .map(([, attrs]) => attrs.trim().slice(0, 80));
  assert.deepEqual(bare, []);
});
