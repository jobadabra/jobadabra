// Choosing Google (Gemini API key, Antigravity) or OpenRouter (owner, 14 Dec 2026): the one engine table equals the adapters' own, every company's card opens its
// own key box or plan block, Antigravity's card says that Google may review what it is sent and never offers a "Sign in" button, and a reached limit names the right company.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

const body = install();
const calls = [], toasts = [];
const missing = {state: 'nothing', installed: false, authenticated: false, path: '', version: null, checkedAt: 1, login: ''};
globalThis.window.pilot = new Proxy({platform: 'darwin', claudeCodeStatus: async () => missing, codexStatus: async () => missing, antigravityStatus: async () => missing, verifyAntigravity: async () => missing,
  setAiEngine: async id => { calls.push(['setAiEngine', id]); return {aiEngine: id}; }, useAiEngine: async id => { calls.push(['useAiEngine', id]); return {ok: true, settings: {aiEngine: id}}; }, state: async () => null},
{get: (target, key) => target[key] ?? (async () => ({}))});
const document = globalThis.document, listeners = new Map();
globalThis.addEventListener = (name, fn) => { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); };
globalThis.removeEventListener = (name, fn) => listeners.get(name)?.delete(fn);
const fire = (name, detail) => { for (const fn of listeners.get(name) || []) fn({detail}); return detail; };
for (const target of [globalThis, document]) { target.addEventListener ??= () => {}; target.removeEventListener ??= () => {}; }
globalThis.window.dispatchEvent ??= () => true;

const {shared} = await import('../../../renderer/pages/shared.js');
const {bindEngineToast, engineName, mountEngine} = await import('../../../renderer/pages/ai-engine.js');
const {modelRows} = await import('../../../renderer/pages/model-menu.js');
const {CLI_OF, ENGINE, ENGINE_IDS, FAMILIES} = await import('../../../renderer/ai-engines.js');
const {ENGINE_CHOICES, FAMILY_CARDS, TEXT, canContinue, showFallback, showSkip, withOwnKey} = await import('../../../renderer/ai-engine-view.js');
const {guide, consent, whileTrying} = await import('../../../renderer/ai-plan-guide.js');
const {aiProblem} = await import('../../../renderer/ai-switch-guard.js');
const {alwaysOnNeeds} = await import('../../../renderer/always-on-needs.js');
const {aiLimitHead} = await import('../../../renderer/run-status.js');
const {rows} = await import('../../../i18n/catalogs/ai-engines.js');
const ai = await import('../../../lib/ai/index.js');
const gemini = await import('../../../lib/ai/gemini-api.js'), openrouter = await import('../../../lib/ai/openrouter-api.js'), antigravity = await import('../../../lib/ai/antigravity-cli.js');
bindEngineToast(toast => toasts.push(toast));

const settle = async () => { for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve)); };
const card = (box, id) => box.querySelector(`[data-choice="${id}"]`);
async function chooser(t) {
  calls.length = 0; toasts.length = 0;
  shared.state = {settings: {aiFree: true, aiEngine: 'api'}, secrets: {ANTHROPIC_API_KEY: true}, ownSecrets: {}};
  const panel = document.createElement('div'), box = document.createElement('div');
  panel.id = 'setting-ai';
  panel.append(box);
  const feet = Object.fromEntries(FAMILIES.map(family => { const foot = document.createElement('div'); foot.dataset.family = family; panel.append(foot); return [family, foot]; }));
  body.append(panel);
  t.after(() => panel.remove());
  mountEngine(box, {context: 'settings'});
  await settle();
  return {box, feet, open: () => FAMILIES.filter(family => !feet[family].hidden)};
}

