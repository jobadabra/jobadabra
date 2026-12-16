// A form session left on "Can't reach form" for 2 hours ends: the job goes back to Kit ready first, then the session, with one toast (owner, 17 Dec 2026: "End after 2 h").
import test from 'node:test';
import assert from 'node:assert/strict';
import {endUnreached, UNREACHED_AFTER_MS, unreached} from '../../../lib/unreached-forms.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as terminals from '../../../lib/terminals.js';

const NOW = Date.parse('2026-12-17T12:00:00Z');
const ago = ms => new Date(NOW - ms).toISOString();
const form = (id, extra = {}) => ({id, kind: 'form', url: `https://jobs.example.com/${id}`, title: 'Platform Engineer', company: 'Acme', stuck: 'no-form', stuckAt: ago(UNREACHED_AFTER_MS + 1), outcome: '', ...extra});

test('only a form session on "Can\'t reach form" for 2 hours is ended', () => {
  const sessions = [form('old'), form('young', {stuckAt: ago(UNREACHED_AFTER_MS - 60_000)}), form('account', {stuck: 'account'}), form('stopped', {stuck: 'stopped'}),
    form('hidden', {background: {mode: 'fill'}}), form('done', {outcome: 'submitted'}), form('claude', {kind: 'claude'}), form('unknown', {stuckAt: ''})];
  assert.deepEqual(unreached(sessions, NOW).map(item => item.id), ['old']);
});

test('the job goes back to Kit ready before the session ends; a failed write leaves the session for the next look', async () => {
  const steps = [], toasts = [];
  const deps = {list: () => [form('a'), form('b')], now: () => NOW, toast: notice => toasts.push(notice),
    unapply: async url => { steps.push(`unapply ${url}`); return {ok: !url.endsWith('/b')}; }, end: id => steps.push(`end ${id}`)};
  assert.equal(await endUnreached(deps), 1);
  assert.deepEqual(steps, ['unapply https://jobs.example.com/a', 'end a', 'unapply https://jobs.example.com/b']);
  assert.equal(toasts.length, 1);
  assert.match(toasts[0].body, /Platform Engineer · Acme/);
  assert.equal(toasts[0].tone, 'warn');
});

test('a session is stamped when it gets stuck, and the stamp clears with the stuck state', () => {
  terminals._reset?.();
  terminals.startForm({id: 'f1', url: 'https://jobs.example.com/f1', title: 'SRE', company: 'Acme'});
  assert.equal(terminals.get('f1').stuckAt, '');
  terminals.noteStuck('f1', 'no-form', 'jobs.example.com');
  const stamped = terminals.get('f1').stuckAt;
  assert.ok(Date.parse(stamped) > 0);
  terminals.noteStuck('f1', 'no-form', 'jobs.example.com');
  assert.equal(terminals.get('f1').stuckAt, stamped, 'reported again: still stuck since the first report');
  terminals.clearStuck('f1');
  assert.equal(terminals.get('f1').stuckAt, '');
  terminals.remove('f1');
});

test('a session saved stuck before stuckAt was kept is stamped when restored, so it is ended 2 h later', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'unreached-')), 'sessions.json');
  fs.writeFileSync(file, JSON.stringify([{id: 'old-stuck', kind: 'form', status: 'done', url: 'https://jobs.example.com/x', title: 'SRE', company: 'Acme', stuck: 'no-form', startedAt: new Date(NOW - 5 * 3600_000).toISOString()}]));
  terminals.persist(file);
  terminals.restore(NOW);
  assert.equal(terminals.get('old-stuck').stuckAt, new Date(NOW).toISOString());
  assert.deepEqual(unreached(terminals.list(), NOW + UNREACHED_AFTER_MS).map(item => item.id), ['old-stuck']);
  terminals.remove('old-stuck');
  terminals.persist(null);
});
