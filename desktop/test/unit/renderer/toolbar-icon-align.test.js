// A secondary button in a toolbar row is one flex row, so icon, label and pill share a centre line, through one shared rule, never one rule per button id (owner, 30 Oct 2026: Export's icon sat high while the triage button's did not).
import {readScreenSource} from '../../static-screen-source.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';

const read = name => readScreenSource(new URL(`../../../renderer/${name}`, import.meta.url), 'utf8');

test('the toolbar has one rule that puts the icon, label and pill of every direct secondary button on one centre line', () => {
  assert.match(read('style.css'), /\.toolbar > button\.secondary \{[^}]*display: inline-flex; align-items: center/);
});

test('no toolbar button gets its own icon-alignment rule by id', () => {
  const perId = read('style.css').match(/^#(?:triage-open|jobs-export|add-open) \.icon \{[^}]*\}$/gm) || [];
  assert.deepEqual(perId, []);
});

// Why (owner, 8 Dec 2026: "Move Add, Check apply readiness and Export into the ••• menu. The toolbar becomes search, filter, sort").
test('the toolbar is search, filter and sort; Add, Check apply readiness and Export stay in the page, out of sight, for the ••• menu to press', () => {
  const html = read('index.html');
  const toolbar = html.slice(html.indexOf('<div class="toolbar">'), html.indexOf('<div class="list-bar">')).replace(/<!--[\s\S]*?-->/g, '');
  const outside = toolbar.slice(0, toolbar.indexOf('<span hidden>'));
  assert.deepEqual([...outside.matchAll(/id="([\w-]+)"/g)].map(m => m[1]), ['filter-text', 'filter-status', 'sort-by']);
  const hidden = toolbar.slice(toolbar.indexOf('<span hidden>'));
  for (const id of ['add-open', 'triage-open', 'jobs-export']) assert.match(hidden, new RegExp(`<button[^>]*id="${id}"`), `${id} kept for its flow`);
});
