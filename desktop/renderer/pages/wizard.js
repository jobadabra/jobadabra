// Setup wizard: the first-run steps, sidebar-derived labels and saving each step's answers.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {shared} from './shared.js';
import {refreshCv} from './activity.js';
import {$, STEPS, message, show} from './core.js';
import {init as hostedInit} from './hosted.js';
import {loadJobs} from './jobs.js';
import {toDraft} from './strategy-review.js';
import {hideCards} from './setup-strategy.js';
import {showSetupLine} from './schedule-apply.js';
import {aiStepGuard, mountEngine} from './ai-engine.js';
import {canContinue, ownKeys, withOwnKey} from '../ai-engine-view.js';
import {ENGINE, isKeyEngine, isPlanEngine} from '../ai-engines.js';
import {initMagic, initWandBurst} from '../magic.js';

// The AI step's engine chooser (pages/ai-engine.js): mounted the first time the step opens. Nothing is pre-selected;
// Continue once the user picked one that can run (Claude Code verified, or an API key saved or typed).
let chooser = null;
// The setup's key steps (index.html): each API engine's part, input and message, and the start its keys have (a Gemini key's has changed before, so there the check decides).
const KEY_STEP = {api: {part: 'ai-key-part', input: 'anthropic-key', message: 'ai-message', starts: 'sk-ant-', shape: 'pagesSetup.anthropicKey'},
  openai: {part: 'ai-openai-key-part', input: 'openai-key', message: 'ai-openai-message', starts: 'sk-', shape: 'pagesSetup.openaiKey'},
  gemini: {part: 'ai-gemini-key-part', input: 'gemini-key', message: 'ai-gemini-message', starts: '', shape: 'aiEngines.geminiShape'},
  openrouter: {part: 'ai-openrouter-key-part', input: 'openrouter-key', message: 'ai-openrouter-message', starts: 'sk-or-', shape: 'aiEngines.openrouterShape'}};
const aiDone = () => { const {aiEngine} = shared.state.settings, {secrets} = shared.state; return !!secrets.ANTHROPIC_API_KEY || isPlanEngine(aiEngine) || !!secrets[ENGINE[aiEngine]?.key]; };
function aiStep() {
  const picked = chooser?.picked();
  for (const [id, step] of Object.entries(KEY_STEP)) show($(step.part), picked === id);
  show($('ai-free'), picked === 'free');   // the Free card's note
  const keyTyped = !!$(KEY_STEP[picked]?.input || 'anthropic-key').value.trim();
  $('ai-save').disabled = !canContinue({picked, keys: shared.state.secrets, keyTyped, status: chooser?.status()});
  $('ai-save').textContent = picked === 'free' ? t('pagesSetup.useFree') : isKeyEngine(picked) && keyTyped ? t('pagesSetup.checkSave') : t('pagesCommon.continue');
}

// The Free card (lib/ai-free.js): this install's own token, no key or account.
async function useFree() {
  $('ai-save').disabled = true;
  message('ai-free-message', t('pagesSetup.settingFree'));
  const result = await window.pilot.startFreeAi();
  $('ai-save').disabled = false;
  if (!result.ok) { message('ai-free-message', result.error, 'error'); return; }
  shared.state.secrets = {...shared.state.secrets, ANTHROPIC_API_KEY: true};
  shared.state.settings = {...shared.state.settings, aiFree: true, aiEngine: 'api'};
  message('ai-free-message', t('pagesSetup.freeOn'), 'ok');
  setTimeout(() => goStep('cv'), 900);
}

// An API key card other than Claude's (OpenAI, Gemini, OpenRouter): the key checked with a free call, saved, the engine set.
async function saveKeyOf(engine) {
  const step = KEY_STEP[engine], secret = ENGINE[engine].key, key = $(step.input).value.trim();
  if (!key && shared.state.secrets[secret]) { shared.state.settings = await window.pilot.setAiEngine(engine); goStep('cv'); return; }
  if (!key || !key.startsWith(step.starts)) { message(step.message, t(step.shape), 'error'); return; }
  $('ai-save').disabled = true;
  message(step.message, t('pagesSetup.checkingKey'));
  const result = await window.pilot[ENGINE[engine].check](key);
  $('ai-save').disabled = false;
  if (!result.ok) { message(step.message, result.error, 'error'); return; }
  shared.state = withOwnKey(shared.state, secret, await window.pilot.saveSecret(secret, key));
  shared.state.settings = await window.pilot.setAiEngine(engine);
  $(step.input).value = '';
  message(step.message, t('pagesCommon.saved'), 'ok');
  goStep('cv');
}

