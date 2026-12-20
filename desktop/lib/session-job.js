// Which job a tab belongs to: the ONE lookup every read of kept answers, pages and cookies goes by, so one job's never reach another's form (#4905, 19 Dec 2026).
// Guard: integration/app/answers-one-job.test.js.
import {jobPart} from '../renderer/same-job.js';
import {markedSession} from './session-tab.js';
import * as terminals from './terminals.js';

/** The job of the tab at `url`, by the session its address is marked with: that session's job address, or '' (no mark, or no such session here: give nothing kept). */
export const jobOfTab = url => terminals.record(markedSession(url))?.url || '';

/** The job a request of the extension is about: its session's own job when only the part after "#" names it (the extension sends addresses without it), else the address it sent. */
export function ownJob({session, url}) {
  const own = terminals.record(String(session || ''))?.url;
  return jobPart(own) ? own : url;
}

/** A GET's path with its `url` answered by ownJob (its `session` says which tab asks): /extension/me and /extension/kit; any other path unchanged. */
export function withOwnJob(target) {
  const [path, query = ''] = String(target).split('?');
  if (path !== '/extension/me' && path !== '/extension/kit') return target;
  const asked = new URLSearchParams(query), url = asked.get('url') || '', own = ownJob({session: asked.get('session'), url});
  return own === url ? target : `${path}?url=${encodeURIComponent(own)}`;
}
