// One reading of what stopped a run's AI, for every place that says it (renderer/ai-stop.js). Plays 14 Dec 2026: a person's own Gemini key over its quota was headlined
// "Your Anthropic API spending limit was reached", and a search whose scoring stopped said "12 steps did not finish".
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

const realInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => realInterval(...args).unref();   // the imported pages own background clocks
install();
const doc = globalThis.document, found = doc.getElementById.bind(doc);
doc.getElementById = id => {
  let node = found(id);
  if (!node) { node = doc.createElement('div'); node.id = id; doc.body.append(node); }
  return node;
};
globalThis.window.dispatchEvent = () => true;
doc.hasFocus ??= () => false;
globalThis.matchMedia ??= () => ({matches: false});
globalThis.window.pilot = new Proxy({state: async () => ({settings: {}, secrets: {}})}, {get: (all, key) => all[key] || (() => null)});
const {STOP_REASONS, aiStop} = await import('../../../renderer/ai-stop.js');
const {stopReason, stopText, stopTitle} = await import('../../../i18n/ai-stop-words.js');
const {warnedWords} = await import('../../../i18n/completion-notices.js');
const {pausedEntries, barEntries, groupOf} = await import('../../../renderer/jobs-notices.js');
const {addTone, addWords} = await import('../../../renderer/pages/add-result.js');
const {warningSummary} = await import('../../../renderer/pages/activity-basics.js');
const {ENGINE_IDS} = await import('../../../renderer/ai-engines.js');

// The person's Insight run, 0.9.55, as its technical log showed it (14 Dec 2026): no `ai` in its record yet.
const INSIGHT = ['Search analysis: reading your numbers.', 'Search analysis: asking the AI to write the report.',
  '⚠️ The insight report is paused. Gemini: your Google API key has no credit left or reached its quota, so this AI step is paused. Check it in Google AI Studio (aistudio.google.com → Usage), or switch engines in Settings → Connections → AI.',
  'AI limit reached: Gemini API cannot go on (HTTP 429 RESOURCE_EXHAUSTED, model claude-sonnet-5-5, engine gemini, said "Gemini: your Google API key has no credit left or reached its quota")'];

test('the Insight run over Gemini\'s quota names Gemini, never Anthropic: in its headline and in its notice', () => {
  const run = {kind: 'insight', ok: true, log: INSIGHT};
  assert.deepEqual(aiStop(run), {engine: 'gemini', reason: 'limit'});
  assert.equal(warningSummary(INSIGHT.slice(2), run), 'Your Gemini key reached its limit. Switch AI or try later.');
  assert.equal(warningSummary(INSIGHT.slice(2)), 'Your Gemini key reached its limit. Switch AI or try later.', 'the same from its warnings alone');
  assert.equal(warnedWords(run).trim(), 'Your Gemini key reached its limit. Switch AI or try later.');
});

