// The setup and settings IPC (moved out of main.js, 8 Oct 2026): connecting Notion (the sign-in and its gate), saving settings, the contact details and
// secrets, the AI engine (Claude Code or a key), Free AI, choosing and changing the CV. main.js passes in the services they share.
// Guards: the notion-oauth, settings, claude-code and cv tests in desktop/test.
import {t} from '../i18n/native.js';
import {setupText} from '../i18n/setup-notices.js';
import {displayText} from '../i18n/display-values.js';
import * as aiFree from './ai-free.js';
import * as hosted from './hosted-search.js';
import * as claudeCode from './claude-code.js';
import * as atUpload from './cv-import-at-upload.js';
import * as cvChange from './cv-change.js';
import * as cvlib from './cv.js';
import * as returning from './notion-returning.js';
import * as notionOAuth from './notion-oauth.js';   // Notion-only: connecting Notion (sign in with Notion), the person's own choice
import {forWindow} from './site-accounts.js';
import fs from 'node:fs';
import path from 'node:path';
import {cleanSecret} from './secrets.js';
import {checkAnthropicKey} from './ai/anthropic-api.js';
import {keyWorked} from './ai/refusals.js';
import {registerPlanHandlers} from './plan-handlers.js';
import {checkOpenAiKey} from './ai/openai-api.js';
import {checkGeminiKey} from './ai/gemini-api.js';
import {checkOpenRouterKey} from './ai/openrouter-api.js';
import {registerModelHandlers} from './openrouter-model-handlers.js';
import '../i18n/ai-engines.js';
import {t as words} from '../i18n/index.js';
import {ENGINE, isKeyEngine, isPlanEngine} from '../renderer/ai-engines.js';
const keyNameOf = engine => ENGINE[engine]?.key || '';   // the secret an API key AI reads ('' for a plan's program)
import {trackFlow} from './flow-health.js';
import {connectRead} from './connect-tries.js';
import {log as appLog} from './log.js';
import {registerNoticeHistory} from './notice-handlers.js';   // the bell's list
import {registerNotifyHandlers} from './notify-handlers.js';   // Settings → Notifications
import {CV_FILES} from '../renderer/cv-files.js';
import {officeAddon} from './office-addon.js';   // LibreOffice for a Word CV, downloaded on use
import {registerOfficeHandlers} from './office-handlers.js';
import {backgroundBrowserAddon} from './background-browser-download.js';
import {fillingHidden} from './lifecycle.js';
import {registerBackgroundBrowserHandlers} from './background-browser-handlers.js';   // Jobadabra's browser, downloaded on use
import {heldFormsFor} from './held-form-wiring.js';
import {handoffOver, readHandoff, registerLiveViewHandlers, requiredLeft} from './live-view-handlers.js';
import {openCdpSession} from './cdp-session.js';
import {extensionToken} from './server-env.js';
import {wireOwnBrowser} from './own-browser-wiring.js';
import {beingSent} from '../renderer/session-state.js';
import {setSend} from './send-step.js';
import {createLiveWindow, sweepOldWindows} from './live-window.js';
import * as formReview from './review.js';
import {createReviewAnswers, formStands} from './review-answers.js';
import {registerFormFile} from './form-file-handlers.js';
import {registerCodeStep} from './code-step-handlers.js';   // the code a site e-mails after Send
import {handBack, goOnHeld} from './held-answer.js';
import {createAfterEdit} from './named-refusal.js';
import {keptFormsFor} from './kept-forms.js';
import {fileLeftOf} from './kept-forms-keeper.js';
import * as terminals from './terminals.js';
import {backgroundApplyFor} from './background-apply-controller.js';
import {isDocx, setDocxCv} from './cv-docx.js';
import {keepPrevious} from './ai-needed.js';
import {openOrThrow} from './open-outside.js';
import {createPagePress} from './page-press.js';
export {aiNeed, planTrouble} from './ai-needed.js';   // main.js hands aiNeed to Apply and planTrouble to state() (one import line there: main.js is at its size limit)

