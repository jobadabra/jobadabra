// A run's output line as it may leave this computer in a technical report: the engine's own words, with every company, job title, site and link in it masked.
// Why (15 Dec 2026, Sentry APP-5G): the promise is "never jobs or companies", yet a run's first warning and its last lines went out as printed, so one Gmail check sent a company and a job title.
// The person's own log keeps the full line. Guard: test/guards/safety/nameless-reports.test.js reads every warning the engine prints, so a new one that names a job fails there until it is masked here.
const NAME = '<name>', KEPT = '<a line kept on this computer>';
const CARD = /^\s*(?:📝|🛠|🗣|🤷|❔)/;   // a rejection's card (src/ai/rejection.py): all of it is about one job
const ERROR = '(?=: [A-Za-z]\\w*(?::|;|$)|$)';   // up to the error's class at the end of the line
const MASKS = [
  [/https?:\/\/\S+/g, '<link>'],
  [new RegExp(`(rejection review failed for |AI stages skipped for |not updated for ).+?${ERROR}`, 'i'), `$1${NAME}`],
  [/(web search for ).+?( through | did not answer| jobs failed)/i, `$1${NAME}$2`],
  [/((?:job page not checked by AI|job list link not chosen) for ).+?( \([^()]*(?:\([^()]*\))?[^()]*\))?$/i, `$1${NAME}$2`],
  [/^(Warning: )?.+?(: description not fetched| could not be checked: | took over \d+ min to check)/i, `$1${NAME}$2`],
];
/** One line without names: what a report may carry. */
export function nameless(line) {
  const text = String(line ?? '');
  return CARD.test(text) ? KEPT : MASKS.reduce((said, [found, put]) => said.replace(found, put), text);
}
// A run's last lines can be anything it printed (job titles, e-mail updates), so only the kinds that explain a failure go: a traceback, an error, a warning, the AI's stop and the clock's.
const EXPLAINS = /^(?:Traceback |\s+File "|\s{4,}\S|(?:[\w.]+\.)?\w*(?:Error|Exception)\b|(?:[a-z_]\w*\.)+[A-Z]\w*(?::|$)|[\w.]+\.py: error: |Warning: |Technical: |AI (?:limit|stopped)|⏱)/;
/** The last output lines of a failed run, as a report may carry them: each explaining line without names, any other line replaced by a fixed note. Takes an array of lines, gives one as long. */
export const namelessTail = lines => lines.map(line => (EXPLAINS.test(String(line)) ? nameless(line) : KEPT));
const OURS = /^(?:stopped by the app: |exit -?\w+, no error line$|[\w.]*Exit$)/;   // the app's own words for how a run ended (lib/run-failure.js runFailure), or an error's bare kind
/** A failed run's one error line, as a report may carry it: the app's own words as they are, an explaining line without names, any other line replaced by the fixed note. */
// `kind`: the error class a private run's answer named (lib/pipeline-run.js errorKindOf: a store's NoAnswer, OperationalError); the error is passed as it is only when it is exactly that class name, never a tail line
// that merely looks like one (a surname). Why (review on #5019).
export const namelessError = (error, kind = '') => (OURS.test(String(error)) || (kind && error === kind && /^[A-Za-z_][\w.]*$/.test(kind)) ? String(error) : namelessTail([error])[0]);
// The engine's sentences for something only the person can change (their key, plan, credit, sign-in or connection): the app tells them; it is no error of ours, so Sentry is not told (APP-53, 59, 5W, 5X).
// Our own telemetry still counts it.
const THEIRS = /^(?:not checked: |AI limit reached\b|\d+ job\(s\) not (?:scored|read by AI)\b.*(?:key was refused|limit was reached|signed out))/i;
// Also theirs (2 Jan 2027, Sentry 7S, 7A, 72): a plan signed out or no AI set up, told by a fill or a stopped run, and Telegram out of reach. "Not installed" stays ours: 7D was our own bug (#5476).
const THEIRS_TOO = /^(?:(?:The AI did not answer: |AI stopped: )(?:AI answer failed: )?(?:(?:Claude Code|Codex|Antigravity) is not signed in\b|AI is not set up on this Worker\b)|Telegram could not be reached, so\b)/;
// And the engine's "Warning: … by Claude (Claude Code is not signed in)" lines, where a step goes on without the AI (3 Jan 2027, Sentry APP-7X).
const THEIRS_STEP = /^job [a-z ]+? not [a-z ]+? by [A-Za-z ]+\((?:Claude Code|Codex|Antigravity) is not signed in\)/;
/** Whether a report ({warning} of the engine's run) is about the person's own key, plan, credit, sign-in or connection: true = Sentry is not told. False for any other kind or words. */
export const personsOwn = (kind, fields = {}) => kind === 'run_warning' && [THEIRS, THEIRS_TOO, THEIRS_STEP].some(theirs => theirs.test(String(fields.warning || '')));
// A pause the app keeps as planned: a site asked us to slow down and is left alone for now (src/sources/linkedin_guest.py SAID, desktop/lib/linkedin-headless.js). Why (D17, Sentry 6X): it was told as a "New error".
const PLANNED = /\basked us to slow down: left alone for now\b|^\d+ job\(s\) waiting, none scored yet: they are scored next$/i;   // the second: the scoring queue starts after this search (lib/pipeline-tasks.js scoredNext, Sentry 76)
/**
 * Whether a report is counted in our own telemetry only, never sent to Sentry (so never a "New error" to the owner): the person's own (personsOwn), a planned pause (PLANNED), or a failure that crossed the computer's
 * sleep (`aroundSleep`, lib/awake.js crossedSleep, aroundWake), or a short dropout of the store (`dropout`, lib/notion-dropout.js). Why (D21, 20 Dec 2026, Sentry 6Y, 6Z): a Notion read and the AI call broke while the Mac slept.
 */
export const notForSentry = (kind, fields = {}) => ['application', 'learning'].includes(kind) || personsOwn(kind, fields) || fields.aroundSleep === true || fields.dropout === true || (kind === 'run_warning' && PLANNED.test(String(fields.warning || '')));
