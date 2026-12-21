// What a running update says (renderer/update-view.js): the button and the pop-up from one state, on the Mac and on Windows.
import assert from 'node:assert/strict';
import test from 'node:test';
import {setLocale} from '../../../i18n/index.js';
import {updateButton, updateView} from '../../../renderer/update-view.js';

const MB = 1048576, NOW = 1_000_000_000, base = {version: '0.9.79', beta: true, from: '0.9.78', step: 'download', started: NOW - 85_000, bytes: 68 * MB, total: 161 * MB, quiet: 0};
const at = (state, platform = 'darwin') => updateView({...base, ...state}, {platform, now: NOW});
test.beforeEach(() => setLocale('en'));

test('a download says its percent, MB and time left', () => {
  assert.equal(updateButton(base), 'Downloading 42%');
  const {title, progress, buttons, note} = at({});
  assert.deepEqual([title, progress.right, buttons], ['Updating to 0.9.79 beta', '42% · 68 of 161 MB', ['close']]);
  assert.match(progress.steps[0].text, /, about 2 min left$/);
  assert.match(note, /Always Allow/);
});

test('without a size there is no percent and no time left, only what arrived', () => {
  const {progress} = at({total: 0, started: NOW - 86_000});
  assert.deepEqual([updateButton({...base, total: 0}), progress.right, progress.share, progress.steps[0].text], ['Downloading…', '68 MB', null, 'Download the new version']);
});

test('a stand-still is said, with no time left, and offers Start again and the download page', () => {
  const {lead, progress, buttons} = at({quiet: 40});
  assert.equal(updateButton({...base, quiet: 40}), 'Download not moving');
  assert.match(lead, /40 seconds/);
  assert.deepEqual([progress.steps[0].text, buttons], ['Download the new version', ['page', 'restart', 'close']]);
});

test('the steps after it are ticked one by one', () => {
  const kinds = step => at({step}).progress.steps.map(each => each.kind).join();
  assert.deepEqual([kinds('download'), kinds('unpack'), kinds('restart')], ['now,next,next', 'done,now,next', 'done,done,now']);
  assert.deepEqual([updateButton({...base, step: 'unpack'}), updateButton({...base, step: 'restart'})], ['Unpacking…', 'Restarting…']);
});

test('a failure says why, that the old version still works, and how to go on', () => {
  const lost = at({step: 'failed', why: 'lost', bytes: 68 * MB}), other = at({step: 'failed', why: '', error: 'Move Jobadabra to Applications first, then update.'});
  assert.equal(updateButton({...base, step: 'failed'}), 'Update failed');
  assert.match(lost.lead, /connection was lost.*68 of 161 MB/);
  assert.match(lost.note, /still have 0\.9\.78/);
  assert.deepEqual([other.lead, lost.buttons], ['Move Jobadabra to Applications first, then update.', ['report', 'page', 'again']]);
});

test('Windows: its installer shows the rest, and nothing is said of a Keychain', () => {
  const {progress, note} = at({}, 'win32');
  assert.deepEqual([progress.steps.length, progress.steps[1].text, note], [2, 'The installer opens and shows its own progress', '']);
});

test('every language has its own words for every state', () => {
  const words = locale => { setLocale(locale); return [updateButton(base), updateButton({...base, quiet: 40}), updateButton({...base, step: 'failed'}), at({}).title, at({}).note, at({quiet: 40}).lead, at({step: 'failed', why: 'lost'}).note]; };
  const en = words('en');
  for (const locale of ['de', 'fr', 'it', 'es', 'ro', 'ru']) words(locale).forEach((text, i) => { assert.notEqual(text, en[i], `${locale} ${i}`); assert.doesNotMatch(text, /[{}]|pagesUpdate/); });
});
