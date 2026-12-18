// Settings → Apply (owner, 26 Oct 2026, hybrid fill step 2): how applying works (3 modes), where answers come from, Full automation's checks, and the
// Confirm bar the first-Apply dialog's "Adjust settings…" opens (pages/apply-choice.js). Each change saves at once into settings.apply
// (renderer/apply-settings-model.js); the consent and accounts cards moved here keep their own modules (consent-setting.js, assistant-mode.js).
// Guards: test/unit/renderer/apply-settings.test.js, test/guards/safety/apply-choice-gate.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {$} from './core.js';
import {choiceCards} from '../components.js';
import {ANSWERS_TEXT, MODES, applyOf, modeBuilt, needsBrowser} from '../apply-settings-model.js';
import {saveApply} from '../apply-save.js';
import {saveSetting, settingRefused} from '../setting-save.js';
import {offerOn} from '../tailor-offer.js';
import {shared} from './shared.js';
import {offerBrowser} from './browser-progress.js';
import {openSetting} from './settings.js';
import {prepareChannel} from './auto-confirm-channel.js';

let current = {};   // the saved settings, as the app last answered them
/** The saved apply settings (apply-settings-model.js applyOf), as the app last answered them: Ready to send reads its "Apply to jobs marked not eligible". */
export const savedApply = () => applyOf(current);
let ready = Promise.resolve();
export const settingsNow = () => current;

/**
 * The three modes as stacked choice cards, the same on every Apply surface (Settings → Apply, the first-Apply dialog, Jobs' Apply to jobs).
 * A mode not built yet is disabled with a "Coming soon" pill in place of its badge; busy: every card off (a save or a start in flight).
 */
export function modeCards(selected, onPick, {busy = false} = {}) {
  const modes = MODES.map(mode => ({...mode, disabled: busy || !modeBuilt(mode.id), badge: modeBuilt(mode.id) ? mode.badge : [t('pagesExtraCommon.comingSoon'), 'neutral']}));
  const group = choiceCards(modes, {selected, onPick, label: t('pagesActivityMore.howApplying')});
  group.classList.add('is-single');
  return group;
}

// The one Full automation setting: the optional wait before a submit (owner, 29 Oct 2026: remove all checks), a number as a short field.
export const CHECKS = [
  {key: 'waitMin', before: t('pagesExtraCommon.wait'), after: t('pagesAuditFirst.a31'), min: 0, max: 120},
];
const el = (tag, cls = '', text = '') => Object.assign(document.createElement(tag), cls ? {className: cls} : {}, text ? {textContent: text} : {});

function checkRow(check) {
  const row = el('label', 'inline-field');
  const box = Object.assign(el('input'), {type: 'number', min: check.min, max: check.max, step: 1});
  box.dataset.applyCheck = check.key;
  box.setAttribute('aria-label', `${check.before} … ${check.after}`.trim());
  box.addEventListener('change', () => save({auto: {[check.key]: box.value}}));
  row.append(check.before, box);
  if (check.after) row.append(check.after);
  return row;
}

export function draw(settings = current) {
  const apply = applyOf(settings);
  $('apply-modes')?.replaceChildren(modeCards(apply.mode, mode => save({mode})));
  document.querySelectorAll('[data-apply-answers]').forEach(button => button.classList.toggle('is-active', button.dataset.applyAnswers === apply.answers));
  if ($('apply-answers-text')) $('apply-answers-text').textContent = ANSWERS_TEXT[apply.answers];
  document.querySelectorAll('[data-apply-check]').forEach(box => {
    const value = apply.auto[box.dataset.applyCheck];
    box.value = String(value);
  });
  if ($('allow-ineligible')) $('allow-ineligible').checked = apply.allowIneligible;
}

