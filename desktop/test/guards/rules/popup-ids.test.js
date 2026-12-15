// Guard: data — every pop-up has a stable name, so the pop-up counts (renderer/popup-events.js, Admin → Growth → Pop-ups) never lump a new one into "unnamed".
// Owner, 15 Dec 2026: "a guard that every dialog in the app has an id (it fails when a new unnamed one appears)". It reads the source: a <dialog> in the markup, a dialog made
// in code, a page's question (confirmPopup, openPopup) and an app question (dialog.showMessageBox through the app's own pop-up) each carry their name.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';

const desktop = new URL('../../../', import.meta.url);
const read = file => fs.readFileSync(new URL(file, desktop), 'utf8');
const walk = dir => fs.readdirSync(new URL(dir, desktop), {withFileTypes: true}).flatMap(entry => entry.isDirectory()
  ? (['vendor', 'node_modules'].includes(entry.name) ? [] : walk(`${dir}${entry.name}/`)) : /\.js$/.test(entry.name) ? [`${dir}${entry.name}`] : []);
const NAME = /^[a-z][a-z0-9-]{0,39}$/;
// The text of each call of `fn` from its opening parenthesis, as far as `reach` characters: enough to hold its options.
const calls = (source, fn, reach = 450) => [...source.matchAll(new RegExp(`\\b${fn}\\(`, 'g'))].map(match => ({at: source.slice(0, match.index).split('\n').length, text: source.slice(match.index, match.index + reach)}));

test('every <dialog> in the window\'s markup has an id in the fixed shape', () => {
  const tags = read('renderer/index.html').match(/<dialog\b[^>]*>/g);
  assert.ok(tags.length > 30);
  for (const tag of tags) assert.ok(NAME.test(/\bid="([^"]+)"/.exec(tag)?.[1] || ''), `a dialog without a name: ${tag}`);
});

test('every dialog made in code gets its name in the same file', () => {
  for (const file of walk('renderer/')) {
    const source = read(file);
    if (!/createElement\('dialog'\)|\bel\('dialog'/.test(source)) continue;
    assert.match(source, /(?:\.id = |\bid: )'[a-z][a-z0-9-]*-?[a-z0-9]*'|dataset\.popup = /, `${file} makes a dialog with no name: set dialog.id (popup-events.js counts it by that)`);
  }
});

test('every page question names its pop-up', () => {
  for (const file of walk('renderer/').filter(name => name !== 'renderer/own-popup.js')) {   // own-popup.js defines them and draws the app's own questions, which carry their name
    const source = read(file);
    for (const fn of ['confirmPopup', 'openPopup']) {
      for (const call of calls(source, fn)) {
        if (/^\s*(?:\/\/|\*)/.test(source.split('\n')[call.at - 1])) continue;   // a comment naming it
        assert.match(call.text, /\bpopup: '[a-z][a-z0-9-]*'/, `${file}:${call.at}: ${fn}(…) needs {popup: '<name>'}`);
      }
    }
  }
});

// An app question whose options come from a function or a caller: where its name is written instead.
const NAMED_ELSEWHERE = {
  'claudeConsentOptions()': 'lib/native-notices.js', 'updater.windowsExplanation(update)': 'lib/updater.js',
  'options': 'built beside the call (app-reminders, two-installs) or by every askBox caller (lib/lifecycle.js)',
};
test('every app question through the app\'s own pop-up names it', () => {
  for (const file of [...walk('lib/'), 'main.js']) {
    if (file === 'lib/own-popup-handlers.js') continue;
    const source = read(file);
    for (const call of calls(source, 'dialog\\??\\.showMessageBox')) {
      const args = /showMessageBox\(([^,]+),\s*([^)]*\)?)/.exec(call.text)?.[2]?.trim() || '';
      const before = source.slice(Math.max(0, source.indexOf(call.text) - 200), source.indexOf(call.text));
      if (/\bpopup\b/.test(call.text) || /\bpopup\b/.test(before)) continue;
      const elsewhere = Object.keys(NAMED_ELSEWHERE).find(name => args.startsWith(name) || call.text.includes(`, ${name})`));
      assert.ok(elsewhere, `${file}:${call.at}: name this question: {popup: '<name>', …}`);
    }
  }
  assert.match(read('lib/native-notices.js'), /popup: 'claude-consent'/);
  assert.match(read('lib/updater.js'), /popup: 'update-windows'/);
  assert.match(read('lib/lifecycle.js'), /askBox\(\{popup: 'quit-sessions'/);
});