test('the engine\'s own answer wins: each reason has its words for a key and for a plan, in every language', () => {
  for (const reason of STOP_REASONS) for (const engine of ENGINE_IDS) for (const locale of ['en', 'de', 'fr', 'it', 'es', 'ro', 'ru']) {
    const words = stopReason({engine, reason}, locale);
    assert.doesNotMatch(words, /aiStop|\{|undefined/, `${reason} ${engine} ${locale}`);
    assert.doesNotMatch(words, /[.!]$/);
  }
  assert.equal(stopTitle({engine: 'antigravity', reason: 'unusable'}), "Antigravity's answers could not be used");
  assert.equal(stopTitle({engine: 'gemini', reason: 'freeLimit'}), 'Your Gemini key reached its free limit');
  assert.equal(stopTitle({engine: 'cli', reason: 'limit'}), "Claude Code reached your plan's limit");
});

test('nothing is guessed: a run whose AI answered, a live run, the Built-in AI\'s own limit and a line with no engine say nothing', () => {
  assert.equal(aiStop({ok: true, ai: {engine: 'gemini', answered: 4, stopped: ''}, log: INSIGHT}), null);
  assert.equal(aiStop({live: true, log: INSIGHT}), null);
  assert.equal(aiStop({ok: true, ai: {engine: 'api', answered: 0, stopped: 'builtIn'}}), null);
  assert.equal(aiStop({ok: true, log: ['AI limit reached: the limit']}), null);
});

test('Jobs and Focus keep one line with the reason and Switch AI, only for the AI in use', () => {
  const settings = {aiEngine: 'gemini', aiPaused: {engine: 'gemini', reason: 'limit', at: 'x'}};
  const [row] = pausedEntries({settings, engine: 'gemini'});
  assert.equal(row.title, 'AI paused: your Gemini key reached its limit');
  assert.deepEqual(row.actions, [{label: 'Switch AI', do: 'switch_ai'}]);
  assert.equal(barEntries([{kind: 'stuck', key: 's'}, row])[0], row, 'first in the bar');
  assert.equal(groupOf(row), 'improves', 'applying still works, so never under "Blocks applying"');
  assert.deepEqual(pausedEntries({settings, engine: 'cli'}), [], 'another AI in use: gone at once');
  assert.deepEqual(pausedEntries({settings: {aiEngine: 'gemini'}, engine: 'gemini'}), []);
});

test('Add a job says the reason and the one step; with no known reason, its own words stay', () => {
  const unscored = {ok: true, state: 'unscored', text: 'Added'};
  assert.equal(addWords({...unscored, ai: {engine: 'gemini', answered: 0, stopped: 'limit'}}), 'Added without a score: your Gemini key reached its limit. Switch AI or try later.');
  assert.match(addWords(unscored), /^No score yet/);
  assert.deepEqual([addTone(unscored), addTone({ok: true, state: 'scored'}), addTone({ok: false, reason: 'failed'})], ['warn', 'ok', 'error'], 'amber: added, but not finished');
  assert.equal(stopText('en', 'aiSwitch'), 'Switch AI');
});

// Why (owner, 16 Dec 2026, via coordinator 27: "Either user subscription works, other not"; the words approved as rendered): the pop-up says whose side a stop is on, and its
// one button runs the task again; it no longer offers to switch AI.
test('the pop-up says whose side the stop is on, with Try again; your own AI: nothing is wrong on Jobadabra\'s side', async () => {
  const {announceEnded} = await import('../../../renderer/pages/activity-panel.js');
  doc.getElementById('toasts').replaceChildren();
  announceEnded({id: 7, kind: 'insight', ok: true, warned: true, log: INSIGHT, ai: {engine: 'gemini', answered: 0, stopped: 'limit'}});
  const words = node => [node.textContent || '', ...(node.children || []).map(words)].join(' ');
  const said = words(doc.getElementById('toasts'));
  for (const part of ['Your AI: your Gemini key reached its limit', 'stopped because your own AI did not answer', "Nothing is wrong on Jobadabra's side", 'Try again']) {
    assert.ok(said.includes(part), `${part} in: ${said}`);
  }
  assert.doesNotMatch(said, /unavailable|Anthropic|Switch AI|our side/i);
});

test('an answer we could not use is ours, reported to us, and Try again runs the task again', async () => {
  const {announceEnded} = await import('../../../renderer/pages/activity-panel.js');
  doc.getElementById('toasts').replaceChildren();
  let pressed = 0;
  doc.getElementById('tailor-top').click = () => { pressed += 1; };
  announceEnded({id: 8, kind: 'tailor', ok: true, log: [], ai: {engine: 'antigravity', answered: 0, stopped: 'unusable'}});
  const toast = doc.getElementById('toasts').children[0];
  const words = node => [node.textContent || '', ...(node.children || []).map(words)].join(' ');
  for (const part of ["Jobadabra couldn't use Antigravity's answer", 'This one is on our side, and it was reported to us', 'Your AI is fine', 'Try again']) {
    assert.ok(words(toast).includes(part), `${part} in: ${words(toast)}`);
  }
  assert.ok(toast.className.includes('tone-bad'));
  [...toast.children].find(node => node.className === 'toast-next').click();
  assert.equal(pressed, 1, 'Try again pressed the task\'s own Run button');
});

test('Try again on a stopped browser run ticks only the sites it had not read, as the run card does (Claude review on #4798)', async () => {
  const {announceEnded} = await import('../../../renderer/pages/activity-panel.js');
  const {shared} = await import('../../../renderer/pages/shared.js');
  doc.getElementById('toasts').replaceChildren();
  let pressed = 0;
  doc.getElementById('visits-run').click = () => { pressed += 1; };
  const log = ['  ▸ next · Acme · https://acme.example/jobs', '  ▸ next · Birch · https://birch.example/jobs', '  ▸ done · Acme · 4 jobs', '  ▸ reading · Birch · page 1'];
  announceEnded({id: 10, kind: 'visits', ok: true, log, ai: {engine: 'antigravity', answered: 0, stopped: 'unusable'}});
  [...doc.getElementById('toasts').children[0].children].find(node => node.className === 'toast-next').click();
  assert.equal(pressed, 1);
  assert.deepEqual(shared.visitsPreselect, [{name: 'Birch', url: 'https://birch.example/jobs'}]);
});

test('every stop has its toast words in every language: whose side, the next step, Try again', async () => {
  const {stopToast} = await import('../../../i18n/ai-stop-words.js');
  for (const locale of ['en', 'de', 'fr', 'it', 'es', 'ro', 'ru']) {
    for (const reason of STOP_REASONS) {
      const words = stopToast({engine: 'antigravity', reason}, 'Tailor', locale);
      assert.equal(words.ours, reason === 'unusable', `${locale} ${reason}`);
      for (const part of [words.title, words.body]) assert.doesNotMatch(part, /\{\w+\}/, `${locale} ${reason}: ${part}`);
      assert.ok(words.body.includes('Tailor'), `${locale} ${reason}`);
    }
    assert.notEqual(stopToast.label(locale), locale === 'en' ? '' : stopToast.label('en'), locale);
  }
});

// A person's 0.9.55 search, 14 Dec 2026: every answer of Antigravity was unusable, and the card said "Your search hasn't gone wider yet. Find jobs again searches wider".
test('a search whose AI stopped gives no advice that needs an AI: the stop\'s own card is the only next step', async () => {
  const {employersAdvice} = await import('../../../renderer/onboarding.js');
  const {nextStepLine} = await import('../../../renderer/pages/next-step-line.js');
  const {drawBrowserOffer} = await import('../../../renderer/pages/browser-offer.js');
  const {unsavedRun} = await import('../../../renderer/run-status.js');
  const at = '2026-12-14T08:51:00Z', plan = {steps: [{step: 'employer_sites', left: 5}], at};
  const good = {id: 9, kind: 'search', ok: true, startedAt: '2026-12-14T08:48:00Z', endedAt: at, log: []};
  const stopped = {...good, ai: {engine: 'antigravity', answered: 0, stopped: 'unusable'}};
  const now = Date.parse(at), refused = {settings: {refusedOffer: {sites: ['a'], count: 1, at}}, runs: [good]};
  assert.ok(employersAdvice(good), 'the control: without a stop the advice is there');
  assert.ok(nextStepLine(good, {nextStep: plan, now}));
  assert.equal(employersAdvice(stopped), null);
  assert.equal(nextStepLine(stopped, {nextStep: plan, now}), '');
  assert.equal(drawBrowserOffer(doc.getElementById('activity-next'), stopped, refused), null);
  assert.equal(unsavedRun(stopped), true, 'a result not saved keeps its Read again box, the only way back to it');
  assert.doesNotMatch(readFileSync(new URL('../../../renderer/pages/activity-result-bottom.js', import.meta.url), 'utf8'), /aiStop/);
});

test('the AI stopped and Telegram refused the message: the card, the notice and the pop-up say both', async () => {
  const {aiLimitHead} = await import('../../../renderer/run-status.js');
  const refused = 'Warning: Telegram refused the digest: the bot was blocked or removed from the chat.';
  const run = {kind: 'search', ok: true, log: [refused], ai: {engine: 'api', answered: 0, stopped: 'credits'}};
  const head = aiLimitHead(run, 'Find jobs');
  assert.equal(head.title, 'Your Anthropic key has no credit left');
  assert.match(head.hint, /Telegram refused the digest/);
  assert.match(warnedWords(run), /no credit left.*Telegram message was not delivered/);
});
