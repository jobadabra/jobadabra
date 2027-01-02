// Connecting Notion from anywhere in the window (Notion later: the app only tries until it is connected): the dialog with the
// advantages, the locked pages, and the listener for any action that answers {needsNotion, reason} (see preload.cjs).
import '../../i18n/screens-pages.js';
import '../../i18n/notion-choice.js';
import {t} from '../../i18n/index.js';
import {$, message, show} from './core.js';
import {el, notionBenefits, notionGate} from '../components.js';
import {GATE_FOOTNOTE, GATE_TITLE, LOCKED_VIEWS, WHY_CHOICES} from '../notion-benefits.js';
import {closeOnProgress, connectMode, GO_LABEL, ignoreGateEvent, moveAfterConnect, notionChoice} from '../notion-connect-rules.js';
import {MOVE_WORDS, movedText} from '../store-move-text.js';
import {shared} from './shared.js';
import {signInWait} from '../sign-in-wait.js';
import {NO_PLACE} from '../targets.js';
import {reportStep} from './connect-report.js';

export const notionConnected = () => !!shared.state?.notion?.NOTION_PROFILE_PAGE_ID;
// The data has a home (Notion connected, or kept on this Mac: lib/store), so tracking works; false only while trying.
export const tracking = () => notionConnected() || shared.state?.store?.tracking === true;
// A page behind the Notion gate (LOCKED_VIEWS) while not tracking: its loader reads nothing, so a background caller (a finished check,
// a saved answer) never opens the connect prompt uninvited (#410). Guard: test/guards/data/notion-gate-window.test.js.
// One rule for the gate: not tracking, except Reports → Run history (4 Dec 2026), which holds every run, never behind Notion (Actions had no gate).
// name: a view; -> whether its gate holds now (the Reports tab is the one asked for last, shared.reportsTab, set before the gate is asked).
export const gateHolds = name => !tracking() && !(name === 'reports' && shared.reportsTab === 'runs');
/** name: a view; -> true while it is in LOCKED_VIEWS and its gate holds (gateHolds): its loader then reads nothing. */
export const gatedOut = name => !!LOCKED_VIEWS[name] && gateHolds(name);
export const reasonText = reason => {
  const words = shared.state?.notionReasons?.[reason];
  return words ? t('pagesDynamicProfileReady.m279', {"words": words}) : '';
};


let current = null;  // the open prompt: {reason, where, from, then, sent, notNow, why, connecting, mode, moving}
let underwaySince = 0;  // news of a connect this prompt did not start (Settings, a token): see notion-connect-rules.js
function finish() {
  if (!current || current.sent) return;
  current.sent = true;
}

function progressLine({found, total, building, waitingPage, template, moving}) {
  if (moving) return t('pagesExtraLabels.movingStrategy');
  if (building) return t('pagesAuditSecond.a137');
  if (waitingPage) return t('pagesAuditPunct.a42');
  return template ? t('pagesDynamicProfileReady.m280', {"found": found, "total": total})
    : t('pagesDynamicProfileReady.m281', {"found": found, "total": total});
}

// What to press on Notion's own page, said before it opens (rules notionChoice). Their page's name when the app kept it.
function choiceWords(mode) {
  const settings = shared.state?.settings || {};
  const choice = notionChoice({mode, pageId: settings.notionIds?.NOTION_PROFILE_PAGE_ID, imported: !!settings.importedNotion});
  if (!choice) return '';
  if (choice === 'template') return t('notionChoice.template');
  const kept = settings.notionPage || {}, name = kept.page === settings.notionIds.NOTION_PROFILE_PAGE_ID ? kept.name : '';
  return t('notionChoice.pages', {page: name ? t('notionChoice.named', {name}) : t('notionChoice.unnamed')});
}

// The prompt's words for its mode (rules connectMode): "Connect and move" with the move said up front, "Move to Notion" when connected already.
function setMode(box) {
  // Connected is read from the store's own answer: state.notion holds Notion's pages only while Notion holds the data (main.js state).
  box.mode = connectMode({store: shared.state?.store, connected: !!shared.state?.store?.notionConnected || notionConnected()});
  box.sent = box.mode === 'move';   // a move-only prompt is no connect to report
  const why = shared.state?.notionReasons?.[box.reason];
  const words = box.mode !== 'move' ? reasonText(box.reason) : why && box.reason !== 'move' ? t('pagesShortReady.m245', {"why": why}) : '';
  $('notion-connect-title').textContent = box.mode === 'move' ? t('pagesStrategy.moveNotion') : GATE_TITLE;   // about Notion
  $('notion-connect-reason').textContent = words;
  show($('notion-connect-reason'), !!words);
  show($('notion-connect-move'), box.mode !== 'connect');
  show($('notion-connect-benefits'), box.mode !== 'move');
  show($('notion-connect-note'), box.mode !== 'move');   // the sign-in footnote: no sign-in when Notion is connected already
  $('notion-connect-go').textContent = GO_LABEL[box.mode];
  const choice = choiceWords(box.mode), note = $('notion-connect-choose');
  note.querySelector('strong').textContent = t('notionChoice.title');
  note.querySelector('p').textContent = choice;
  show(note, !!choice);
}

