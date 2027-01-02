// The Always on and Telegram IPC (moved out of main.js, 8 Oct 2026): connecting and turning off Always on (the user's GitHub repo), the Telegram buttons
// in the cloud, and connecting or disconnecting the Telegram bot. main.js passes in the services they share. Guards: the github, telegram and
// cloud tests in desktop/test.
import {applyingNow} from './covered-upkeep.js';
import {connectRead} from './connect-tries.js';
import {trackFlow} from './flow-health.js';
import * as aiFree from './ai-free.js';
import * as github from './github.js';
import * as aonTest from './always-on-test.js';
import * as telegram from './telegram.js';
import * as telegramCloud from './telegram-cloud.js';
import {cleanSecret} from './secrets.js';
import {t} from '../i18n/native.js';
import {notificationLanguage} from './notification-language.js';
import {log as appLog} from './log.js';
import {registerHostedHandlers} from './hosted-handlers.js';
import * as mail from './mail-choices.js';
import * as phoneTelegram from './phone-telegram.js';
import {settle} from './quit-always-on.js';
import {createPhoneLink} from './phone-link.js';
import {phoneListsFrom} from './phone-lists-read.js';
import {pressesFor} from './phone-presses.js';
import {registerPhoneHandlers} from './phone-handlers.js';
import {openOutside} from './open-outside.js';
import {createStoreRun} from './store-run.js';
import * as storeAsk from './store-ask.js';
import {startPhoneApply} from './phone-apply-account.js';
import {onViewChange} from './view-cache.js';

