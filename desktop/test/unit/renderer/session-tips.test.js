// The tips the extension's panel shows while the person applies (renderer/tips-pool.js, copied by extension/sync.sh; the app's own ticker went on 13 Dec 2026):
// sourced facts, no long lines, valid system names, no promises, and an IT example only where it is marked.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {TIPS} from '../../../renderer/tips-pool.js';

const SYSTEMS = ['greenhouse', 'lever', 'ashby', 'workday', 'smartrecruiters'];

test('the pool is valid: unique ids, short lines, known evidence, https sources, facts are sourced', () => {
  assert.ok(TIPS.length >= 20, 'enough tips to rotate for a while');
  assert.equal(new Set(TIPS.map(tip => tip.id)).size, TIPS.length, 'ids are unique');
  for (const tip of TIPS) {
    assert.ok(tip.text && tip.text.length <= 150, `${tip.id}: one short line`);
    assert.ok(['research', 'recruiters', 'advice', 'to-test'].includes(tip.evidence), `${tip.id}: evidence`);
    if (tip.source) assert.match(tip.source, /^https:\/\//, `${tip.id}: source is https`);
    if (tip.evidence === 'research') assert.ok(tip.source, `${tip.id}: a fact names its source`);
    if (tip.ats) assert.ok(SYSTEMS.includes(tip.ats), `${tip.id}: known system`);
    assert.doesNotMatch(tip.text, /\d+\s?%/, `${tip.id}: no invented percentages`);
  }
});

const BANNED = [[/guarantee/i, 'a promise'], [/\bwill (be )?reject/i, 'a certain rejection'], [/\balways (reject|fail|ban)/i, 'an always'], [/\bevery (recruiter|employer|company|system)\b/i, 'an every'],
  [/\bnever (fails|works)\b/i, 'a never'], [/\b(double|triple|10x)\b/i, 'a multiplier'], [/\d+\s?(%|percent)/i, 'a percentage'], [/\bfake it\b|\bpad\b|\blie\b|\btrick\b/i, 'a trick']];
test('no tip promises an outcome or states a figure it cannot source', () => {
  for (const tip of TIPS) for (const [pattern, what] of BANNED) assert.doesNotMatch(tip.text, pattern, `${tip.id}: ${what}`);
});
test('a tip that says something rejects you says it conditionally', () => {
  for (const tip of TIPS.filter(item => /\breject(s|ed)?\b|auto-reject/i.test(item.text))) assert.match(tip.text, /\b(if|can|may|some|no major|not|never|or only)\b/i, `${tip.id}: reject needs a condition`);
});

// ---- who sees which tip (5 Oct 2026: a nurse or a photographer must not be told to write "Kubernetes, not k8s") ----
// The words only an IT candidate would recognise: the same vocabulary the UI Finder looks for on a non-IT screen (desktop/e2e/lib/uicheck.mjs).
const IT_ONLY = /\b(kubernetes|k8s|terraform|devops|sre|site reliability|ci\/cd|on-?call|deploy(?:ment)?s?|microservices?|docker|aws|gcp|azure|github|stack overflow|leetcode|system design|pull requests?|codebase|refactor)\b/i;

test('every tip with an IT example is marked for IT, and the others read the same for any profession', () => {
  for (const tip of TIPS) {
    if (tip.for) assert.equal(tip.for, 'it', `${tip.id}: the only audience is it`);
    else assert.doesNotMatch(tip.text, IT_ONLY, `${tip.id} has an IT example but is shown to everyone: mark it for: 'it' and give everyone a general tip`);
  }
  assert.ok(TIPS.some(tip => tip.for === 'it') && TIPS.filter(tip => !tip.for).length > TIPS.length / 2, 'most of the pool is general');
});

test('the extension never shows a tip marked for IT: it cannot know the candidate', async () => {
  const {readFileSync} = await import('node:fs');
  const source = readFileSync(new URL('../../../../extension/messages-panel.js', import.meta.url), 'utf8');
  assert.match(source, /TIPS\.filter\(tip => !tip\.for && /);
});
