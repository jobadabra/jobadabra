/* global document, window */
// The bottom bar in the real window (owner, 23 Dec 2026: one story at a time): news stays until it is opened, a press opens that run, a check that found nothing takes nothing over. Layer 2.
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
const NOW = Date.now();   // clock: relative to now, the bar keeps news for two hours
const iso = minutes => new Date(NOW - minutes * 60000).toISOString();
const run = (id, kind, minutes, more) => ({id: NOW - id, kind, trigger: 'schedule', where: 'mac', ok: true, startedAt: iso(minutes + 1), endedAt: iso(minutes), log: [], ...more});
const RUNS = [run(1, 'mail', 2, {updates: [], summary: 'Mail: 0 new email(s) classified, 0 update(s)'}), run(2, 'search', 10, {new: 7}),
  run(3, 'mail', 20, {updates: ['💬 Reply received · Acme — SRE'], summary: 'Mail: 1 new email(s) classified, 1 update(s)'})];
let seen;

before(() => {
  if (needsElectron.skip) return;
  seen = probeWindow({files: {'runs.json': RUNS}, timeout: 180000, script: async kit => {
    const $ = id => document.getElementById(id);
    const bar = () => ({title: $('activity-title').textContent, more: $('activity-more').hidden ? '' : $('activity-more').textContent, act: $('activity-act').hidden ? '' : $('activity-act').textContent, height: $('activity-bar').offsetHeight});
    const open = () => !$('activity-panel').hidden;
    const out = {};
    await kit.until(() => window.__activity && $('activity-title').textContent.startsWith('7 new jobs'), 'the search on the bar');
    out.first = bar();
    $('activity-story').click();
    await kit.until(open, 'the panel');
    out.panel = $('activity-selected').textContent;
    out.whileOpen = bar();
    $('activity-toggle').click();
    out.closed = !open();
    out.second = bar();
    $('activity-act').click();
    await kit.until(open, 'the reply in the panel');
    out.reply = $('activity-selected').textContent;
    $('activity-toggle').click();
    out.quiet = bar();
    return out;
  }}).result;
});

test('the newest news is the story, not the later check that found nothing; the next one waits behind it', live, async () => {
  const {first} = await seen;
  assert.match(first.title, /^7 new jobs/);
  assert.deepEqual([first.more, first.act, first.height], ['+1 more', 'See the jobs', 56]);
});

test('a press on the story opens that run; the bar then leaves it out, also after the panel closes', live, async () => {
  const {panel, whileOpen, closed, second} = await seen;
  assert.equal(panel, 'Find jobs');
  assert.equal(whileOpen.title, 'Reply received · Acme — SRE');
  assert.equal(closed, true);
  assert.deepEqual([second.title, second.more, second.act], ['Reply received · Acme — SRE', '', 'Read it']);
});

test('its button opens the email; with everything read, the bar sums up the day', live, async () => {
  const {reply, quiet} = await seen;
  assert.equal(reply, 'Gmail check');
  assert.doesNotMatch(quiet.title, /Reply received|^7 new jobs/);
  assert.deepEqual([quiet.more, quiet.act], ['', '']);
});