// reason: a key of lib/notion-gate.js REASONS, or 'none' (Settings). where: dialog | settings.
// then(result): runs after a successful connect, and after the move it announced (the action the user asked for, or a redraw).
// With the data on this Mac the prompt is "Connect and move", or "Move to Notion" when Notion is connected already (rules connectMode).
export function openNotionConnect({reason = 'none', where = 'dialog', from = 'dialog', then = null} = {}) {
  const dialog = $('notion-connect-dialog');
  current = {reason, where, from, then, sent: false, notNow: false, why: null};
  setMode(current);
  // The mode follows where the data is now: the state read at start may be older (a token pasted, a move finished elsewhere).
  const box = current;
  window.pilot.state().then(state => { shared.state = state; if (current === box && !box.connecting && !box.moving) setMode(box); }).catch(() => {});
  show($('notion-connect-why'), false);
  $('notion-connect-later').textContent = t('pagesCommon.notNow');
  $('notion-connect-go').disabled = false;
  message('notion-connect-message', '');
  show($('notion-connect-token'), false);
  show($('notion-connect-import'), !!shared.state?.settings?.importedNotion);   // after an import (main.js importedNotion): the moment a new workspace would be made
  if (!dialog.open) dialog.showModal();
}

// The move the prompt announced (lib/store-move.js through preload's moveToNotion): progress in the prompt, then box.then(result).
async function move(box) {
  box.moving = true;
  $('notion-connect-go').disabled = true;
  message('notion-connect-message', t('pagesStrategy.movingNotion'), 'waiting');
  const result = await window.pilot.moveToNotion().catch(error => ({ok: false, error: error.message}));
  box.moving = false;
  $('notion-connect-go').disabled = false;
  shared.state = await window.pilot.state();
  if (!result?.ok) {
    // Stopped: nothing changed, the data is still on this Mac; the prompt stays open with "Move to Notion" to try again.
    box.mode = 'move';
    show($('notion-connect-choose'), false);   // retrying only moves: Notion's page is not opened again
    $('notion-connect-go').textContent = GO_LABEL.move;
    message('notion-connect-message', result?.text || result?.error || t('pagesStrategy.notMoved'), 'error');
    box.then?.(result);
    return;
  }
  message('notion-connect-message', movedText(result), 'ok');
  setTimeout(() => { $('notion-connect-dialog').close(); box.then?.(result); }, 2500);
}

// Why (owner, 28 Dec 2026: "The error, we can show as toast notification instead"): Cancel sign-in is the person's own press, so it is no error and says nothing; a real failure is a pop-up with Report.
let toastMessage = () => {};   // handed in by init(): startup.js imports the pages that import this one
async function sayNotConnected(result) {
  message('notion-connect-message', '');
  show($('notion-connect-token'));
  if (result.cancelled) return;
  toastMessage({title: t('pagesSetup.notConnected', {service: 'Notion'}), body: result.error || '', action: await reportStep('notion'), target: NO_PLACE.itself, tone: 'bad'});
}

let waitSignIn = fn => fn();   // set by init(): the Go button as Cancel sign-in while Notion's wait runs
async function connect() {
  if (!current) return;
  const box = current;
  // A press before the fresh state arrived: decide on the state now, so a connected Notion is never asked to sign in again.
  shared.state = await window.pilot.state().catch(() => shared.state);
  setMode(box);
  if (box.mode === 'move') { await move(box); return; }
  box.connecting = true;
  show($('notion-connect-token'), false);
  message('notion-connect-message', t('pagesConnections.waitingNotion'), 'waiting');
  const result = await waitSignIn(() => window.pilot.notionOAuth({from: box.from}).catch(error => ({ok: false, error: error.message})));
  if (!result.ok) {
    await sayNotConnected(result);
    return;
  }
  shared.state = await window.pilot.state();
  finish();
  if (box.mode === 'connect-move' && moveAfterConnect(result)) { await move(box); return; }
  // Where the data lives now (lib/store-handlers.js startOnNotionIfEmpty): nothing on this Mac yet → Notion from now on; data here → it stays
  // until "Move my data to Notion" (Settings → Data & backup).
  const where = result.startedOnNotion ? t('pagesAuditSecond.a138')
    : moveAfterConnect(result) ? t('pagesAuditSecond.a139') : '';
  message('notion-connect-message', result.kept
    ? t('pagesDynamicProfileReady.m282', {"kept": result.kept, "where": where})
    : t('pagesShortReady.m246', {"where": where}), 'ok');
  setTimeout(() => { $('notion-connect-dialog').close(); box.then?.(); }, result.kept || where ? 4000 : 900);
}

