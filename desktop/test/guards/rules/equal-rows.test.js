// Rows that are equal have equal buttons, all outlined; only the screen's own main action is solid.
// Why (owner, 23 Dec 2026): "Leave only one solid button per screen/section/card... The rest should be outlined"; of a solid first row: "all the rows are equal … we should just change all of them to outlien".
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';

const read = file => fs.readFileSync(new URL(`../../../renderer/${file}`, import.meta.url), 'utf8');
/** The part of a file from one marker to the next. */
const part = (file, from, to) => { const text = read(file), at = text.indexOf(from), end = text.indexOf(to, at + from.length); assert.ok(at >= 0 && end > at, `${file}: ${from}`); return text.slice(at, end); };

test('no list draws a solid button in its rows', () => {
  const ROWS = {
    'Applying (Needs you, Ready to send)': part('pages/needs-list.js', 'export function rowOf(', '\n}\n'),
    'Focus, Up next': part('pages/focus.js', 'function focusPrimaryActions(', 'return prepRun;'),
    'Suggestions and the Jobs bar': part('pages/focus-suggestions.js', 'export function entryRow(', '\n}\n'),
    'the drawer\'s questions': part('pages/session-needs.js', 'export function needRow(', 'export async function init('),
    'Interviews, drafts': part('pages/interview-lists.js', 'const needsTranscript', 'const menu'),
    'Preferences to review': part('pages/preferences-review.js', 'for (const row of rows)', 'const was'),
  };
  for (const [list, code] of Object.entries(ROWS)) assert.doesNotMatch(code, /'primary[ ']/, list);
});

test('a row\'s button is outlined, the main one in orange, on Jobs and in the drawer too', () => {
  const css = read('style.css');
  assert.match(css, /button\.secondary \{[^}]*border-color: var\(--button-line\)/);
  const filled = [...css.matchAll(/([^{}]*)\{([^}]*)\}/g)].filter(([, , body]) => /background: var\(--signal-solid\)/.test(body)).map(([, selector]) => selector);
  assert.deepEqual(filled.filter(selector => /row-main|state-apply|ss-need-button/.test(selector)), []);
  assert.match(css, /\.row-actions \.state-apply \{[^}]*border-color: var\(--signal-edge\)/);
});
