// The person's own AI answered and none of its answers could be used: the run says so, how many jobs wait, and asks what next (owner, 14 Dec 2026: "Stop + ask"; "Never switch by itself").
import '../../../i18n/screens-helpers.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {aiLimitHead} from '../../../renderer/run-status.js';
import {answersUnusable} from '../../../lib/pipeline-tasks.js';
import {oneRun, TRIAL_KEY} from '../../../lib/ai-free.js';

const STOP = "AI stopped: Antigravity's answers could not be used, 8 job(s) left for the next check";
const run = {ok: true, kind: 'search', log: ['Skipped job a: CliUnusable: …', STOP, '⏱ 48 found job(s) wait for the next refresh, to be scored (best places and closest jobs first)'],
  report: ["12 job(s) not scored: Antigravity's answers could not be used"]};

test('a search that ended in order without its scores says which AI, why, how many jobs wait, and offers both ways on', () => {
  const head = aiLimitHead(run, 'Find jobs');
  assert.equal(head.title, 'Antigravity could not score your jobs');
  assert.match(head.summary, /60 jobs wait for a score/);
  assert.deepEqual([head.fix.label, head.fix.score, head.again.label, head.again.score], ['Use Built-in AI for this search', 'built-in', 'Try again', 'own']);
});

test('with only the log line the count is its own; a run still going, a clean run and another stop say nothing of it', () => {
  assert.match(aiLimitHead({...run, log: [STOP], report: []}).summary, /8 jobs wait/);
  assert.equal(aiLimitHead({...run, live: true}), null);
  assert.equal(aiLimitHead({ok: true, kind: 'search', log: ['Scored 3 of 3 job(s)']}), null);
  assert.equal(aiLimitHead({ok: false, kind: 'search', log: ['AI stopped: Claude Code is not signed in, 3 job(s) left for the next check']}).fix.score, undefined);
});

test('a key at its limit and a too old Antigravity ask the same way, each with its own reason and fix', () => {
  const with_ = line => aiLimitHead({ok: true, kind: 'search', log: [`AI stopped: ${line}, 3 job(s) left for the next check`]});
  const free = with_('your Gemini key reached its free limit');
  assert.deepEqual([free.title, free.summary, free.fix.score, free.again.score], ['Gemini could not score your jobs', 'Your Gemini key reached its free limit. 3 jobs wait for a score.', 'built-in', 'own']);
  assert.match(with_('your Gemini key reached its limit').summary, /^Your Gemini key reached its limit\./);
  const old = with_('Antigravity is too old for Jobadabra: update it');
  assert.deepEqual([old.fix.label, old.fix.view, old.again.label, old.again.score], ['Update Antigravity', 'settings', 'Use Built-in AI for this search', 'built-in']);
});

test('the scoring queue does not start again by itself on an AI whose answers could not be used', () => {
  assert.equal(answersUnusable(STOP), true);
  assert.equal(answersUnusable('AI stopped: Claude Code is not signed in, 3 job(s) left for the next check'), false);
});

test('Built-in AI for one run: that run only; the engine and the own key in Settings are not touched, and the billed fallback is off', async () => {
  const secrets = {ANTHROPIC_API_KEY: 'sk-ant-own', [TRIAL_KEY]: 'JPF1.inst.tok'}, saved = [];
  const storage = {secret: name => secrets[name], setSecret: (name, value) => { secrets[name] = value; }, saveSettings: value => saved.push(value), settings: () => ({aiEngine: 'antigravity'})};
  const {ok, env} = await oneRun(storage, {}, () => assert.fail('a kept token needs no website call'));
  assert.equal(ok, true);
  assert.deepEqual([env.JOBADABRA_AI_ENGINE, env.JOBADABRA_AI_FALLBACK, env.ANTHROPIC_API_KEY], ['api', '', 'JPF1.inst.tok']);
  assert.match(env.ANTHROPIC_BASE_URL, /\/api\/ai$/);
  assert.deepEqual([secrets.ANTHROPIC_API_KEY, saved], ['sk-ant-own', []]);
});