test('the window\'s engine table and the adapters\' are the same engines, families, keys and records', () => {
  assert.deepEqual(ENGINE_IDS, ai.NAMES);
  for (const id of ENGINE_IDS) {
    assert.equal(ENGINE[id].family, ai.ENGINES[id].family, id);
    assert.equal(ENGINE[id].key || '', ai.ENGINES[id].key, id);
    assert.equal(!!ENGINE[id].program, ai.ENGINES[id].localOnly, id);
    assert.equal(ENGINE[id].record, ai.CLI_RECORD[id], id);
    assert.ok(TEXT[id]?.title && TEXT[id].text && TEXT[id].short, `${id} has its card's words`);
    assert.notEqual(engineName(id), id, `${id} has a name in words`);
  }
  assert.deepEqual(Object.keys(TEXT.families), FAMILIES);
  for (const family of Object.keys(CLI_OF)) assert.ok(TEXT.plans[family].notice && TEXT.plans[family].note && TEXT.plans[family].fallback, family);
  for (const choice of ['family-google', 'antigravity', 'family-openrouter']) assert.ok(ENGINE_CHOICES.some(([id]) => id === choice), `⌘K has ${choice}`);
});

test('every word exists in the seven languages, with the same {variables}', () => {
  const names = text => [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();
  for (const [key, words] of Object.entries(rows)) {
    assert.equal(words.length, 7, key);
    for (const word of words) { assert.ok(word.trim(), key); assert.deepEqual(names(word), names(words[0]), key); assert.doesNotMatch(word, /\bMac\b/, `${key}: Windows reads it too`); }
  }
});

test('every word written in index.html is there when the page is first translated, before app.js loads (a key box showed "aiEngines.geminiKey", 14 Dec 2026)', () => {
  const read = file => fs.readFileSync(new URL(`../../../renderer/${file}`, import.meta.url), 'utf8');
  const loaded = [...read('bootstrap.js').matchAll(/^import '(\.\.\/i18n\/[^']+)'/gm)].map(match => match[1].replace('../', './'));
  const keys = [...new Set([...read('index.html').matchAll(/data-i18n(?:-title|-placeholder|-aria-label|-alt)?="([^"]+)"/g)].map(match => match[1]))];
  // A process of its own: this one has registered every word already.
  const script = `${loaded.map(file => `import '${file}';`).join('')} import {t} from './i18n/index.js'; console.log(JSON.stringify(${JSON.stringify(keys)}.filter(key => t(key) === key)));`;
  const out = execFileSync(process.execPath, ['--input-type=module'], {input: script, cwd: new URL('../../../', import.meta.url), encoding: 'utf8'});   // on stdin: the keys are longer than a Windows command line may be
  assert.ok(keys.length > 500);
  assert.deepEqual(JSON.parse(out), []);
});

test('Google: two cards; the API key one shows only Google\'s key box, and a saved key switches to Gemini', async t => {
  const {box, open} = await chooser(t);
  card(box, 'family-google').click(); await settle();
  assert.ok(card(box, 'antigravity') && card(box, 'gemini'));
  assert.deepEqual(open(), []);
  card(box, 'gemini').click(); await settle();
  assert.deepEqual(open(), ['google']);
  assert.deepEqual(calls, [], 'no key yet: nothing switches');
  shared.state = withOwnKey(shared.state, 'GEMINI_API_KEY', {GEMINI_API_KEY: true});
  fire('ai-key-saved', {name: 'GEMINI_API_KEY', switching: false}); await settle();
  assert.deepEqual(calls, [['setAiEngine', 'gemini']]);
  assert.equal(toasts.at(-1).title, 'Switched to Gemini (API key)');
});

test('OpenRouter has one way in, so its card opens its key box at once; another company\'s saved key does not switch to it', async t => {
  const {box, open} = await chooser(t);
  card(box, 'family-openrouter').click(); await settle();
  assert.deepEqual(open(), ['openrouter']);
  assert.equal(card(box, 'openrouter'), null, 'no second row with a single card');
  fire('ai-key-saved', {name: 'GEMINI_API_KEY', switching: false}); await settle();
  assert.deepEqual(calls, []);
  fire('ai-key-saved', {name: 'OPENROUTER_API_KEY', switching: false}); await settle();
  assert.deepEqual(calls, [['setAiEngine', 'openrouter']]);
});

test('Antigravity\'s card says Google may review what it is sent, and where to turn that off (owner, 14 Dec 2026); Claude\'s and Codex\'s do not', async t => {
  const {box} = await chooser(t);
  card(box, 'family-google').click(); await settle();
  card(box, 'antigravity').click(); await settle();
  assert.match(box.textContent, /Google may review what Antigravity is sent, your CV included, unless you turn off Enable Telemetry in it \(type \/config\)/);
  assert.match(box.textContent, /Jobadabra uses its Gemini models, whatever model you pick in Antigravity\./);   // owner, 14 Dec 2026: a Claude model picked inside Antigravity changes nothing here
  const notice = box.querySelectorAll('.engine-notice');
  assert.equal(notice.length, 1);
  assert.equal(notice[0].classList.contains('alert'), false, 'quiet words, no amber box: it asks for nothing (owner, 14 Dec 2026: "too many yellow backgrounds")');
  // Owner's screen, 14 Dec 2026: a card said "could not check" and a line under it "sign in, or your plan has run out", each with its button.
  const alerts = box.querySelectorAll('.alert');
  assert.equal(alerts.length, 1, 'one state, one card');
  assert.match(alerts[0].textContent, /Antigravity is not on this computer yet\./);
  assert.match(alerts[0].textContent, /Install it here, or run this line in Terminal:/);
  assert.match(alerts[0].textContent, /curl -fsSL https:\/\/antigravity\.google\/cli\/install\.sh \| bash/);
  assert.match(alerts[0].textContent, /Your AI stays Built-in AI\./);
  assert.equal(box.querySelectorAll('button.primary').length, 1, 'one main button');
  assert.doesNotMatch(box.textContent, /Try again|could not check|has run out/);
  assert.deepEqual(calls, []);
  card(box, 'family-openai').click(); await settle();
  card(box, 'codex').click(); await settle();
  assert.doesNotMatch(box.textContent, /Google may review/);
});

test('a plan being tried: the AI that stays is in the card, and a state with no button of its own gets "Check again", once; a good check switches', async t => {
  for (const state of ['nothing', 'app-only', 'broken', 'too-old', 'elsewhere', 'sign-in', 'limit', 'check-failed']) for (const family of Object.keys(CLI_OF)) {
    const shown = whileTrying(guide(state, {family, inApp: true}), 'Gemini (API key)');
    assert.equal(shown.after, 'Your AI stays Gemini (API key).');
    assert.equal(shown.actions.length, 1, `${family} ${state}: one button`);
    assert.ok([...shown.actions, ...(shown.more?.actions || [])].filter(action => action.id === 'check').length <= 1, `${family} ${state}`);
  }
  const {box} = await chooser(t), pilot = globalThis.window.pilot, verify = pilot.verifyAntigravity;
  t.after(() => { pilot.verifyAntigravity = verify; });
  pilot.verifyAntigravity = async () => ({...missing, state: 'sign-in', installed: true, login: 'signed-out'});
  card(box, 'family-google').click(); await settle();
  card(box, 'antigravity').click(); await settle();
  assert.deepEqual(calls, []);
  pilot.verifyAntigravity = async () => ({...missing, state: 'ready', installed: true, authenticated: true, login: 'signed-in'});
  box.querySelector('button.primary[data-action="check"]').click(); await settle();
  assert.deepEqual(calls, [['setAiEngine', 'antigravity']]);
});

test('Antigravity signs in inside its own window: the steps are shown, never a "Sign in" button; its install is Google\'s official line', () => {
  const shown = guide('sign-in', {family: 'google', platform: 'darwin', inApp: true});
  assert.deepEqual(shown.actions, []);
  assert.equal(shown.command, 'agy');
  assert.equal(shown.steps.length, 3);
  assert.ok(shown.more.actions.some(action => action.id === 'check'));
  assert.ok(guide('sign-in', {family: 'openai', inApp: true}).actions.some(action => action.id === 'sign-in'), 'Codex keeps its button');
  const ask = consent('google', {platform: 'win32'});
  assert.equal(ask.command, 'irm https://antigravity.google/cli/install.ps1 | iex');
  assert.match(ask.points.join(' '), /Google \(antigravity\.google\)/);
});

test('Continue, the plan-limit fallback and the guard each ask for the right company\'s key', () => {
  assert.equal(canContinue({picked: 'gemini', keys: {ANTHROPIC_API_KEY: true}}), false);
  assert.equal(canContinue({picked: 'gemini', keys: {GEMINI_API_KEY: true}}), true);
  assert.equal(canContinue({picked: 'openrouter', keyTyped: true}), true);
  assert.equal(showFallback('antigravity', {OPENAI_API_KEY: true}), false);
  assert.equal(showFallback('antigravity', {GEMINI_API_KEY: true}), true);
  assert.equal(aiProblem('openrouter', {ownSecrets: {ANTHROPIC_API_KEY: true}}).reason, 'the OpenRouter API key is missing');
  assert.equal(aiProblem('antigravity', {}, false, true).reason, "Antigravity isn't installed on this computer");
  const needs = alwaysOnNeeds({secrets: {NOTION_TOKEN: true}, ownSecrets: {ANTHROPIC_API_KEY: true}}, {name: 'GEMINI_API_KEY', provider: 'Gemini', cli: 'Antigravity'});
  assert.equal(needs[0].title, 'Add a Gemini API key');
  assert.match(needs[0].why, /cannot use Antigravity/);
});

test('a reached limit names the company that stopped, from the engines\' own words, never Anthropic\'s pages', () => {
  const head = (line, billing = '') => aiLimitHead({ok: false, kind: 'search', billing, log: [line]});
  assert.match(head(gemini.LIMIT_TEXT).summary, /Gemini API key has no credit left/);
  assert.equal(new URL(head(gemini.LIMIT_TEXT).fix.url).host, 'aistudio.google.com');
  assert.match(head(openrouter.LIMIT_TEXT).summary, /OpenRouter account or key has no credit left/);
  assert.equal(new URL(head(openrouter.LIMIT_TEXT).fix.url).host, 'openrouter.ai');
  assert.match(head(antigravity.LIMIT_TEXT, 'Google AI plan').summary, /Google AI plan.s Antigravity limit/);
});

test('the Model menu: Claude per step first, then every model, the one in use marked; a model that gets PDFs as pictures says so', () => {
  const picks = [], list = [{id: 'a/one', name: 'One', files: true}, {id: 'b/two', name: 'Two', files: false}];
  const shown = modelRows(list, 'b/two', model => picks.push(model?.id || ''));
  assert.deepEqual(shown.map(row => [row.label, row.current]), [['Claude (best one for each step)', false], ['One', false], ['Two', true]]);
  assert.equal(shown[2].detail, 'Gets PDFs as pictures and text');
  assert.equal(shown[1].detail, 'a/one');
  shown[0].run(); shown[1].run();
  assert.deepEqual(picks, ['', 'a/one']);
  assert.equal(modelRows(list, '', () => {})[0].current, true);
  assert.deepEqual(FAMILY_CARDS.openrouter, ['openrouter']);
});

// A new person has Built-in AI selected: its own button moves on, and "Skip for now" answered "No AI is chosen" (owner, 31 Dec 2026).
test('the setup\'s AI step offers Skip only once another company\'s card is open', async t => {
  shared.state = {settings: {}, secrets: {}, ownSecrets: {}};
  const box = document.createElement('div');
  body.append(box);
  t.after(() => box.remove());
  const chooser = mountEngine(box, {context: 'wizard'});
  await settle();
  assert.equal(chooser.picked(), 'free');
  assert.equal(showSkip(chooser.picked()), false);
  for (const family of FAMILIES) {
    card(box, `family-${family}`).click();
    await settle();
    assert.equal(showSkip(chooser.picked()), true, family);
    card(box, 'free').click();
    await settle();
    assert.equal(showSkip(chooser.picked()), false, `${family}, then back to Built-in AI`);
  }
});
