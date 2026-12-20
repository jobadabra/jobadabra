// Which job a tab belongs to: the ONE lookup every read of kept answers, pages and cookies goes by, so one job's never reach another's form (#4905, 19 Dec 2026).
// Guard: integration/app/answers-one-job.test.js.
import {markedSession} from './session-tab.js';
import * as terminals from './terminals.js';

/** The job of the tab at `url`, by the session its address is marked with: that session's job address, or '' (no mark, or no such session here: give nothing kept). */
export const jobOfTab = url => terminals.record(markedSession(url))?.url || '';
