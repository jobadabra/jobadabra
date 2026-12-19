// The one path of a Settings save: it runs the save, says "Saved" in one short pop-up, or "Not saved" with the reason, and puts the control back when it was refused.
// Why (13 Dec 2026, owner): "Can we use toast notifications … whenever I do save some settings in settings" · "I don't like this in-line messages.. Use toast notifications instead". Most switches saved without a word, and a refused
// one stayed on screen as if it were saved. startup.js hands its toast in (bindSettingToast): the pages that import this are imported by it. Guard: test/unit/renderer/setting-save.test.js.
import '../i18n/screens-pages.js';
import '../i18n/screens-helpers.js';
import {t} from '../i18n/index.js';
import {plainError} from './run-warnings.js';

const SAVED_MS = 3000;
let toastMessage = () => null, last = null, closing = 0;
/** Takes startup.js toastMessage, once at start. */
export const bindSettingToast = toast => { toastMessage = toast; };

/** "Saved" for 3 s, replacing the one before. `body`: what is saved now, when the control does not show it; `target`: where a click leads (targets.js). */
export function settingSaved({title = t('pagesCommon.saved'), body = '', target = null} = {}) {
  last?.remove();
  const shown = last = toastMessage({title, body, target, tone: 'good'});
  clearTimeout(closing);
  closing = setTimeout(() => shown?.remove(), SAVED_MS);
}

/** "Not saved" with the reason (a sentence of ours, or an exception's text without the bridge's prefix; never empty). `action` {label, run}: the next step, run by a click on the pop-up. */
export function settingRefused(reason, {title = t('pagesCommon.notSaved'), target = null, action = null} = {}) {
  last?.remove();
  last = null;
  const words = plainError(String(reason || '').replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, ''));
  toastMessage({title, body: words || t('helperFlow.mailNotSaved'), action, target, tone: 'warn'});
}

/** How a change behind its own button went (Remove, Disconnect, Turn off), from the bridge's answer: `done`, a sentence that stays the pop-up's usual time ('' = "Saved") with `body` under it, or why it did not work. */
export function settingDone(result, {done = '', body = '', target = null} = {}) {
  if (!result?.ok) settingRefused(result?.error, {title: t('pagesCommon.didNotWork'), target});
  else if (done) toastMessage({title: done, body, target, tone: 'good'});
  else settingSaved({target});
}

/** How a mail we were asked to send again went: "Sent again" with where to look, or "Not sent" with the reason. */
export function settingMailed(sent, {look = '', target = null} = {}) {
  if (sent?.ok) toastMessage({title: t('pagesFocusReports.resent'), body: look, target, tone: 'good'});
  else toastMessage({title: t('pagesFocusReports.notSent'), body: plainError(sent?.error || t('pagesCommon.minute')), target, tone: 'warn'});
}

/** Runs `write` (a bridge call) and says how it ended. `back`: puts the control back after a refusal. -> its answer, or null when it was refused ({ok: false, error}) or threw. */
export async function saveSetting(write, {body = '', target = null, back = () => {}} = {}) {
  const result = await Promise.resolve().then(write).catch(error => ({ok: false, error: error.message}));
  if (result?.ok === false) { back(); settingRefused(result.error, {target}); return null; }
  settingSaved({body, target});
  return result ?? {};
}

/** Saves checkbox changes in order. A final refusal restores the last saved value, and `done(answer)` refreshes related controls after the writes settle. */
export function bindSwitch(box, write, {target = null, done = () => {}} = {}) {
  let queue = Promise.resolve(), pending = 0, saved, lastAnswer;
  box.addEventListener('change', async () => {
    const on = box.checked;
    if (pending === 0) saved = !on;   // the first change starts from the value the switch was showing
    pending++;
    queue = queue.then(async () => {
      const result = await saveSetting(() => write(on), {target, back: () => { if (pending === 1) box.checked = saved; }});
      if (result) { saved = on; lastAnswer = result; }
      if (--pending) return null;
      const settled = lastAnswer;
      lastAnswer = null;
      return settled;
    });
    const answer = await queue;
    if (answer) done(answer);
  });
}
