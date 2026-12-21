// A hand-over notice names the job and the company it is about (A115: "Application needs you" alone, while another job was starting).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {namedNotice} from '../../../lib/fill-notice.js';
import {activityHandoff} from '../../../i18n/activity-notices.js';
import {SUPPORTED_LOCALES, setLocale} from '../../../i18n/index.js';
import {goesOnByItself} from '../../../lib/check-resume.js';

test('the sentence starts with the job and the company; with neither known it stays as it is', () => {
  assert.equal(namedNotice({title: 'Platform Engineer', company: 'Harbor Labs'}, 'Solve the check.'), 'Platform Engineer · Harbor Labs: Solve the check.');
  assert.equal(namedNotice({company: 'Harbor Labs'}, 'Solve the check.'), 'Harbor Labs: Solve the check.');
  assert.equal(namedNotice({}, 'Solve the check.'), 'Solve the check.');
});

// The two endings of a CAPTCHA notice: our own run fills on once the check is solved (Send stays the person's); where it cannot, today's words.
test('where the run goes on after the check, the notice says so and who presses Send; after a Submit press or a site asking twice it does not', async () => {
  const held = {manualOverride: true, reason: 'captcha_runtime', state: 'manual_submit_required'};
  const cases = [[held, true], [{...held, reason: 'captcha_preflight'}, true], [{...held, check: {again: 1}}, true],
    [{...held, attempt: {id: 'a'}}, false], [{...held, submittedAt: 5}, false], [{...held, check: {again: 2}}, false]];
  for (const [state, goes] of cases) assert.equal(goesOnByItself(state), goes);
  for (const locale of SUPPORTED_LOCALES) {
    setLocale(locale);
    for (const reason of ['captcha_runtime', 'captcha_preflight']) {
      const on = activityHandoff(reason, undefined, {goesOn: true}), theirs = activityHandoff(reason);
      assert.notEqual(on, theirs, `${locale} ${reason}`);
      assert.match(on, /Jobadabra/);
      assert.doesNotMatch(theirs, /Jobadabra/);
    }
    assert.equal(activityHandoff('sign_in_required', undefined, {goesOn: true}), activityHandoff('sign_in_required'), 'no other reason changes');
  }
  setLocale('en');
  assert.match(activityHandoff('captcha_runtime', undefined, {goesOn: true}), /Solve the check, then Jobadabra goes on\. You press Send\.$/);
  assert.match(activityHandoff('captcha_runtime'), /press Submit yourself\.$/);
});