/** Derive every label from the visible sidebar order; no step owns a fixed number or total. */
export function setupStepLabels(steps) {
  return steps.map((key, index) => ({key, eyebrow: t('pagesShortSettings.m374', {"value1": index + 1, "length": steps.length}), reference: t('pagesShortSettings.m375', {"value1": index + 1})}));
}

// Why (30 Oct 2026, owner): labels must follow the visible sidebar as entries are added or hidden.
function refreshStepLabels() {
  const visible = [...document.querySelectorAll('#step-list li')].filter(item => {
    const style = getComputedStyle(item);
    return !item.hidden && style.display !== 'none' && style.visibility !== 'hidden';
  });
  for (const {key, eyebrow, reference} of setupStepLabels(visible.map(item => item.dataset.step))) {
    document.querySelectorAll(`.step[data-step="${key}"] [data-step-count]`).forEach(node => { node.textContent = eyebrow + (node.dataset.stepSuffix || ''); });
    document.querySelectorAll(`[data-step-reference="${key}"]`).forEach(node => { node.textContent = reference; });
  }
}

/** Reveal the one finish action after the strategy was saved; its existing handler owns setupDone and opening Jobs. */
export function showSetupFinish() {
  // Why (31 Oct 2026, owner): setup ends after strategy; optional services are configured in Settings.
  document.querySelector('.step[data-step="draft"]').append($('setup-finish'));
  show($('draft-actions'), false);
  showSetupLine();
  show($('setup-finish'));
  // Why (15 Dec 2026, owner: "we should have this setting in the wizard, being on/enabled by default"): Always on is the one service offered here, ON, with its yes at Finish.
  import('./wizard-always-on.js').then(page => page.buildRow()).catch(() => {});
}

// ---------- wizard ----------
export function goStep(name) {
  // Leaving the AI step (Skip, Back, the sidebar, Exit) while the AI in use cannot run asks first: "Stay and fix" / "Use Built-in AI" (owner, 8 + 11 Dec 2026; the chooser's guard, pages/ai-engine.js).
  const onAi = document.querySelector('.step[data-step="ai"]') && !document.querySelector('.step[data-step="ai"]').hidden;
  if (onAi && name !== 'ai' && !aiStepGuard(() => goStep(name))) return;
  refreshStepLabels();
  show($('setup-finish'), false);
  const index = STEPS.indexOf(name);
  window.pilot.saveSettings({wizardStep: name});  // reopening the app continues here
  if (name === 'ai' && ownKeys(shared.state).ANTHROPIC_API_KEY && !$('anthropic-key').value) {
    message('ai-message', t('pagesSetup.keySaved'), 'ok');
    // The saved key, masked (dots and its last 4 characters), as in Settings.
    window.pilot.secretHints().then(hints => {
      if (hints.ANTHROPIC_API_KEY) $('anthropic-key').placeholder = t('pagesDynamicStrategy.m429', {"ANTHROPIC_API_KEY": hints.ANTHROPIC_API_KEY});
    });
  }
  if (name === 'ai') {
    if (!chooser) chooser = mountEngine($('ai-engine'), {context: 'wizard', onChange: aiStep});
    aiStep();
  }
  if (name !== 'draft') hideCards();   // the Strategy page's cards go back home
  document.querySelectorAll('.step').forEach(step => show(step, step.dataset.step === name));
  document.querySelectorAll('#step-list li').forEach((li, i) => {
    li.classList.toggle('current', i === index);
    li.classList.toggle('done', i < index || !!shared.state.settings.setupDone);
    li.classList.toggle('jump', !!shared.state.settings.setupDone || i < index);
  });
  show($('wizard-exit'), !!shared.state.settings.setupDone);
  const done = !!shared.state.settings.setupDone;   // setup done before: this is a review, not a redo
  show($('review-mode'), done && name !== 'welcome');   // Welcome says it itself, in its own words
  document.querySelectorAll('.step[data-step="welcome"] [data-when]').forEach(node => show(node, node.dataset.when === (done ? 'done' : 'first')));
  $('draft-save').textContent = shared.state.settings.setupDone ? t('pagesSetup.replaceStrategy') : t('pagesSetup.saveStrategy');
  if (name === 'cv') refreshCv();
}

// The save window: a step is ● while it runs (with blocks written), ✓ when it's done; the bar sums them.
const SAVE_STEPS = {snapshot: 15, local: 5, profile: 35, answers: 20, search: 15, details: 10};   // details: Your details read from the CV (lib/details-at-setup.js)
export const saveState = {};   // step -> 0..1; "<step>:note": a finished step's result line (details: "5 filled from your CV, 2 to check in Your details"), counts only

