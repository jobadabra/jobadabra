// "Add a job" ends in plain words with a next step, in the person's language (renderer/pages/add-result.js): every reason the engine can give (src/import_url.py Refused) has them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {afterEach, test} from 'node:test';
import {setLocale} from '../../../i18n/index.js';
import {addWords} from '../../../renderer/pages/add-result.js';

afterEach(() => setLocale('en'));
const engine = fs.readFileSync(new URL('../../../../src/import_url.py', import.meta.url), 'utf8');
const reasons = [...engine.matchAll(/raise Refused\('(\w+)'/g)].map(match => match[1]);

test('every refusal of the engine has its own words, never the engine\'s text', () => {
  assert.equal(reasons.length, 5, `the engine's reasons: ${reasons}`);
  const said = [...reasons, 'failed'].map(reason => addWords({ok: false, reason, text: 'RAW'}));
  assert.equal(new Set(said).size, said.length, 'one sentence each');
  for (const line of said) assert.doesNotMatch(line, /RAW|pagesJobsFinal/);
});

test('a job added without a score says so and what happens next; with a score, the engine\'s line stays', () => {
  assert.match(addWords({ok: true, state: 'unscored', text: 'RAW'}), /^No score yet: the AI did not answer\./);
  assert.equal(addWords({ok: true, state: '', text: 'Added · Example role · fit 81/100'}), 'Added · Example role · fit 81/100');
  setLocale('fr');
  assert.match(addWords({ok: true, state: 'unscored', text: 'RAW'}), /^Pas encore de score/);
});

test('an answer from before the engine ran keeps its own words, and an empty one is never blank', () => {
  assert.equal(addWords({ok: false, text: 'Connect Notion first.'}), 'Connect Notion first.');
  assert.match(addWords(undefined), /^The job was not added/);
});
