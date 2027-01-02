// The hosted Always on IPC (private spec jobadabra-lab:docs/specs/2026-10-16-hosted-always-on.md §4): turn it on or off, read its state, download my data, push the profile again after a change.
// main.js passes in the services they share. Guard: test/unit/main/hosted-search.test.js and test/guards/rules/ipc.test.js.
import {dropStoppedMove} from './drop-stopped-move.js';
import {keptThere, refuseDelete} from './kept-there.js';
import {log as appLog} from './log.js';
import {displayText} from '../i18n/display-values.js';
import {PAUSE_AFTER_DAYS} from '../shared/app-core/always-on.js';
import * as hosted from './hosted-search.js';
import * as hostedGmail from './hosted-gmail.js';
import {registerAccountDevices} from './account-devices-handlers.js';
import {registerMoveData} from './move-data-handlers.js';
import {read as readKeychain} from './keychain.js';
import {execFileSync} from 'node:child_process';
import * as pipeline from './pipeline.js';
import {emailOf} from './notify-channel.js';
import {consented} from './email-consent.js';
import {turnOnShared} from './hosted-email.js';
import * as mail from './mail-choices.js';
import * as phoneTelegram from './phone-telegram.js';
import {MOMENTS, createMoments} from './always-on-moments.js';
import {onSearchDone} from './search-report.js';
import {isTwin} from './twin.js';
import {cloudAutoOf} from './cloud-auto.js';
import {cloudRunsOf} from './cloud-runs.js';
import {eraseKeepingResults} from './cloud-runs-wire.js';
import * as consent from './cloud-consent-site.js';
import * as storeConsent from './store-consent.js';
import {cloudYes} from './cloud-consent.js';
import {sending} from './quit-always-on.js';
import {finishDeleteWith, movedUnseen, notDeletedThere, removedThere, seen, settled} from './account-move.js';
import {heldThere} from './restore.js';
import {registerRestoreHandlers} from './restore-handlers.js';

// The demo shows Settings → "On our servers" only while the server store is switched on for this run.
const demoHeld = () => (storeConsent.storeOn() ? {at: '2026-12-28T10:00:00Z', owed: false} : null);

const ASK_AGAIN_MS = 60_000, ANSWER_MS = 4000;
/**
 * Registers the hosted Always on IPC. Takes main's shared services (`powerMonitor` only for the wake check of the dialog moments); returns nothing. At start it notes a missed check and
 * starts the inbox pull; a handler that fails answers {ok: false, error}. Data: settings.hostedSearch and the site's /api/hosted routes (lib/hosted-search.js).
 */
