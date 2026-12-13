// The one table of what can be running at a quit and whether Always on does that kind of work with the computer off (owner, 13 Dec 2026: an export or a CV being written gets no offer, "Always on cannot help with" it).
// A new kind of work needs its line here: test/unit/main/quit-kinds.test.js fails without it. Read by lib/quit-popup-handlers.js.

/** Pipeline tasks by kind (lib/pipeline-lines.js TASKS, plus search and mail): true = the quit pop-up may offer Always on. */
export const TASK_KINDS = {
  search: true,    // Find jobs
  visits: true,    // Find jobs using your browser
  today: true,     // scoring and today's list
  scout: false,    // More employers
  kits: false,     // CVs and letters for the top matches
  tailor: false,   // one CV and cover letter
  mail: false,     // Gmail check
  insight: false,
  weekly: false,
};

/** Important work by its label in the registry (lib/critical.js `during`). */
export const IMPORTANT_KINDS = {
  'Saving your CV': false, 'Saving your CV and strategy': false, 'Saving an interview': false, 'Transcribing an interview': false,
  'Moving your data to Notion': false, 'Connecting Notion': false, 'Resetting this computer': false, 'Clearing your job list': false,
  'Exporting your data': false, 'Importing your data': false, 'Backing up your data': false,
  'Setting up Always on': false, 'Turning off Always on': false, 'Setting up the Telegram buttons': false, 'Turning off the Telegram buttons': false,
  'Connecting Telegram': false, 'Disconnecting Telegram': false,
};

/** Applications being filled. */
export const FORMS = true;

/** Whether anything running is work Always on does too. Unknown work is not: nothing is offered on a guess. */
export const alwaysOnHelps = ({busy = null, queue = [], sessions = [], important = []}) => (FORMS && sessions.length > 0)
  || [busy, ...queue].some(job => job && TASK_KINDS[job.kind || 'search'] === true) || important.some(label => IMPORTANT_KINDS[label] === true);