// Run at start-up, in the order the window has always done it (app.js calls each page's init in turn).
export async function init() {
  initMagic();   // the Welcome card's wand glow and sparkles (magic.css)
  initWandBurst();   // sparks and a flash when any wand button is pressed (magic.js)
  hostedInit();   // Always on stays available as its Settings card (pages/hosted.js)
  refreshStepLabels();
  // Finished steps (or any step once setup was done before) can be opened from the sidebar.
  document.querySelectorAll('#step-list li').forEach(li => li.addEventListener('click', () => {
    if (!li.classList.contains('jump') || li.classList.contains('current')) return;
    if (li.dataset.step === 'draft') toDraft(); else goStep(li.dataset.step);
  }));
  // Setup was done before (Run setup again, Rebuild from CV): leave the wizard any time, nothing changes.
  const exit = () => { hideCards(); show($('wizard'), false); show($('app')); loadJobs(); };
  $('wizard-exit').addEventListener('click', () => { if (document.querySelector('.step[data-step="ai"]')?.hidden || aiStepGuard(exit)) exit(); });   // leaving from the AI step asks too
  // A key already there (e.g. Free AI already on): no AI step to do.
  document.querySelectorAll('[data-next]').forEach(b => b.addEventListener('click', () => goStep(aiDone() ? 'cv' : 'ai')));
  document.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', () => {
    const current = STEPS.find(step => !document.querySelector(`.step[data-step="${step}"]`).hidden);
    goStep(STEPS[Math.max(0, STEPS.indexOf(current) - 1)]);
  }));

  for (const {input} of Object.values(KEY_STEP)) $(input).addEventListener('input', aiStep);
  $('ai-save').addEventListener('click', async () => {
    if (chooser?.picked() === 'free') { await useFree(); return; }
    if (isPlanEngine(chooser?.picked())) {  // the user's own Claude Code, Codex or Antigravity, verified: no API key needed
      shared.state.settings = await window.pilot.setAiEngine(chooser.picked());
      message('ai-message', '', '');
      goStep('cv');
      return;
    }
    if (chooser?.picked() !== 'api' && isKeyEngine(chooser?.picked())) { await saveKeyOf(chooser.picked()); return; }
    const key = $('anthropic-key').value.trim();
    if (!key && ownKeys(shared.state).ANTHROPIC_API_KEY) {  // saved earlier (their own key, not Free AI's token): just continue
      shared.state.settings = await window.pilot.setAiEngine('api');
      goStep('cv');
      return;
    }
    if (!key.startsWith('sk-ant-')) { message('ai-message', t('pagesSetup.anthropicKey'), 'error'); return; }
    $('ai-save').disabled = true;
    message('ai-message', t('pagesSetup.checkingKey'));
    const result = await window.pilot.checkAnthropic(key);
    $('ai-save').disabled = false;
    if (!result.ok) { message('ai-message', result.error, 'error'); return; }
    shared.state = withOwnKey(shared.state, 'ANTHROPIC_API_KEY', await window.pilot.saveSecret('ANTHROPIC_API_KEY', key));   // their own key now: the AI step's guard reads ownSecrets
    shared.state.settings = await window.pilot.setAiEngine('api');
    $('anthropic-key').value = '';
    message('ai-message', t('pagesCommon.saved'), 'ok');
    goStep('cv');
  });
  $('ai-skip').addEventListener('click', () => goStep('cv'));
  // What's happening, line by line: finished pieces ✓, the one being written last.
  window.pilot.onDraftProgress(({part, percent, notes = []}) => {
    $('draft-feed').replaceChildren(...notes.slice(-9).map((note, i, shown) => Object.assign(document.createElement('li'),
      {className: i === shown.length - 1 ? 'now' : 'done', textContent: note})));
    $('draft-part').textContent = part;
    if (percent == null) return;
    $('draft-percent').textContent = percent ? `${percent}%` : '';
    $('draft-bar').style.width = `${Math.max(2, percent)}%`;
  });
  window.pilot.onSaveProgress(({step, done, total, finished, note}) => {
    saveState[step] = finished ? 1 : total ? done / total : saveState[step] || 0;
    if (note) saveState[`${step}:note`] = note;
    document.querySelectorAll('#save-steps li').forEach(li => {
      const name = li.dataset.saveStep, value = saveState[name];
      li.className = value === 1 ? 'done' : value !== undefined ? 'now' : '';
      const count = li.querySelector('.count');
      if (count) count.textContent = name === step && total && !finished ? t('pagesShortSettings.m380', {"done": done, "total": total}) : saveState[`${name}:note`] ? `· ${saveState[`${name}:note`]}` : '';
    });
    const percent = Object.entries(SAVE_STEPS).reduce((sum, [name, share]) => sum + share * (saveState[name] || 0), 0);
    $('save-bar').style.width = `${Math.max(3, Math.round(percent))}%`;
  });
}
