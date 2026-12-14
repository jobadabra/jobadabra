// A page question answered by the person's own Antigravity (the first real run, 14 Dec 2026), registered by journeys.test.js so the shared scenario file stays within its size limit.
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {Antigravity} from '../lib/ai/antigravity-cli.js';
import {decidePageKind} from '../lib/server-pages.js';

const DIGEST = {outcome: 'phone', verb: 'tell_person', numbers: [1], press_kind: '', form_frame: -1, confidence: 0.9};
// An answer with every required field of the schema it was given: the digest's as a person would read the posting, any other question's left unsure.
const EMPTY = {string: '', number: 0, integer: 0, boolean: false, array: [], object: {}};
function whole({required, properties}) {
  if (required.includes('outcome')) return DIGEST;
  return Object.fromEntries(required.map(name => [name, properties[name].enum?.at(-1) ?? EMPTY[[properties[name].type].flat()[0]] ?? null]));
}
// No real `agy` ran this: a stand-in that behaves as that run's log says and as Google documents (antigravity.google/docs/subagents): with its own tools on it uses one; not told the fields in the question, it leaves some out.
const spawnFn = (file, args, {cwd}) => {
  const child = Object.assign(new EventEmitter(), {stdout: new EventEmitter(), stderr: new EventEmitter(), kill: () => {}});
  child.stdin = {on: () => {}, end: prompt => setImmediate(() => {
    const agent = fs.readFileSync(path.join(cwd, '.agents', 'agents', 'jobadabra', 'agent.md'), 'utf8');
    const full = whole(JSON.parse(fs.readFileSync(args[args.indexOf('--json-schema') + 1], 'utf8')));
    const told = JSON.parse(prompt).message.content.includes('"required"');
    const events = [...(/excludeDefaultComponents: true/.test(agent) ? [] : [{event: 'step_update', step_update: {step_type: 'tool', tool_name: 'view_file'}}]),
      {event: 'result', result: {status: 'SUCCESS', response: '', structured_output: told ? full : Object.fromEntries(Object.entries(full).slice(0, 1)), usage: {input_tokens: 700, output_tokens: 30}}}];
    child.stdout.emit('data', events.map(event => `${JSON.stringify(event)}\n`).join(''));
    child.emit('close', 0);
  })};
  return child;
};

test('scenario: an unsure posting is read by the person\'s own Antigravity: it answers with every field, without opening a file (14 Dec 2026)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-journey-agy-'));
  const storage = {path: name => path.join(dir, name), settings: () => ({})};
  const client = new Antigravity({binary: '/fake/agy-journey', spawnFn, run: (file, args, options, done) => done(null, 'gemini-4-hydrogen-low\n'), log: () => {}});
  const candidates = [{n: 1, kind: 'phone', position: 'main', text: '044 555 01 00'}, {n: 2, kind: 'sentence', position: 'main', text: 'Fragen? Rufen Sie uns an'}];
  const body = {url: 'https://jobs.example.com/accountant', title: 'Real Estate Accountant', headings: ['Real Estate Accountant'], controls: [], buttons: ['Login'], candidates, digest: true, fresh: true};
  const answer = await decidePageKind(storage, body, {client});
  assert.equal(answer.by, 'digest', JSON.stringify(answer).slice(0, 300));
  assert.equal(answer.digest?.outcome, 'phone');
});
