// The person's last changes on a form our server holds open, saved at the site a moment after each: what "Continue" on the computer, and the 7 more days, bring back once the form is closed.
// Owner, 23 Dec 2026, the question about the 7 more days: "your answers, the form's address, and the site's cookies and what it saved in the browser, which bring the form back as it was".
// Why: the site had the page only as our fill left it (night.mjs sendHandoff, once), so whatever the person changed in the live view was lost with the server.
// Invariants: only while nothing was sent (`idle`): the page after a Send never takes the form's place, nor does one with no field (a page still loading); one save at a time, the newest page last;
//   a save never holds or fails a press; the log gets a status, never an answer or an address. Guard: desktop/test/unit/ready-fill/held-save.test.js; in a real browser desktop/integration/extension/held-form-press.test.mjs.
export const REST_MS = 4000;    // after the person's last touch
export const LONGEST_MS = 30000;   // someone who never pauses is saved this often all the same
export const TRIES = 3;

/** `save(read)` -> the site's HTTP status, 0 when the page or the site did not answer; `read(page)`: the page as it stands; `idle()`: nothing was sent. -> {touched(): the person changed something, end()}. */
export function createSaver({save, read, idle, log = () => {}, now = Date.now, restMs = REST_MS, longestMs = LONGEST_MS}) {
  let timer = null, since = 0, saving = false, again = false, tries = 0, over = false;
  const form = async page => {
    const got = await read(page);
    if (!got.snapshot?.fields?.length) throw new Error('no field on the page');
    if (!idle()) throw new Error('being sent');
    return got;
  };
  const wait = ms => { clearTimeout(timer); timer = setTimeout(run, ms); timer.unref?.(); };
  async function run() {
    if (saving) { again = true; return; }
    if (over || !idle()) return;   // a Send that was not accepted: the person's next change saves
    saving = true; since = 0;
    const status = await Promise.resolve().then(() => save(form)).catch(() => 0);
    saving = false;
    if (over) return;
    if ([401, 404].includes(status)) over = true;   // the form is closed or cancelled at the site
    else if (again) { again = false; tries = 0; wait(restMs); }
    else if (status >= 200 && status < 300) tries = 0;
    else if (idle() && ++tries < TRIES) wait(restMs);
    else if (idle()) { tries = 0; log('held form: the person\'s changes were not saved', {status}); }
  }
  return {
    touched() {
      if (over) return;
      since ||= now(); tries = 0;
      wait(Math.max(0, Math.min(restMs, since + longestMs - now())));
    },
    end() { over = true; clearTimeout(timer); },
  };
}
