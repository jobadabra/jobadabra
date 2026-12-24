// Done and Dismiss pressed in the "Your focus" e-mail: the website keeps each press (jobadabra-web api/mail-press.js), because the data is on this computer or in the person's Notion and only the app
// can write it. Looks shortly after the start and every five minutes, writes each press as its Telegram button would be (app-core/src/index.js writeFocusPress), then tells the website, which forgets it.
// Guarded by test/unit/main/mail-presses.test.js.
import {BUTTONS, writeFocusPress} from '../shared/app-core/index.js';
import {FREE_BASE} from './ai-free.js';
import {siteHeaders} from './device-secret.js';
import {log as appLog} from './log.js';
import {emailOf, installKey} from './notify-channel.js';
import {telegramEnv} from './telegram.js';

const URL_OF = `${FREE_BASE.replace(/\/api\/ai$/, '')}/api/mail/presses`;   // GET /api/mail/presses, POST /api/mail/presses/applied
const SOON = 20_000, EVERY = 5 * 60_000;
// The answer can never be written any more: feedback asked for, received or skipped since the mail went (app-core/src/notion-events.js, src/feedback.py act), or the e-mail is gone (src/ai/not_a_job.py).
const NO_LONGER_FITS = /already requested or received|no longer in your list/i;

const written = storage => storage.settings().mailPressesWritten || [];

/**
 * Write the presses that wait at the website. Returns how many were written; offline, refused, or nothing to ask for: 0, and nothing throws.
 * A write that fails stays at the website for the next look. An id is kept in the settings from its write until the website has confirmed it, so a lost confirmation never writes a press twice.
 */
export async function applyPresses(storage, {fetcher = globalThis.fetch, write = press => writeFocusPress({...telegramEnv(storage, () => {}), PRESSED_IN: 'E-mail'}, press)} = {}) {
  const key = emailOf(storage) ? installKey(storage) : '';
  if (!key) return 0;
  let count = 0;
  try {
    const response = await fetcher(URL_OF, {headers: siteHeaders(storage, key)});
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !Array.isArray(body.presses)) return 0;
    const finished = [];
    for (const {id, what, page} of body.presses) {
      const valid = BUTTONS.includes(what) && /^[0-9a-f]{32}$/.test(page || '');
      if (valid && !written(storage).includes(id)) {
        try {
          await write({what, page});
          storage.saveSettings({mailPressesWritten: [...written(storage), id].slice(-100)});
          count++;
        } catch (error) {
          appLog('focus', 'press from an e-mail not written', {what, error: error.message});
          if (!NO_LONGER_FITS.test(error.message)) continue;
        }
      }
      finished.push(id);
    }
    if (!finished.length) return count;
    const told = await fetcher(`${URL_OF}/applied`, {method: 'POST', headers: {'Content-Type': 'application/json', ...siteHeaders(storage, key)}, body: JSON.stringify({ids: finished})});
    if (told.ok) storage.saveSettings({mailPressesWritten: written(storage).filter(id => !finished.includes(id))});
  } catch (error) { appLog('focus', 'presses from e-mails not read', {error: error.message}); }
  return count;
}

/** Start the looks. One at a time: two at once would read the same press and write it twice. Demo mode never asks. */
export function registerMailPresses({DEMO, storage, look = () => applyPresses(storage), after = (run, ms) => setTimeout(run, ms), every = (run, ms) => setInterval(run, ms)}) {
  if (DEMO) return;
  let going = null;
  const next = () => (going ||= Promise.resolve(look()).finally(() => { going = null; }));
  after(next, SOON);
  every(next, EVERY);
}
