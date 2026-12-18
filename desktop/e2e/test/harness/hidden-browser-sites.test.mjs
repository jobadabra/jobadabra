// Guard: privacy — without it, a suite with no fixture forms server starts the app's hidden browser with no host map, and a background fill reaches real sites.
// Why (19 Dec 2026): the journey suite's first local runs, before it turned its browser option on, loaded the real recruitee.com home page in the hidden browser (GETs only, nothing filled or sent).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {hiddenBrowserEnv, noSitesEnv} from '../../lib/hidden-browser-env.mjs';

const rulesOf = env => JSON.parse(env.JOBADABRA_E2E_BACKGROUND_BROWSER_ARGS).find(arg => arg.startsWith('--host-resolver-rules='));

test('without the forms server the hidden browser resolves no site, only this computer', () => {
  const rules = rulesOf(noSitesEnv());
  assert.match(rules, /MAP \* ~NOTFOUND/, 'every name is unresolvable');
  assert.doesNotMatch(rules, /MAP [a-z0-9.-]+ 127\.0\.0\.1/, 'and no site is mapped anywhere');
  assert.match(rulesOf(hiddenBrowserEnv(4443)), /MAP \* ~NOTFOUND/, 'with the forms server, every other name stays unresolvable too');
});

test('every suite context gives the hidden browser a host map: the fixture one, or none at all', () => {
  const source = fs.readFileSync(new URL('../../lib/context.mjs', import.meta.url), 'utf8');
  assert.match(source, /Object\.assign\(browserEnv, hiddenBrowserEnv\(ctx\.forms\.port\)\);[^\n]*\n\s*\} else Object\.assign\(browserEnv, noSitesEnv\(\)\);/, 'a suite without `browser` gets noSitesEnv');
});