// Settings → Notion: the advantages and "Connect" until it is connected; "Reconnect" after.
export function showNotionPanel() {
  const on = notionConnected(), moved = shared.state?.settings?.store === 'server';   // moved to our servers: nothing asks for Notion again
  const list = $('set-notion-benefits');
  if (!list.children.length) list.replaceChildren(...notionBenefits().children);
  show(list, !on && !moved);
  $('set-notion-choose').textContent = on ? choiceWords('connect') : '';
  show($('set-notion-choose'), on && !moved);
  $('set-notion-oauth').textContent = on ? t('pagesStrategy.reconnectNotion') : t('pagesStrategy.connectNotion');
  show($('set-notion-oauth'), !moved);
}

// A page that needs Notion: until it is connected only the gate card shows. true = locked (don't load the page).
export function applyViewGate(name, {then = null} = {}) {
  const view = document.querySelector(`.view[data-view="${name}"], [data-settings-page="${name}"]`);   // a page, or a Settings section (Employers)
  const reason = LOCKED_VIEWS[name];
  if (!view || !reason) return false;
  const locked = gateHolds(name);   // Run history passes; the other Reports tabs keep the gate
  view.classList.toggle('notion-locked', locked);
  let host = view.querySelector(':scope > .notion-gate-host');
  if (!locked) { host?.remove(); return false; }
  if (!host) { host = el('div', 'notion-gate-host'); view.prepend(host); }
  host.replaceChildren(notionGate({reasonText: reasonText(reason),
    onConnect: () => openNotionConnect({reason, where: 'view', from: `gate:${reason}`, then})}));
  return true;
}

// Run at start-up (app.js calls each page's init). toast: pages/startup.js toastMessage; openToken: shows the token's own field in Settings.
export function init({toast, openToken}) {
  toastMessage = toast;
  const benefits = $('notion-connect-benefits');
  benefits.replaceChildren(...notionBenefits(undefined, {grid: true}).children);
  $('notion-connect-title').textContent = GATE_TITLE;
  $('notion-connect-note').textContent = GATE_FOOTNOTE;
  waitSignIn = signInWait($('notion-connect-go'), () => window.pilot.notionOAuthCancel());
  $('notion-connect-go').addEventListener('click', connect);
  $('notion-connect-token').addEventListener('click', () => { $('notion-connect-dialog').close(); openToken(); });
  $('notion-connect-later').addEventListener('click', () => {
    if (!current) return;
    if (current.notNow) { $('notion-connect-dialog').close(); return; }
    current.notNow = true;
    show($('notion-connect-why'));
    $('notion-connect-later').textContent = t('pagesCommon.close');
  });
  $('notion-connect-why').replaceChildren(el('span', 'muted small', t('pagesStrategy.whyNot')), ...WHY_CHOICES.map(([key, label]) => {
    const chip = el('button', 'ui-tag is-action', label);
    chip.type = 'button';
    chip.addEventListener('click', () => { if (current) current.why = key; $('notion-connect-dialog').close(); });
    return chip;
  }));
  // Closed by Esc, the backdrop, Close or a chip: Not now when it was asked, else just closed (a connect already reported itself).
  $('notion-connect-dialog').addEventListener('close', () => { finish(); });
  // Any action that needs Notion (preload.cjs): the prompt, then the same action again, then the Jobs list read afresh.
  window.addEventListener('pilot-needs-notion', () => {
    const need = window.pilot.takeNotionNeed();
    if (!need || $('notion-connect-dialog').open) return;
    if (ignoreGateEvent({since: underwaySince})) return;   // a connect is already running: asking again would stack a prompt on it
    openNotionConnect({reason: need.reason, where: 'dialog', from: `gate:${need.reason}`, then: async () => {
      await window.pilot.retryNotionNeed().catch(() => null);
      import('./jobs.js').then(jobs => jobs.loadJobs());
    }});
  });
  // A move this prompt runs: its progress here (data.js shows the same in Settings → Your data).
  window.pilot.onStoreMoveProgress(({entity, done, total} = {}) => {
    if (current?.moving && $('notion-connect-dialog').open) message('notion-connect-message', t('pagesShortReady.m251', {"value1": MOVE_WORDS[entity] || entity, "done": done, "total": total}), 'waiting');
  });
  // An action that runs off this Mac (Always on, Telegram buttons while it is off) while the data is here (preload.cjs): the move, then the action again.
  window.addEventListener('pilot-needs-move', () => {
    const need = window.pilot.takeNotionNeed();
    if (!need || $('notion-connect-dialog').open) return;
    openNotionConnect({reason: need.reason, where: 'dialog', from: `gate:${need.reason}`, then: async result => {
      if (result?.ok) await window.pilot.retryNotionNeed().catch(() => null);
    }});
  });
  window.pilot.onNotionProgress(progress => {
    const dialog = $('notion-connect-dialog'), own = !!current?.connecting;
    if (!own) underwaySince = Date.now();
    if (closeOnProgress({dialogOpen: dialog.open, ownConnect: own})) { dialog.close(); return; }
    if (dialog.open && current) message('notion-connect-message', progressLine(progress), 'waiting');
  });
}
