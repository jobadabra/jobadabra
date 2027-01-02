// Focus → "Your data is back": what is left to reconnect after a backup was imported (lib/after-import.js). Pure; drawn by pages/after-import.js. Guard: test/unit/renderer/after-import.test.js.
// Why (owner, 30 Dec 2026, asking why Gmail and Notion were not connected after the import): sign-ins never travel in a backup, and the app only said so where each one was missing.
// Only what the person used is listed. After a restore from our servers (`servers`, lib/restore.js) nobody here knows that: the settings that said it were on the lost computer, so Gmail and Telegram are listed until
// they are connected or the list is hidden (1 Jan 2027: it named only the AI and the CV). Automatic applying is not: its words say that it was on. The Built-in AI is left out: its key comes back by itself (#5450).
import {ADOPT} from './adopt-switch.js';
import {autoConfirmed} from './apply-settings-model.js';

/**
 * -> the ids left, in the order they are needed: 'account' (the data is on our servers and this computer is not signed in, so nothing of it shows), 'ai', 'notion', 'cv', 'gmail', 'telegram', 'always' (Always on, which stays with the computer it ran for), 'mode' (Full automation), 'times' (Apply for me). [] without an import, or once all is done.
 * `gmail`: connected, true, false or null (not known yet: not listed). `aiWorks`: the chosen AI can run, the Built-in AI included. `notion`: true, false, or null when the data is not kept there.
 */
export function leftToReconnect({settings = {}, secrets = {}, hasCv = false, aiWorks = false, notion = null, gmail = null} = {}) {
  const list = settings.afterImport;
  if (!list) return [];
  return [
    ADOPT.on && settings.store === 'server' && !secrets.JOBADABRA_DEVICE_TOKEN && 'account',   // Why (2 Jan 2027): a backup of a moved account opened on another computer looked empty, with no word why
    !aiWorks && 'ai',
    notion === false && 'notion',
    !hasCv && notion !== false && 'cv',   // a CV kept in Notion comes back with it
    gmail === false && (!!settings.lastMailOkAt || !!list.servers) && 'gmail',
    (!!settings.telegramChatId || !!list.servers) && !secrets.TELEGRAM_BOT_TOKEN && 'telegram',
    !!list.always && !settings.hostedSearch?.on && 'always',
    !!list.mode && !autoConfirmed(settings) && 'mode',
    !!list.times && !(Number(settings.schedule?.apply) > 0) && 'times',
  ].filter(Boolean);
}

/** Whether to open the AI setting by itself: once, on a computer that has just taken the account's data (lib/adopt-moved.js sets `aiStep`) and has no working AI. */
export const opensAi = (settings, ids) => !!settings?.afterImport?.aiStep && ids.includes('ai');

/** The words under a row: after a sign-in (lib/adopt-moved.js) no backup was involved, so the CV line says where it is not. */
export const rowText = (id, settings) => (id === 'cv' && settings?.afterImport?.signedIn ? 'cvAccountText' : `${id}Text`);
