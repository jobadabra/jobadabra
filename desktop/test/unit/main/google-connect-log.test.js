// A failed Connect Google writes the engine's last lines to the app log (lib/apply-handlers.js googleFailLines), so the next report says why.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {googleFailLines} from '../../../lib/apply-handlers.js';

// Owner, 3 Dec 2026 (a Windows tester's Connect Google failed with no trace); Gitar on #4495: the only trace must not drop silently.
test('the log keeps the engine\'s last 3 lines, the home folder written as ~', () => {
  const home = 'C:\\Users\\tester';
  const lines = ['Opening Google', 'one', `google: no shared Google app at ${home}\\AppData\\Local\\Programs\\jobadabra-desktop\\resources\\pilot\\config\\google_oauth_client.json`, 'This copy of Jobadabra came without its Google sign-in.'];
  assert.deepEqual(googleFailLines(lines, home), ['one', 'google: no shared Google app at ~\\AppData\\Local\\Programs\\jobadabra-desktop\\resources\\pilot\\config\\google_oauth_client.json', 'This copy of Jobadabra came without its Google sign-in.']);
  assert.deepEqual(googleFailLines([], home), []);
});
