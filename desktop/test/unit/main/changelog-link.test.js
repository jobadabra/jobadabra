// "See what's new" goes to a version's own page only when the site answers 200 for it, else to the list (A156: the page was a 404 for the minutes before CI drafted the notes).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {changelogList, changelogOf} from '../../../renderer/changelog-url.js';
import {changelogLink} from '../../../lib/changelog-link.js';

test('a 200 gives the version\'s page, a 404 or any other answer gives the list, one HEAD each', async () => {
  const asked = [];
  const answering = status => async (url, options) => { asked.push([url, options.method]); return {status}; };
  assert.equal(await changelogLink('0.9.89', answering(200)), changelogOf('0.9.89'));
  for (const status of [404, 500, 301]) assert.equal(await changelogLink('0.9.89', answering(status)), changelogList, String(status));
  assert.deepEqual(new Set(asked.map(([, method]) => method)), new Set(['HEAD']));
  assert.equal(asked.length, 4);
});

test('a failed or timed-out check, or a version that is not one, gives the list and never throws', async () => {
  assert.equal(await changelogLink('0.9.89', async () => { throw new Error('offline'); }), changelogList);
  for (const version of ['', undefined, '../admin', 'x y']) assert.equal(await changelogLink(version, async () => assert.fail('no request')), changelogList);
});