export function registerCloudHandlers(ctx) {
  const {DEMO, cloud, dialog, handleImportant, ipcMain, needsNotion, powerMonitor, restartTelegram, shell, storage, toWindow, getWindow} = ctx;
  const phoneCopy = phoneListsFrom(storage), phones = createPhoneLink({storage, lists: phoneCopy.lists, act: pressesFor(storage), changed: () => toWindow('moved', ['phone'])});
  registerPhoneHandlers({DEMO, ipcMain, link: phones, applying: rows => { applyingNow(rows); phoneCopy.applying(rows); storeRun.changed('applying', rows); }});   // the person's iPhone (lib/phone-link.js)
  const storeRun = createStoreRun(storage, {demo: DEMO, lists: phoneCopy.forStore, moved: () => toWindow('storeCopied'), told: () => toWindow('storeCopied'), ended: () => { phones.sendWaiting().catch(() => {}); }});   // the account's copy on our servers (off; lib/store-run.js)
  storeRun.start({powerMonitor});
  onViewChange((name, result) => { if (name === 'jobs' || name === 'focus') storeRun.changed(name, result); });
  startPhoneApply(storage, {DEMO});   // an Apply pressed on the iPhone of a moved account (lib/phone-apply-account.js)
  ipcMain.handle('storeCopyState', () => storeRun.state());
  registerHostedHandlers({DEMO, dialog, forgetPhones: phones.forgetAll, phones, getWindow, ipcMain, powerMonitor, storage, toWindow, storeRun});   // hosted Always on: daily searches on our servers (lib/hosted-handlers.js)
  ipcMain.handle('storeAskDue', async () => (DEMO ? null : storeAsk.due(storage, phones.view().phones)));
  ipcMain.handle('storeAskShown', (_, question) => { if (!DEMO) storeAsk.shown(storage, question); });
  if (!DEMO) settle(storage).catch(error => appLog('cloud', `asking what our servers hold failed: ${error.message}`));   // a "Turn on" whose answer never came before a quit (lib/quit-always-on.js)
  // Always on: sign in to GitHub (code approved in the browser), then set up
  // the user's private repo. Also re-run after a key or setting changes ("Update").
  handleImportant('cloudConnect', 'Setting up Always on', async (_, chosen = '') => {
    if (DEMO) return {ok: true, repo: storage.settings().cloud?.repo || 'alexmorgan/jobadabra-personal-always-on', existing: null,
      secrets: ['ANTHROPIC_API_KEY', 'NOTION_TOKEN', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID'], variables: []};  // never the real GitHub
    return trackFlow('cloud', 'github', async attempt => {
    attempt.step('set-up');
    const gate = needsNotion('cloud');
    if (gate) return gate;
    try {
      let token = storage.secret('GITHUB_TOKEN');
      if (!token) {
        const start = await github.startSignIn();
        toWindow('cloudStep', {code: start.userCode, url: start.url});
        openOutside(shell, start.url);
        token = await github.finishSignIn(start);
        storage.setSecret('GITHUB_TOKEN', token);
      }
      await aiFree.ensureTrialKey(storage);   // the install's key for the free trial's status, sent with the secrets (src/trial.py)
      const was = mail.modeOf(storage);
      const result = await github.connect(storage, token, {repo: chosen, onStep: text => toWindow('cloudStep', {text})});
      if (was !== 'always') mail.alwaysOnTurnedOn(storage).catch(() => {});   // every mail switch turns on (lib/mail-choices.js); never holds the setup up
      return {ok: true, ...result};
    } catch (error) {
      if (error.status === 401) storage.setSecret('GITHUB_TOKEN', '');  // revoked: sign in again next time
      return {ok: false, error: error.message, ...(error.code === 'timeout' ? {code: 'timeout'} : {}), ...(error.needsRepo ? {needsRepo: true, createUrl: await github.createUrl(undefined, storage.secret('GITHUB_TOKEN')), installUrl: github.INSTALL_URL} : {}),
        ...(error.needsChoice ? {needsChoice: true, repos: error.repos} : {})};
    }
    }, connectRead);
  });
  // Always on's Test button on your own GitHub (renderer/pages/always-on-test.js): every link looked at from the app in about 5 s (lib/always-on-test.js); no run is started in the person's repository.
  // The demo answers with fixed steps and never reaches GitHub, Notion, an AI provider or a bot.
  ipcMain.handle('cloudTestCheck', async () => {
    if (DEMO) {
      await new Promise(done => setTimeout(done, 1500));
      return {ok: true, verdict: 'passed', steps: aonTest.STEPS.map(({id, title, settings}) => ({id, title, state: 'ok', line: '', ...(settings ? {settings: true} : {})}))};
    }
    return aonTest.checkAll(storage).catch(error => ({ok: false, error: error.message}));
  });
  const turnCloudOff = async () => {
    if (storage.settings().telegramCloud) await telegramCloud.turnOff(storage);  // its buttons start runs there
    const repo = storage.settings().cloud?.repo;
    const failed = await github.pauseWorkflows(storage).catch(error => [error.message]);  // before the repo is forgotten
    appLog('dispatch', 'always on off: schedules paused', {repo, failed: failed.length, ...(failed.length ? {why: failed.join('; ').slice(0, 200)} : {})});
    storage.saveSettings({cloud: null}); restartTelegram();
  };
  handleImportant('cloudOff', 'Turning off Always on', async () => { await turnCloudOff(); return true; });
  // Choosing "While app is open" in the run-mode control *is* turning Always on off, so say what changes first: the
  // schedule moves back to this Mac, and the GitHub repository stays where it is.
  handleImportant('cloudTurnOffConfirmed', 'Turning off Always on', async () => {
    const repo = storage.settings().cloud?.repo;
    if (!repo) return {ok: true, already: true};
    const {response} = await dialog.showMessageBox(getWindow() && !getWindow().isDestroyed() ? getWindow() : undefined,
      {popup: 'cloud-off', type: 'question', buttons: [t('native.cloudOffButton'), t('native.cancel')], defaultId: 1, cancelId: 1, message: t('native.cloudOffTitle'),
        detail: t('native.cloudOffDetail', {repo})});   // App-owned template only: the repository value is preserved.
    if (response !== 0) return {ok: false, cancelled: true};
    await turnCloudOff();
    return {ok: true};
  });
  // Telegram buttons, always on: the user's own Cloudflare Worker (lib/telegram-cloud.js).
  handleImportant('telegramCloudOn', 'Setting up the Telegram buttons', async (_, token) => trackFlow('tg-cloud', 'worker', async attempt => { attempt.step('set-up'); const gate = needsNotion('telegramCloud'); if (gate) return gate; const result = await telegramCloud.turnOn(storage, token); restartTelegram(); return result; }, connectRead));
  handleImportant('telegramCloudOff', 'Turning off the Telegram buttons', async () => { const result = await telegramCloud.turnOff(storage); restartTelegram(); return result; });
  // Settings → Connections → ⋯ → Disconnect Telegram (owner, 7 Oct 2026, after Gmail's): the bot token and chat are forgotten, the Telegram
  // buttons' Worker goes (it answers for this bot), the app stops listening, and with Always on the repo's two Telegram secrets go too.
  // The bot itself stays in Telegram (@BotFather → /deletebot removes it). Logged, never the token.
  handleImportant('telegramDisconnect', 'Disconnecting Telegram', async () => {
    if (DEMO) return {ok: false, error: 'Demo mode: Telegram is not changed.'};
    await phoneTelegram.turnOff(storage).catch(() => {});   // our server forgets the key first (lib/phone-telegram.js); not confirmed: asked again
    const bot = storage.settings().telegramBot || '', buttons = !!storage.settings().telegramCloud;
    if (buttons) await telegramCloud.turnOff(storage);
    storage.setSecret('TELEGRAM_BOT_TOKEN', '');
    storage.saveSettings({telegramChatId: null, telegramBot: null, telegramOffset: null});
    restartTelegram();
    let inRepo = false;
    if (cloud()) inRepo = await github.removeRepoSecrets(storage, ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID']).catch(error => { appLog('connections', 'Telegram secrets not removed from GitHub', {error: error.message}); return 'failed'; });
    appLog('connections', 'Telegram disconnected', {from: 'settings', buttonsOff: buttons, github: inRepo});
    return {ok: true, bot, github: inRepo};
  });
  // Telegram: check the bot token, wait for the user to press Start, then listen for taps and commands.
  handleImportant('telegramConnect', 'Connecting Telegram', async (_, pasted) => {
    const gate = needsNotion('telegram');
    if (gate) return gate;
    const {value: token, error} = cleanSecret(pasted);
    if (error) return {ok: false, error};
    return trackFlow('telegram', 'token', async attempt => {
    attempt.step('press-start');
    // A new bot: the old one's Worker goes (pairing needs getUpdates, which a webhook blocks); turn it on again after.
    if (storage.settings().telegramCloud) await telegramCloud.turnOff(storage);
    try {
      const bot = await telegram.api(token, 'getMe');
      toWindow('telegramWaiting', bot.username);
      const {chatId} = await telegram.pair(token, undefined, undefined, notificationLanguage(storage));
      await phoneTelegram.turnOff(storage).catch(() => {});   // another bot: the yes was for the one before
      storage.setSecret('TELEGRAM_BOT_TOKEN', token);
      storage.saveSettings({telegramChatId: chatId, telegramBot: bot.username, telegramOffset: null});
      restartTelegram();
      return {ok: true, username: bot.username};
    } catch (error) {
      return {ok: false, code: error.code === 401 ? 'refused' : error.code === 'timeout' ? 'timeout' : 'failed', error: error.code === 401 ? 'Telegram rejected this token. Copy it again from @BotFather.' : error.message};
    }
    }, connectRead);
  });
}