export function registerHostedHandlers({DEMO, dialog, forgetPhones = async () => {}, phones, getWindow, ipcMain, powerMonitor, storage, toWindow, storeRun}) {
  const engine = (args, env) => pipeline.run(storage, args, undefined, env);
  // The dialog moments (lib/always-on-moments.js): noted when the app starts and when the Mac wakes, before the catch-up search (30 s / 60 s later) makes the missed time look fine.
  const moments = createMoments(storage, {available: () => !hosted.state(storage).ask && (hosted.canRun(storage) || hosted.canGetKey(storage)), busy: () => !!pipeline.running() || pipeline.queued().length > 0});
  if (!DEMO && !isTwin()) {   // a twin runs no schedule (lib/twin.js), so its due time is always in the past
    moments.note();
    powerMonitor?.on('resume', () => { moments.note(); finishOff(); if (moments.next()) toWindow('hostedMoment'); });
    onSearchDone(info => { moments.searched(info); if (moments.next()?.moment === 'first') toWindow('hostedMoment', info.trigger === 'first'); });
  }
  const elsewhere = async () => { await hosted.settleAccount(storage, {}, {atOnce: true}); return movedUnseen(storage); };   // the press was for the account it left (lib/account-move.js)
  const erased = async work => {
    if (await elsewhere()) return {ok: false, stored: true};   // before anything else asks the site
    await hosted.pullInbox(storage, engine).catch(() => {}); const done = await eraseKeepingResults(storage, cloudRunsOf(storage), work); if ((done.ok && !done.kept?.includes('alwaysOn')) || done.partly) await phoneTelegram.turnOff(storage).catch(() => {}); return done; };   // what our servers found is fetched first, and what they sent is collected before and after their copies go
  const everything = async work => { const refused = await dropStoppedMove(storage) || refuseDelete(storage); if (refused) return refused; const done = await erased(work); storeConsent.erasedHere(storage, done); return done; };   // the account's copy goes with it
  // Why (2 Jan 2027): what ran before the stop is read back first: once this computer counts as off, nothing asks for the cloud's outcomes.
  const collect = async () => { await cloudAutoOf(storage)?.takeBack(); await cloudRunsOf(storage)?.back({all: true}); };
  const stop = async () => { refuseDelete(storage);   // a delete owed from before the move must never run
    if (await elsewhere()) return {ok: false, stored: true}; const done = await hosted.stopRuns(storage, {collect}); if (done.ok) await phoneTelegram.turnOff(storage).catch(() => {}); return done; };
  // A Turn off our site has not confirmed (lib/hosted-search.js stopRuns) is asked again at the start and on waking.
  const finishOff = () => { if (!DEMO && hosted.state(storage).offOwed && keptThere(storage)) stop().catch(() => {}); };
  // A "Delete server data" our site has not finished yet, asked again at the start, with how long ago it was asked: what was chosen since stays (lib/hosted-search.js erase). Turning Always on on waits for it,
  // or a delete on its way would take what was just sent.
  let finishing = null;
  const finishDelete = () => {
    if (DEMO || finishing || !hosted.state(storage).deleteOwed) return;
    finishing = everything(async () => (hosted.state(storage).deleteOwed ? hosted.deleteData(storage, {again: true}) : {ok: true, nothing: true})).catch(() => {}).finally(() => { finishing = null; });
  };
  // Before a code moves this computer to another account (lib/email-join.js): one on its way is waited for, and only what is still owed is asked again.
  if (!DEMO) finishDeleteWith(async () => { await finishing; return hosted.state(storage).deleteOwed ? everything(() => hosted.deleteData(storage, {again: true})) : {ok: true}; });
  // What the start does for Always on, once it is known whether it is on.
  const begin = () => {
    finishDelete();
    finishOff();
    if (!DEMO && hosted.state(storage).on && !hosted.state(storage).deleteOwed) { hosted.pushConfig(storage).catch(() => {}); hosted.pushSchedule(storage).then(done => { if (done.ok && !done.skipped) toWindow('hostedArrived', {added: 0}); }).catch(() => {}); }   // the profile, search settings and How-often hours as they are now (they may have changed since)
  };
  // An import brought this number back: our site is asked first, every minute until it answers (lib/hosted-search.js askAfterImport). -> whether it is known.
  let asking = null;
  const known = () => {
    if (DEMO || !hosted.state(storage).ask) return Promise.resolve(true);
    asking ||= hosted.askAfterImport(storage).catch(() => false).then(done => { if (done) { begin(); toWindow('hostedArrived', {added: 0}); } return done; }).finally(() => { asking = null; });
    return asking;
  };
  const lookAgain = async () => { if (!await known()) setTimeout(lookAgain, ASK_AGAIN_MS).unref?.(); };
  const demoFirst = DEMO && process.env.JOBADABRA_DEMO_MOMENT === 'first';   // a picture and the window test of the question after the first search
  let demoShown = false;
  ipcMain.handle('hostedMoment', async () => (DEMO ? (demoFirst && !demoShown ? {moment: 'first', latest: true} : null) : moments.next()));
  ipcMain.handle('hostedMomentShown', async (_, name) => { if (DEMO) demoShown = true; else if (MOMENTS.includes(name)) moments.shown(name); return {ok: true}; });
  ipcMain.handle('hostedState', async () => {
    if (!await Promise.race([known(), new Promise(done => setTimeout(() => done(false), ANSWER_MS).unref?.())])) return {...hosted.state(storage), unsure: true, available: false, open: true, schedule: null};
    if (!DEMO) { await hosted.settleAccount(storage).catch(() => {}); seen(storage); }   // before the card is drawn: which account is this (lib/account-move.js)
    const [open, schedule, stillHeld] = await Promise.all([DEMO ? true : hosted.isOpen(storage), !DEMO && hosted.state(storage).on ? hosted.schedule(storage) : null, !DEMO && hosted.stillHeld(storage)]);   // together: one slow answer does not wait for the other
    return {...hosted.state(storage), notDeletedThere: !DEMO && notDeletedThere(storage), removedThere: !DEMO && removedThere(storage), stillHeld, awayDays: PAUSE_AFTER_DAYS, canRun: !DEMO && hosted.canRun(storage), canGetKey: DEMO ? demoFirst : hosted.canGetKey(storage), shared: DEMO ? 'alex@example.com' : consented(storage) ? emailOf(storage) : '', available: !DEMO, open, schedule};
  });
  // Picking "On our servers" with no key here: the free key, then whether our servers take a schedule (the site can only say so to an install with a key).
  ipcMain.handle('hostedKey', async () => {
    if (DEMO) return {ok: true, open: true};
    const got = await hosted.ensureKey(storage);
    return got.ok ? {ok: true, open: await hosted.isOpen(storage)} : {...got, error: displayText(got, got.error)};
  });
  ipcMain.handle('hostedOn', async (_, given) => {
    if (DEMO) return {ok: true};
    await finishing;
    // The question about the data comes first (lib/cloud-consent-site.js): the window asks and calls again with the version the person agreed to.
    const key = await hosted.ensureKey(storage), {version: asks, copy} = key.ok ? await consent.askFirst(storage) : {version: 0, copy: false};
    // Another computer of this person has Always on: turning it on here would write over that copy, so the window asks first ("Restore it, or replace it?").
    const held = given?.replace !== true && await heldThere(storage);
    if (held) return {ok: false, stored: true, restore: held === 'restore'};
    if (held === null) return {ok: false, error: displayText({}, hosted.NO_ANSWER)};   // not known whether a copy would be written over: nothing is sent
    if (asks && given?.agreed !== asks) return {ok: false, needsConsent: asks, copy};
    const was = mail.modeOf(storage);
    if (given?.replace) settled(storage);   // "Replace it": the person knows that a copy is there
    sending(storage);
    const done = await turnOnShared(storage, given || {});   // the Notifications address (#1711); one typed in the setup step becomes it
    if (done.ok && asks) { const kept = await consent.answer(storage, true, {copy: copy && given.agreedCopy === true}); if (!kept.ok) appLog('cloud', 'the yes was not kept: asked again at the next start', {status: kept.status || 0}); }
    if (done.ok && was !== 'always') mail.alwaysOnTurnedOn(storage).catch(() => {});   // every mail switch turns on (lib/mail-choices.js); never holds the setup up
    if (done.ok) hostedGmail.sync(storage, gmailDeps).catch(error => appLog('hosted', 'Gmail not handed over yet', {error: error.message}));   // Why (2 Jan 2027): after Turn off took it back, it waited up to an hour
    if (done.ok) hosted.pullInbox(storage, engine).then(pulled => { if (pulled.added) toWindow('hostedArrived', pulled); }).catch(() => {});
    return done.error ? {...done, error: displayText(done, done.error)} : done;
  });
  // Always on is on already: {open, agreed, answered} for the one question at start and for Settings; with an answer ('yes' | 'yes-copy' (the words also said the 7 more days) | 'no', or 'copy-yes' | 'copy-no' to that question alone) it is kept.
  ipcMain.handle('cloudConsent', async (_, said) => {
    // JOBADABRA_DEMO_CLOUD, demo only: '1' a picture of the open state, before the cloud is open anywhere; 'ask' open and never asked, for the window test of the question at start; anything else is closed
    if (DEMO) return {ok: true, open: ['1', 'ask'].includes(process.env.JOBADABRA_DEMO_CLOUD), agreed: cloudYes(storage), answered: process.env.JOBADABRA_DEMO_CLOUD !== 'ask'};
    if (!said) return {ok: true, ...await consent.consentState(storage)};
    const done = said.startsWith('copy-') ? await consent.answerCopy(storage, said === 'copy-yes') : said.startsWith('yes') ? await consent.answer(storage, true, {copy: said === 'yes-copy'}) : await erased(() => consent.answer(storage, false));
    return done.error ? {...done, error: displayText(done, done.error)} : {ok: true, unchecked: done.unchecked || 0};
  });
  registerRestoreHandlers({DEMO, engine, ipcMain, storage, toWindow});
  // The yes to the account's copy on our servers (lib/store-consent.js): off until the server store ships; the demo has none.
  ipcMain.handle('storeConsentOpen', async () => !DEMO && storeConsent.open(storage));
  ipcMain.handle('storeConsentGive', async () => {
    const done = DEMO ? {ok: false} : await storeConsent.give(storage);
    if (done.ok) storeRun?.run();   // the first upload starts at once; the window does not wait for it
    return done;
  });
  ipcMain.handle('storeConsentHeld', async () => (DEMO ? demoHeld() : storeConsent.held(storage)));
  ipcMain.handle('serverDataKept', () => keptThere(storage));
  ipcMain.handle('storeConsentWithdraw', async () => { if (DEMO) return {ok: true}; await dropStoppedMove(storage); return storeConsent.withdraw(storage); });   // counts here at once even when the half move cannot be dropped yet: then it stays owed
  // A computer that only learns of the move from our site's refusal turns the runs off instead.
  const off = async () => { const done = await everything(() => hosted.turnOff(storage)); return done.moved ? stop() : done; };
  ipcMain.handle('hostedOff', async () => (DEMO ? {ok: true} : keptThere(storage) ? stop() : off()));
  ipcMain.handle('hostedDelete', async () => { if (DEMO) return {ok: true}; const refused = await dropStoppedMove(storage) || refuseDelete(storage); if (refused) return refused; if (await elsewhere()) return {ok: false, stored: true}; await forgetPhones().catch(() => {}); return everything(() => hosted.deleteData(storage)); });   // the phones' copy too: ended here at once, asked again at our site until it answers   // at any time, also while off (owner, 27 Oct 2026)
  ipcMain.handle('hostedPush', async () => (DEMO || !hosted.state(storage).on ? {ok: true} : hosted.pushConfig(storage)));
  // The Test row on our servers' card (renderer/pages/always-on-test.js): one real run, then its steps. The demo ticks through the same steps without touching the site.
  ipcMain.handle('hostedTestStart', async () => (DEMO ? {ok: true, run: 'demo', since: Date.now()} : hosted.testStart(storage).then(done => ({...done, since: Date.now()}))));
  ipcMain.handle('hostedTestRead', async (_, runId = '', since = 0) => {
    if (!DEMO) return hosted.testRead(storage, runId).catch(error => ({found: false, verdict: 'running', steps: [], url: '', error: error.message}));
    const ticks = Math.floor((Date.now() - since) / 1500);   // five steps, one every 1.5 s, then the first search runs on its own and ends 20 s later
    const titles = ['Always on is on for you', 'Your profile is held on our servers', 'Our server started and read it', 'The AI answers', 'A test e-mail was sent to you'];
    const steps = titles.map((title, index) => ({id: String(index), title, line: '', settings: index === 4, state: ticks > index + 1 ? 'ok' : ticks === index + 1 ? 'running' : 'waiting'}));
    return {found: true, verdict: steps.every(step => step.state === 'ok') ? 'passed' : 'running', steps, url: '', runId: 'demo', search: {state: ticks > 18 ? 'ok' : 'running', found: 3, note: ''}};
  });
  ipcMain.handle('hostedExport', async () => {
    if (DEMO) return {ok: true};
    const win = getWindow();
    const {canceled, filePath} = await dialog.showSaveDialog(win && !win.isDestroyed() ? win : undefined, {defaultPath: 'jobadabra-hosted-data.json', filters: [{name: 'JSON', extensions: ['json']}]});
    return canceled || !filePath ? {ok: false, cancelled: true} : hosted.exportTo(storage, filePath);
  });
  if (DEMO || !hosted.state(storage).ask) begin(); else void lookAgain();
  if (!DEMO) hosted.keepFresh(storage, engine, pulled => toWindow('hostedArrived', pulled));
  registerAccountDevices({DEMO, dialog, getWindow, ipcMain, storage});
  registerMoveData({DEMO, ipcMain, storage, toWindow, phones});
  // Gmail on Always on (lib/hosted-gmail.js): the switch, then the sealed connection and the cloud's decisions on the inbox's rhythm. A twin reads none of the owner's items (lib/keychain.js).
  const gmailDeps = {readItem: service => readKeychain(service, {exec: execFileSync}) || '', runEngine: engine};
  ipcMain.handle('alwaysOnGmailState', () => ({on: DEMO ? true : hostedGmail.isOn(storage)}));
  ipcMain.handle('alwaysOnGmailSet', async (_, on) => {
    if (DEMO) return {on: !!on};
    const now = hostedGmail.setOn(storage, on === true);
    await hostedGmail.sync(storage, gmailDeps).catch(error => appLog('hosted', 'Gmail switch not sent to our servers', {error: error.message}));   // off: removed there at once
    return now;
  });
  if (!DEMO && !isTwin()) hostedGmail.keepFresh(storage, gmailDeps);
}
