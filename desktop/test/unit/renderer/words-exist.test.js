// Every word a screen names by its full key is in the English catalog (each language falls back to it); a missing one shows its raw key to the person.
// Why (Codex on #4998, 20 Dec 2026): "Sending…" was removed from a catalog while the drawer's Submit still named it, so the button would have read "pagesPipeline.readySending".
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {t} from '../../../i18n/index.js';

const DESKTOP = new URL('../../../', import.meta.url);
const filesIn = dir => fs.readdirSync(new URL(dir, DESKTOP), {recursive: true}).map(name => `${dir}${String(name).replaceAll('\\', '/')}`).filter(name => name.endsWith('.js'));

test('no screen names a word that is in no catalog', async () => {
  for (const name of fs.readdirSync(new URL('i18n/', DESKTOP)).filter(one => one.endsWith('.js'))) await import(new URL(`i18n/${name}`, DESKTOP));
  await import('../../../renderer/date.js');   // registers the time words itself
  const missing = [];
  let seen = 0;
  for (const file of filesIn('renderer/')) {
    const source = fs.readFileSync(new URL(file, DESKTOP), 'utf8');
    for (const [, key] of source.matchAll(/\bt\('([a-z]\w*(?:\.\w+)+)'/g)) { seen++; if (t(key) === key) missing.push(`${file}: ${key}`); }
  }
  assert.ok(seen > 500, `positive control: read ${seen} keys`);
  assert.deepEqual(missing, []);
});
