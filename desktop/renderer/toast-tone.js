// A pop-up's kind, shown by its colour and icon (owner, 27 Oct 2026: "warning=yellow, success=green, error=red, info=light blue"; the coloured background).
// Pure: main (lib/app-notify.js) and the window both read it. The colours are the shared .tone-* classes (components.css); the look: style.css .toast.tone-*.
// Guard: test/unit/renderer/toast-targets.test.js (every pop-up call names one of these).
import {runStatus, runWarned} from './run-status.js';

// tone -> its icon (renderer/icons.js)
export const TONES = Object.freeze({bad: 'bang-circle', warn: 'alert', good: 'check-circle', info: 'info'});

// A tone as sent from main or a caller: one of TONES, else info (a pop-up is never drawn without a kind).
export const toneOf = tone => (Object.hasOwn(TONES, tone) ? tone : 'info');

// Why (13 Dec 2026, owner's schedules): a scheduled Apply run's report is green only when something was filled or sent, yellow when all it says is that jobs wait for the person or their forms could not be read, and always when a pressed Submit was never confirmed: that one must be checked first; a run that waits for Jobadabra's browser is yellow too.
const tallyTone = ({unsure, ready, sent, auto, needs, waits, unread}) => (unsure || waits ? 'warn' : ready || sent ? 'good' : (needs && !auto) || unread?.length ? 'warn' : 'info');
/** A finished run's pop-up takes its status pill's tone (Failed red, Not checked or With warnings yellow, Completed green); queued or no result: info. A scheduled Apply run (`tally`) takes tallyTone's. Pure. */
export const runTone = run => (run.tally ? tallyTone(run.tally) : run.retryAt && !run.ok ? 'info' : toneOf(runStatus(run, runWarned(run))[1]));
/** The kind of news a finished run's pop-up is: a newer one of the same slot replaces it (owner, 14 Dec 2026: five stacked pop-ups, two of them one search). A scheduled Apply run's report keeps its own. Pure. */
export const slotOf = run => `run:${run?.tally ? 'apply' : run?.kind || 'search'}`;
