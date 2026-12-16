// The one table of what can be running at a quit and whether Always on does that kind of work with the computer off (owner, 13 Dec 2026: an export or a CV being written gets no offer, "Always on cannot help with" it).
// A new kind of work needs its line here: test/unit/main/quit-kinds.test.js fails without it. Read by lib/lifecycle.js.
import {rows} from '../i18n/catalogs/quit-labels.js';

/** Pipeline tasks by kind (lib/pipeline-lines.js TASKS, plus search, mail and rescore): true = the quit pop-up may offer Always on. */
export const TASK_KINDS = {
  search: true,    // Find jobs
  visits: true,    // Find jobs using your browser
  today: true,     // scoring and today's list
  rescore: true,   // Re-score of one job: scoring, as today's list
  scout: false,    // More employers
  kits: false,     // CVs and letters for the top matches
  tailor: false,   // one CV and cover letter
  mail: false,     // Gmail check
  insight: false,
  weekly: false,
};

/** Important work (lib/critical.js `during`), by its name in i18n/catalogs/quit-labels.js. */
export const IMPORTANT_KINDS = {
  saveCv: false, saveCvStrategy: false, tailorCv: false, saveInterview: false, transcribe: false, moveNotion: false, connectNotion: false, reset: false, clear: false, getBrowser: false, getOffice: false, getSpeech: false, export: false, import: false, backup: false,
  applyBatch: false,   // a person's Apply batch prepares its kits on this Mac (lib/apply-handlers.js)
  cloudOn: false, cloudOff: false, telegramButtonsOn: false, telegramButtonsOff: false, telegramConnect: false, telegramDisconnect: false,
};
const importantKind = label => Object.keys(rows).find(key => rows[key][0] === label);

/** Downloads the next start begins again by itself (lib/optional-addon.js resume): a quit loses time, nothing is left half done. */
const AGAIN = new Set(['getBrowser', 'getOffice']);
/** Whether this important work starts again by itself after a quit. */
export const startsAgain = label => AGAIN.has(importantKind(label));

/** Whether a quit loses this work whole: nothing of it is kept, the person starts it again. */
export const startsOver = label => importantKind(label) === 'tailorCv';

/** Applications being filled. */
export const FORMS = true;

/** Whether anything running is work Always on does too. Unknown work is not: nothing is offered on a guess. */
export const alwaysOnHelps = ({busy = null, queue = [], sessions = [], important = []}) => (FORMS && sessions.length > 0)
  || [busy, ...queue].some(job => job && TASK_KINDS[job.kind || 'search'] === true) || important.some(label => IMPORTANT_KINDS[importantKind(label)] === true);
