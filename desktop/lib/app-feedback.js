// "Send feedback…" (sidebar and Help menu): the user's own words to the owner, through the website
// (site/src/feedback.js → the owner's Jobadabra Brain bot). Stage 1's exit criterion is feedback from real users.
// Sends: the text, an optional contact the user typed, the app version and platform, the random install id, and (each only when the person left it on in the dialog) the window's
// screenshot, the redacted logs, this screen's data and the Profile snapshot (lib/feedback-bundle.js, held by lib/feedback-handlers.js), plus the name of the page it was sent from. The platform is "win32 10.0.19045 x64".
import os from 'node:os';
import {feedbackText} from '../i18n/feedback-notices.js';
import {siteBase} from './cloud-test.js';
import {number} from '../i18n/format.js';

/** The platform line every feedback carries: "win32 10.0.19045 x64" (platform, OS version, architecture). Why (2 Nov 2026, owner): a tester's OS build is where a setup bug starts. */
export const platformLine = () => `${process.platform} ${os.release()} ${process.arch}`;
export const ENDPOINT = siteBase() + '/api/feedback';

export function installId(storage) {
  let id = storage.settings().telemetryId;  // the same random id as technical reports
  if (!id) { id = crypto.randomUUID(); storage.saveSettings({telemetryId: id}); }
  return id;
}

// Why (4 Nov 2026, a tester: "The feedback box silently cuts text at about 2,000 characters… My last report lost its ending"): the site keeps 8000 (jobadabra-web api/feedback.js MAX_TEXT);
// the box's maxlength (renderer/index.html) says the same number and its count line (renderer/feedback-count.js) shows how much is used from 80% on.
export const MAX_CHARS = 8000;

/** Posts one feedback to the website. Takes the words, an optional contact, and (only when the person left them on) the page name, the window's JPEG data URL, the redacted logs text, this screen's data and the Profile snapshot (both redacted JSON text);
 *  `mailTold`: the dialog said that we see the Settings e-mail even when it is cleared; only then does the site name it beside the feedback (owner, 14 Dec 2026). `storage` gives the install id. -> {ok: true, skipped?: [parts the site left out as too big]} | {ok: false, error: <words for the person>}; a 429, a bad status and being offline each have their own error. */
export async function send({text, contact = '', screen = '', screenshot = '', logs = '', page = '', profile = '', mailTold = false, about = '', attempt = '', chips = []}, {storage, version, platform = platformLine(), fetcher = globalThis.fetch, endpoint = ENDPOINT}) {
  // Why (21 Dec 2026, owner: "very easy ways… to report bugs"): a report from its place needs no words; a reason is enough, and a place with no reasons says it came without words.
  // With reasons and no words `text` goes out empty on purpose: the site writes the reasons as the text (jobadabra-web api/feedback.js, pickedWords).
  const words = String(text || '').trim() || (about && !chips.length ? feedbackText('feedbackNoWords') : '');
  if (!words && !chips.length) return {ok: false, error: feedbackText('feedbackEmpty')};
  if (words.length > MAX_CHARS) return {ok: false, error: feedbackText('feedbackLength', {limit: number(MAX_CHARS)})};
  try {
    const response = await fetcher(endpoint, {method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({text: words, contact: String(contact || '').trim().slice(0, 200), install: installId(storage), version, platform,
        ...(screen ? {screen} : {}), ...(screenshot ? {screenshot} : {}), ...(logs ? {logs} : {}), ...(page ? {page} : {}), ...(profile ? {profile} : {}), ...(mailTold ? {mailTold: true} : {}), ...(about ? {about} : {}), ...(attempt ? {attempt} : {}), ...(chips.length ? {chips} : {})})});
    if (response.status === 429) return {ok: false, error: feedbackText('feedbackRate')};
    if (!response.ok) return {ok: false, error: feedbackText('feedbackHttp', {status: response.status})};
    const answer = await response.json().catch(() => ({}));
    return {ok: true, ...(answer.skipped?.length ? {skipped: answer.skipped} : {})};   // the site keeps the words even when a file is over its cap and says which part it skipped
  } catch (error) {
    return {ok: false, error: feedbackText('feedbackNetwork', {error: error.message})};
  }
}