// change: part of settings.apply; chosen: stamps the person's confirmation (the gate in lib/apply-choice-gate.js then lets every Apply through).
/** Saves a change of settings.apply and redraws; -> the saved settings, or null when the save failed (the last saved ones stay drawn). */
export async function save(change = {}, {chosen = false, said = !chosen} = {}) {
  await ready;
  // `said` false (the first-Apply dialog): the application starts, which says enough; a refusal is always said. "Not now" calls no write, so it says nothing.
  const write = patch => (said ? saveSetting(() => window.pilot.saveSettings(patch), {target: {card: 'apply-mode'}}) : window.pilot.saveSettings(patch).catch(error => { settingRefused(error.message, {target: {card: 'apply-mode'}}); return null; }));
  // Why (2026-10-29, owner: "go ahead" with the switch; Gitar on #2471; 7 Nov 2026, #3363; 13 Dec 2026: the write also says "Saved" or why not): every route that SAVES Full automation (Settings, the first-Apply choice) comes through saveApply, which asks the one confirmation and writes nothing on "Not now". The Jobs Apply dialog does not save: its pick is that batch's own mode and it asks the same confirmation again in that call (apply-dialog-model.js applyDialogPick, owner: "We don't want to change the settings from the Apply to jobs").
  const saved = await saveApply({change, chosen, current, confirm: askFullAutomation, write});
  if (saved) { current = saved; document.dispatchEvent(new CustomEvent('apply-saved', {detail: saved})); }   // an event, not an import of the Jobs page (a cycle): pages/jobs.js listens, so its rows say the saved mode
  draw();
  if (saved) offerBrowser($('ss-browser'), needsBrowser(saved));   // Why (2026-10-28, B follow-up 2): the offer was decided once at start-up, so choosing Background automation later showed none until a restart
  return saved ? current : null;
}

/**
 * The one confirmation for Full automation: the checks it will run under, one button to turn it on. Resolves true only on that button.
 * `linkedin`: the caller's easyApplyOn (renderer/apply-save.js, apply-dialog-model.js), which also decides the "LinkedIn may send" stamp, so the line shown is the yes stamped (plan 4b-1).
 */
export async function askFullAutomation({linkedin = false} = {}) {
  const dialog = $('auto-confirm-dialog');
  const channel = await prepareChannel();   // no way to be told yet: the same step asks for one (pages/auto-confirm-channel.js)
  const auto = applyOf(current).auto;
  $('auto-confirm-checks').replaceChildren(...[
    auto.waitMin ? t('pagesDynamicSetup.m66', {"waitMin": auto.waitMin}) : t('pagesFinalLabels.noWait'),
    t('pagesFinalLabels.writtenSent'),
    ...(linkedin ? [t('pagesFinalLabels.linkedinSends')] : []),
  ].map(text => Object.assign(document.createElement('li'), {textContent: text})));
  return new Promise(resolve => {
    const finish = yes => { dialog.close(); resolve(yes); };
    $('auto-confirm-go').onclick = async () => { if (await channel.save()) finish(true); };
    dialog.addEventListener('cancel', () => finish(false), {once: true});
    $('auto-confirm-cancel').onclick = () => finish(false);
    dialog.showModal();
  });
}

// "Adjust settings…" in the first-Apply dialog: Settings → Apply with a Confirm bar; answer(true) after Confirm, answer(false) after Not now.
let answerBar = null;
export function askConfirm(answer) {
  answerBar = answer;
  $('apply-confirm-bar').hidden = false;
  openSetting('apply-mode');
}
export const confirming = () => !!answerBar;
function closeBar(chosen) {
  const answer = answerBar;
  answerBar = null;
  $('apply-confirm-bar').hidden = true;
  answer?.(chosen);
}

export async function init() {
  if (!$('apply-modes')) return;
  // 'apply-settings-read': the saved settings have arrived, so a page that drew from the defaults (savedApply) draws again (ready-tab.js; review of #4925).
  ready = window.pilot.state().catch(() => null).then(state => { current = state?.settings || {}; document.dispatchEvent(new CustomEvent('apply-settings-read')); });
  await ready;
  const box = $('apply-auto-checks');
  box.replaceChildren(...CHECKS.map(checkRow));
  $('allow-ineligible')?.addEventListener('change', event => save({allowIneligible: event.currentTarget.checked}));
  // "Offer to tailor my CV before applying" (owner, 13 Dec 2026): its own setting, so nothing about how applying works changes with it.
  const offer = $('tailor-offer');
  if (offer) offer.checked = offerOn(current);
  document.addEventListener('tailor-offer', event => { if (offer) offer.checked = offerOn(event.detail); });   // "Apply as is" twice turned it off (pages/jobs-apply-row.js)
  offer?.addEventListener('change', async () => {
    const on = offer.checked, patch = {tailorOffer: {off: !on, asIs: 0}};
    const saved = await saveSetting(() => window.pilot.saveSettings(patch), {target: {card: 'apply-tailor'}, back: () => { offer.checked = !on; }});
    if (saved && shared.state) shared.state.settings = {...shared.state.settings, ...patch};
  });
  document.querySelectorAll('[data-apply-answers]').forEach(button => button.addEventListener('click', () => save({answers: button.dataset.applyAnswers})));
  $('apply-confirm-go').addEventListener('click', async () => { await save({}, {chosen: true}); closeBar(true); });
  $('apply-confirm-cancel').addEventListener('click', () => closeBar(false));
  draw();
}