// Stop on one session: its own mark (a visible session) and, for a hidden-browser job, the hand-over to the person at once, before its next fill report can clear the mark (review of [ap] 6/7).
const stopSession = async (storage, id) => {
  const marked = terminals.noteStopped(id);
  const handed = await backgroundApplyFor(storage).stopOne(id).catch(error => { appLog('apply', 'stop of one background application failed', {session: id, error: error.message}); return null; });
  return marked || !!handed;
};
export function registerSetupHandlers(ctx) {
  const {DEMO, connectNotion, dialog, handleImportant, ipcMain, needsNotion, shell, storage, syncCv, trackSetup, getWindow, setNotionFrom, keepLook, renderDocx, toWindow} = ctx;
  registerNotifyHandlers({ipcMain, storage, DEMO, log: appLog});
  registerNoticeHistory({ipcMain, storage, toWindow});
  const office = officeAddon(storage, {toWindow, toast: body => toWindow('toast', body)});
  registerOfficeHandlers({ipcMain, addon: office, DEMO});
  const browser = backgroundBrowserAddon(storage, {toWindow, toast: body => toWindow('toast', body)});
  if (!DEMO) for (const part of [office, browser]) part.resume();   // a download that a quit cut off starts again; the window says so when it opens
  registerBackgroundBrowserHandlers({ipcMain, addon: browser, dir: storage.path('background-browser-runtime'), busy: () => terminals.list().some(fillingHidden), DEMO, demoStep: () => storage.settings().demoBrowser || 'ready'});
  const heldPage = id => backgroundApplyFor(storage).page(id);
  // A199: a refused form the person completes on its page goes on by itself to Ready, for their own Send.
  const parts = () => backgroundApplyFor(storage).heldParts;
  const completed = createAfterEdit({item: id => terminals.record(id), left: id => requiredLeft(heldPage, id), goOn: row => goOnHeld(row, parts()), back: row => handBack(row, parts()), log: appLog});
  const keepEdit = id => { completed(id); return backgroundApplyFor(storage).keepEdit(id); }, savedAt = id => keptFormsFor(storage).savedAt(id);
  const keepFile = (id, slot, file) => {
    const {files} = keptFormsFor(storage), row = terminals.record(id);
    files.add(id, row?.url, slot, file);
    if (row?.background) { row.background.fileLeft = fileLeftOf(files.left(id)); terminals.report(id, {event: 'note', message: ''}); }   // the row stops asking for the file at once
  };
  sweepOldWindows(storage);
  let liveViews = null;   // the live view's handlers: a closing window gives its stream up through them
  // 3/4: a job held at a robot check moves to the app's own browser when its preview is asked for (own-browser-wiring.js); every other page is the hidden Chrome's.
  const own = wireOwnBrowser({folder: storage.path('page-browsers'), record: id => terminals.record(id), controller: () => backgroundApplyFor(storage), readHidden: address => readHandoff(address), handoffOf: handoffOver,
    port: Number(process.env.JOBADABRA_PORT || 47111), token: () => extensionToken(storage), log: appLog, report: id => terminals.report(id, {event: 'note', message: ''}), packaged: !!ctx.app?.isPackaged});
  liveViews = registerLiveViewHandlers({served: tell => heldFormsFor(storage, {tell, log: (what, data) => appLog('apply', what, data)}), DEMO, storage, ipcMain, toWindow, dialog, getWindow, log: appLog, page: own.page(heldPage), openCdp: own.openCdp(openCdpSession),   // a hidden-browser session's held tab, or its own-browser copy (3/4)
    // submitControl with `press`: the person's Send, held as a press (store.personPress).
    submitControl: (id, press) => backgroundApplyFor(storage).submitControl(id, press), onPagePress: createPagePress({item: id => terminals.record(id), background: () => backgroundApplyFor(storage), log: appLog}), stop: id => stopSession(storage, id),
    onPerson: (id, acted) => { parts()?.browser().checkTried(id, acted).catch(() => appLog('apply', 'check: the person could not be said to the page', {session: id})); },
    keepEdit, savedAt, liveWindow: ctx.BrowserWindow ? createLiveWindow({BrowserWindow: ctx.BrowserWindow, here: ctx.here, hidden: ctx.HIDDEN, getMain: getWindow, background: ctx.windowBackground, onClosed: (session, owner) => { liveViews?.retireOwnedBy(session, owner); toWindow('liveWindow', {session, open: false}); }}) : null,
    review: createReviewAnswers({page: heldPage, kept: id => keptFormsFor(storage).keptAnswers(id), savedAt, keepEdit, keepFile, handBack: id => handBack(terminals.record(id), backgroundApplyFor(storage).heldParts), log: appLog, ready: id => terminals.record(id)?.background?.state === 'ready_for_review', stands: id => formStands(terminals.record(id)?.background)}),
    keepFile, formDone: id => formReview.allStates().some(state => state.id === id && state.ready === true), filling: id => fillingHidden(terminals.record(id) || {}), beingSent: id => beingSent(terminals.record(id)), sendStep: (id, send) => { setSend(id, send); terminals.report(id, {event: 'note', message: ''}); }});
  registerFormFile({DEMO, ipcMain, storage, shell, item: id => terminals.record(id), log: appLog});
  registerCodeStep({DEMO, ipcMain, terminals, page: heldPage, control: id => backgroundApplyFor(storage).sentWith(id), log: appLog});
  handleImportant('notionConnect', 'Connecting Notion', async (_, pasted) => {   // about Notion
    const cleaned = cleanSecret(pasted), {value: token, error} = cleaned;
    if (error) return {ok: false, error: displayText(cleaned, error)};
    return trackFlow('notion', 'token', async attempt => {
      attempt.step('connect');
      const result = await connectNotion(token);
      if (result.ok) void returning.rememberPage({storage, token, ids: result.ids});   // a name is a help: the connect never waits for it
      return result;
    }, connectRead);
  });
  // "Connect with Notion": Notion's consent page in the browser, then the same connect as above.
  handleImportant('notionOAuth', 'Connecting Notion', async (_, options = {}) => {   // about Notion
    setNotionFrom(typeof options?.from === 'string' ? options.from.slice(0, 40) : 'unknown');  // for the log: wizard, gate:<reason>, settings
    // The reason code for the tally and the Report button, from the sign-in's own canonical words; the answer itself stays as it was.
    let why = '';
    return trackFlow('notion', 'oauth', async attempt => {
      attempt.step('connect');
      const signedIn = await notionOAuth.connect(url => openOrThrow(shell, url));
      if (!signedIn.ok) {
        why = signedIn.stale ? 'stale-answer' : signedIn.error === 'Cancelled.' ? 'cancelled' : /could not be opened/.test(signedIn.error) ? 'browser' : /didn't answer/.test(signedIn.error) ? 'timeout' : '';
        return {...signedIn, error: displayText(signedIn, signedIn.error), ...(why === 'cancelled' && {cancelled: true})};
      }
      getWindow()?.show();
      getWindow()?.focus();
      const choice = `${signedIn.workspace_id}:${notionOAuth.templateRoot(signedIn) ? 'template' : 'pages'}`;
      const not = await returning.refusal({storage, token: signedIn.access_token, choice});
      if (not) { why = 'not_their_page'; return {ok: false, error: not}; }
      const result = await connectNotion(signedIn.access_token, {templateRoot: notionOAuth.templateRoot(signedIn)});
      if (result.ok) void returning.rememberPage({storage, token: signedIn.access_token, ids: result.ids});
      return {...result, workspace: signedIn.workspace_name};
    }, answer => connectRead(why ? {...answer, code: why} : answer));
  });
  ipcMain.handle('notionOAuthCancel', () => notionOAuth.cancel());
  ipcMain.handle('saveSettings', (_, patch) => {
    const before = storage.settings();
    const saved = storage.saveSettings(patch);
    trackSetup(patch, before);
    if (!DEMO && patch?.schedule && 'search' in patch.schedule) hosted.pushSchedule(storage).then(done => { if (done.ok && !done.skipped) toWindow('hostedArrived', {added: 0}); }).catch(() => {});   // Always on's card then shows the new next search. Why (ap 2/6, 11 Nov 2026): How often reaches the cloud schedule; a failed push is retried at the next start (hoursHeld says what the site took)
    return forWindow(saved);   // the same shape as the window's state: the account switch must not flip to ON for an unset (assist) setting
  });
  ipcMain.handle('saveSecret', (_, name, pasted) => {
    const cleaned = cleanSecret(pasted), {value, error} = cleaned;
    if (error) throw new Error(displayText(cleaned, error));
    const own = name === 'ANTHROPIC_API_KEY' && !aiFree.isFreeKey(value);
    if (own) aiFree.keepToken(storage);   // Free's token is kept, so switching back is instant (owner, 8 Dec 2026)
    storage.setSecret(name, value);
    if (own) { storage.setSecret(aiFree.OWN_KEY, ''); aiFree.stop(storage); }  // own key (checked first by the window): leave Free AI
    if (keyNameOf(storage.settings().aiPaused?.engine) === name) storage.saveSettings({aiPaused: null});   // a new key for the paused AI: its next start asks it at once (lib/ai-paused.js)
    return storage.secretsPresent();
  });
  // The AI engine (Settings → Connections → AI, the wizard's AI step; lib/claude-code.js): the user's own choice.
  const keyOf = engine => (engine === 'api' ? aiFree.ownKey(storage) : storage.secret(ENGINE[engine].key));   // the person's own key, never Free's token
  const noticed = engine => (isPlanEngine(engine) ? {[ENGINE[engine].notice]: true} : {});   // its card's words were shown
  // Why (17 Dec 2026, coordinator 27): a person who fixed the AI (credit added, signed in) is never held out for the stop's hour: saving the AI in Settings,
  // the same one or another, or a new key for it, clears the kept stop, and the next start asks the AI once (lib/ai-paused.js).
  const unpaused = {aiPaused: null};
  ipcMain.handle('aiRetry', () => { storage.saveSettings(unpaused); appLog('ai', 'Try again: the kept AI stop is forgotten', {decidedBy: 'the person: Try again'}); return true; });   // the AI question's Try again (preload.cjs)
  ipcMain.handle('setAiEngine', (_, choice, options = {}) => {
    if (!claudeCode.ENGINES.includes(choice)) throw new Error(`Unknown AI engine: ${choice}`);
    // An API key AI is never saved without its key (owner, 11 Dec 2026: "It should be not possible to save the AI settings, without AI key being set"): the key is saved first.
    if (!options.free && isKeyEngine(choice) && !keyOf(choice)) throw new Error(setupText('keyMissing'));
    // Free is stored as 'api': choosing the API key leaves it (#1017), but the Free card's own save must not. Why (owner, 2 Dec 2026): an install
    // that had Claude or OpenAI picked pressed Free, startFreeAi turned it on, and this save turned it off again at once.
    // Why (owner, 8 Dec 2026): leaving Free keeps its token (lib/ai-free.js leave), so the card's Undo is instant. A key-less API key save is refused above (owner, 11 Dec 2026).
    keepPrevious(storage, choice === 'api' && options.free ? 'free' : choice);   // the AI to offer going back to when this one cannot run (lib/ai-needed.js)
    if (choice === 'api' && !options.free) aiFree.leave(storage);
    appLog('ai', 'AI saved', {to: options.free ? 'built-in' : choice, decidedBy: 'the person: Save'});
    storage.saveSettings({aiEngine: choice, ...noticed(choice), ...unpaused,
      ...('fallback' in options ? {aiFallback: !!options.fallback} : {})});
    return forWindow(storage.settings());
  });
  // Undo and "Switch back to <previous>" (Settings → Connections → AI, owner 8 Dec 2026): back to an AI that worked. Free reuses its kept token (no website call); an API key
  // is tested with one call first, a refusal says why and nothing changes. Nothing left behind is deleted (Free's token, the own key). -> {ok, settings?, error?}
  ipcMain.handle('useAiEngine', async (_, choice) => {
    if (choice === 'free') {
      keepPrevious(storage, 'free');
      const result = await aiFree.start(storage);
      appLog('ai', 'Built-in AI asked for', {ok: result.ok, decidedBy: 'the person: Use'});
      if (result.ok) storage.saveSettings(unpaused);   // a switch to the Built-in AI ends the other AI's stop
      return result.ok ? {ok: true, settings: forWindow(storage.settings())} : {...result, error: displayText(result, result.error)};
    }
    if (!claudeCode.ENGINES.includes(choice)) throw new Error(`Unknown AI engine: ${choice}`);
    if (isKeyEngine(choice)) {
      const key = keyOf(choice);
      if (!key) return {ok: false, error: setupText('keyMissing')};
      const tested = await TEST[choice](key);
      if (!tested.ok) return tested;
    }
    keepPrevious(storage, choice);
    if (choice === 'api') aiFree.leave(storage);
    storage.saveSettings({aiEngine: choice, ...noticed(choice), ...unpaused});
    appLog('ai', 'AI switched', {to: choice, decidedBy: 'the person: Use'});
    return {ok: true, settings: forWindow(storage.settings())};
  });
  // The status, Verify, file picker, install page and support details of Claude Code and Codex: lib/plan-handlers.js (the readiness states).
  registerPlanHandlers({ipcMain, storage, dialog, getWindow, shell, clipboard: ctx.clipboard, track: ctx.track, DEMO, appVersion: ctx.app?.getVersion?.() || '', ...(ctx.plan || {})});
  // One free test call per key: is it valid? -> {ok, error?} in the person's words.
  const keyCode = error => (error.status === 401 ? 'refused' : error.status ? 'failed' : 'unreachable');
  // A key typed by the person is one attempt; a refused key is theirs to correct, not a failure of the app. The code goes to the report only: the window's answer stays {ok, error?}.
  const trackKey = (route, test, key) => {
    let code = '';
    return trackFlow('ai', route, attempt => { attempt.step('verify'); return test(key, error => { code = keyCode(error); }); }, done => ({ok: done.ok, code, handoff: code === 'refused'}));
  };
  const testWith = (check, refused) => async (key, failed = () => {}) => {
    try { await check(key); return {ok: true}; } catch (error) { failed(error); return {ok: false, error: error.status === 401 ? refused() : error.message}; }
  };
  const testAnthropic = async (key, failed = () => {}) => {
    try {
      // Why (29 Oct 2026, run 40836904987; #2427 exposed it; names renamed 1 Nov 2026): backbone setup checks use a dummy key, never Anthropic; outside e2e the real validator is unchanged.
      const testKey = process.env.JOBADABRA_E2E && storage.settings().anthropicKeyTest;
      if (testKey === 'reject') throw Object.assign(new Error('Invalid test key'), {status: 401});
      if (testKey !== 'accept') {
        await checkAnthropicKey(key); // free call: is the key valid?
        keyWorked('api', key);   // a key the provider just took is not "refused" any more (lib/ai-key-health.js)
      }
      return {ok: true};
    } catch (error) {
      failed(error);
      return {ok: false, error: error.status === 401 ? setupText('anthropicRejected') : error.message};
    }
  };
  const TEST = {api: testAnthropic, openai: testWith(checkOpenAiKey, () => setupText('openaiRejected')), gemini: testWith(checkGeminiKey, () => words('aiEngines.geminiRejected')),
    openrouter: testWith(checkOpenRouterKey, () => words('aiEngines.openrouterRejected'))};
  const checkPasted = (engine, route) => async (_, pasted) => {
    const cleaned = cleanSecret(pasted), {value: key, error} = cleaned;
    return error ? {ok: false, error: displayText(cleaned, error)} : trackKey(route, TEST[engine], key);
  };
  ipcMain.handle('checkOpenAI', checkPasted('openai', 'openai-key'));
  ipcMain.handle('checkGemini', checkPasted('gemini', 'gemini-key'));
  ipcMain.handle('checkOpenRouter', checkPasted('openrouter', 'openrouter-key'));
  registerModelHandlers({ipcMain, storage, view: forWindow, failed: () => words('aiEngines.modelsFailed')});
  ipcMain.handle('setAiFallback', (_, on) => { storage.saveSettings({aiFallback: !!on}); return forWindow(storage.settings()); });
  ipcMain.handle('dismissEngineOffer', () => { storage.saveSettings({aiEngineOffered: true}); return forWindow(storage.settings()); });
  // Free AI for everyone (lib/ai-free.js).
  ipcMain.handle('startFreeAi', async () => {
    keepPrevious(storage, 'free');
    const result = await trackFlow('ai', 'built-in', attempt => { attempt.step('verify'); return aiFree.start(storage); }, done => ({ok: done.ok, code: 'free-failed'}));
    appLog('ai', 'Built-in AI asked for', {ok: result.ok, decidedBy: 'the person: the Built-in AI card, the setup or the AI question'});
    if (result.ok) storage.saveSettings(unpaused);   // a switch to the Built-in AI ends the other AI's stop (owner's live test, 17 Dec 2026: the bar stayed)
    return result.ok ? result : {...result, error: displayText(result, result.error)};
  });
  ipcMain.handle('checkAnthropic', checkPasted('api', 'anthropic-key'));
  ipcMain.handle('chooseCv', async () => {
    const picked = await dialog.showOpenDialog(getWindow(), {title: t('native.chooseCv'), filters: [{name: t('native.cvFilter'), extensions: CV_FILES.extensions}], properties: ['openFile']});
    if (picked.canceled || !picked.filePaths[0]) return null;
    // The file is set at once; the CV is read into cv.json in the background (lib/cv-import-at-upload.js), once per file.
    // A Word CV is kept as cv.docx and drawn to cv.pdf first, LibreOffice fetched on first use (lib/cv-docx.js).
    const file = picked.filePaths[0], word = isDocx(file);
    // One attempt per picked file. The window gets its answer when the file is set; the attempt ends when it has been read (set.done).
    const {name} = await new Promise((resolve, reject) => {
      trackFlow('cv', word ? 'docx' : 'pdf', async attempt => {
        if (word) attempt.step('convert');
        const setCv = (from, as) => { attempt.step('save'); return atUpload.setCv(storage, from, as,
          {client: claudeCode.client(storage), key: storage.secret('ANTHROPIC_API_KEY'), look: keepLook, toast: body => toWindow('toast', body)}); };
        const set = word ? await setDocxCv(storage, file, path.basename(file), {office, renderDocx, setCv}) : setCv(file, path.basename(file));
        attempt.step('read');
        resolve(set);
        return set.done;
      }).catch(reject);
    });
    syncCv();  // this version to the Profile in Notion too
    return name;
  });
  // After setup, a replaced CV: its effects (Strategy → "What changes with this CV"). See lib/cv-change.js.
  ipcMain.handle('cvChange', () => ({...(storage.settings().cvChange || {}), name: storage.settings().cvName,
    comparable: fs.existsSync(storage.path(cvChange.PREVIOUS)), base: !!cvlib.baseCv(storage)}));
  ipcMain.handle('cvReview', async () => {
    const gate = needsNotion('profile');
    if (gate) return gate;
    try { return {ok: true, ...await cvChange.review(storage, storage.secret('ANTHROPIC_API_KEY'), {client: claudeCode.client(storage)})}; }
    catch (error) { return {ok: false, error: error.message}; }
  });
  handleImportant('cvApply', 'Saving your CV and strategy', async (_, accepted) => {
    const gate = needsNotion('profile');
    if (gate) return gate;
    try { return {ok: true, ...await cvChange.apply(storage, accepted)}; } catch (error) { return {ok: false, error: error.message}; }
  });
  ipcMain.handle('cvChangeDone', () => { storage.saveSettings({cvChange: null}); return true; });
}
