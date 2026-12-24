// The form's own help text under a box ("If "no", list "N/A"") goes to the AI with the question; an error, an alert or the label again does not (A300, 24 Dec 2026).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadJsdom, openPage } from './helpers/page.js';

const JSDOM = await loadJsdom(), skip = JSDOM ? false : 'jsdom is not installed here';

test('a box\'s hint is read by its own reference, and only a hint', { skip }, async (t) => {
  const window = openPage(JSDOM, `<form>
    <label for="basis">What is the basis of your work authorization?</label><input id="basis" aria-describedby="basis-hint basis-error basis-none" aria-errormessage="basis-error"><div id="basis-hint"><p>If "no", list "N/A".</p></div><p id="basis-error">This field is required.</p>
    <label for="mail">Email</label><input id="mail" aria-describedby="mail-alert mail-off"><p id="mail-alert" role="alert">Enter an email</p><p id="mail-off" hidden>Never shown</p>
    <label for="team">Team size: people you led</label><select id="team" aria-describedby="team-hint"><option>1</option><option>2</option></select><p id="team-hint">people you led</p>
    <label for="town">Town</label><input id="town"></form>`);
  t.after(() => window.close());
  const hints = Object.fromEntries((await window.__jobadabraDescribeForm()).map((row) => [row.field, row.hint]));
  assert.deepEqual(hints, { basis: 'If "no", list "N/A".', mail: undefined, team: undefined, town: undefined });
});
