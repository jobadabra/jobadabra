// A form waiting for an AI that never answers (Sentry JOBADABRA-APP-7R), registered by journeys.test.js so the shared scenario file stays within its size limit.
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {Antigravity} from '../lib/ai/antigravity-cli.js';
import {decidePageKind} from '../lib/server-pages.js';

test('scenario: a form asks the person\'s Antigravity and it never answers: the ask is given up at 5 minutes and the fill gets its answer, not 10 minutes of dimmed page (2 Jan 2027)', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-journey-wait-'));
  const storage = {path: name => path.join(dir, name), settings: () => ({})};
  let asked = false;
  const spawnFn = () => Object.assign(new EventEmitter(), {stdout: new EventEmitter(), stderr: new EventEmitter(), kill: () => {},
    stdin: {on: () => {}, end: () => { asked = true; }}});
  const client = new Antigravity({binary: '/fake/agy-silent', lane: 'page', spawnFn, run: (file, args, options, done) => done(null, 'gemini-4-hydrogen-low\n'), log: () => {}});
  t.mock.timers.enable({apis: ['setTimeout']});
  let answer = null;
  const asking = decidePageKind(storage, {url: 'https://jobs.example.com/silent', title: 'Accountant', headings: ['Accountant'], controls: [], buttons: ['Apply'], fresh: true}, {client}).then(said => { answer = said; });
  const settle = async () => { for (let i = 0; i < 50 && !answer; i++) await new Promise(resolve => setImmediate(resolve)); };
  for (let i = 0; i < 200 && !asked; i++) await new Promise(resolve => setImmediate(resolve));
  assert.ok(asked, 'the question reached the program');
  t.mock.timers.tick(5 * 60 * 1000 - 1000);
  await settle();
  assert.equal(answer, null, 'still waiting just before 5 minutes');
  t.mock.timers.tick(2000);
  await settle();
  assert.ok(answer, 'given up at 5 minutes, not at 10');
  await asking;
  assert.match(String(answer.error), /did not answer within 300 s/, JSON.stringify(answer).slice(0, 300));
});
