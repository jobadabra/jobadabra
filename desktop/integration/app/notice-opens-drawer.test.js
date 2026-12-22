/* global document, window */
// A192 (owner, 22 Dec 2026: "by clicking on it, open that job drawer or apply session drawer"), layer 2: the app's real window on the demo's data. A press on a pop-up's words opens the drawer of
// what it names: a job (also one the list filters out), a session, a session that is over (its job), and a job that is gone says so.
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
let seen;

before(() => {
  if (needsElectron.skip) return;
  ({result: seen} = probeWindow({timeout: 180000, script: async kit => {
    await kit.until(() => window.__jp.shared.allJobs?.length && window.__jp.sessions.length, 'the jobs and a session');
    const [{toastMessage}, {jobPlace, sessionPlace}] = await Promise.all([import('./pages/startup.js'), import('./targets.js')]);
    const press = async (title, place) => {
      toastMessage(title, '', place, 'info');
      (await kit.until(() => [...document.querySelectorAll('.toast')].find(one => one.textContent.includes(title)), `the toast ${title}`)).querySelector('.toast-next').click();
    };
    const shown = id => !document.getElementById(id).hidden;
    const shut = () => { for (const id of ['job-drawer-layer', 'ss-drawer-layer']) document.getElementById(id).hidden = true; };
    const out = {};
    const job = window.__jp.shared.allJobs[0], session = window.__jp.sessions[0];
    await kit.go('jobs');
    for (const row of document.querySelectorAll('.job-row')) row.remove();   // filtered out: not on screen
    await press('One job', jobPlace(job));
    out.job = await kit.until(() => shown('job-drawer-layer') && document.getElementById('job-drawer-layer').textContent.includes(job.title), "the job's drawer");
    shut();
    await press('One session', sessionPlace(session));
    out.session = await kit.until(() => shown('ss-drawer-layer') && window.__jp.openSession?.id === session.id, "the session's drawer");
    shut();
    await press('A session that is over', {view: 'sessions', session: 'gone', job: job.url});
    out.over = await kit.until(() => shown('job-drawer-layer') && !shown('ss-drawer-layer'), "its job's drawer");
    shut();
    await press('A session that is gone, its job unknown', {view: 'sessions', session: 'gone-for-good'});
    out.nobody = await kit.until(() => [...document.querySelectorAll('.toast')].some(one => /not in your list any more/.test(one.textContent)) && !shown('ss-drawer-layer'), 'no other drawer, and words');
    for (const toast of document.querySelectorAll('.toast')) toast.remove();
    await press('A job that is gone', {view: 'jobs', job: 'https://jobs.example.test/removed'});
    out.gone = await kit.until(() => [...document.querySelectorAll('.toast')].find(one => /not in your list any more/.test(one.textContent)), 'the words for a gone job') && true;
    return out;
  }}));
});

test('A192, A193: a press on a pop-up opens the drawer of the job or session it names, never another one\'s', live, () => {
  assert.deepEqual(seen, {job: true, session: true, over: true, nobody: true, gone: true});
});
