// One action row under every alert's words (a failure card's button and its links): one centre line, one gap, one link style, whether a link is an <a> or a <button>
// (16 Dec 2026, owner: "FIX THE UI. Alignment, padding": "View 2 details", a button.link, sat lower and bolder than "View technical log", an a.link).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const desktop = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const css = fs.readFileSync(path.join(desktop, 'renderer/components.css'), 'utf8');
const rule = selector => new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`).exec(css)?.[1] || '';

test('an alert\'s actions share one centre line', () => {
  assert.match(rule('.alert-actions'), /align-items: center/);
});

test('every link in an alert\'s actions has one size, weight and line, and no own margin', () => {
  const link = rule('.alert-actions .link');
  assert.match(link, /margin: 0/);
  assert.match(link, /font: 600 var\(--fs-md\)\/1\.4 var\(--font-sans\)/, 'a.link and button.link differ in font until set here');
});

test('the run\'s own line is a band of the result frame, not a box', () => {
  const frame = fs.readFileSync(path.join(desktop, 'renderer/run-result.css'), 'utf8');
  assert.match(frame, /\.run-result > \.activity-message \{ background: transparent; padding: var\(--sp-3\) var\(--sp-4\);/);
});
