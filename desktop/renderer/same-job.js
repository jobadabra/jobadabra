// Whether two addresses are the same job: the ONE rule of the app and its window (lib/apply.js, lib/terminals.js, lib/form-address.js, renderer/pages/jobs-state.js).
// A site's own "#apply" is a place on the page: the same job. What the engine keeps after "#" names the job: its "#job:…" for a job a board lists without a link
// (src/job_identity.py), a recruiter lead's "#jp-<digest>", a "#/jobs/123" route. The same rule as src/notion/dedupe.py IDENTIFYING_FRAGMENT. Pure.
// Guard: test/unit/main/same-job.test.js.

// Why (20 Dec 2026, #4905's rest): every caller cut the address at "#", so two link-less jobs of one board page shared one session, its form, its CV and its Applied.
const NAMES_A_JOB = /\/|^jp-|^job:|[0-9a-f]{12,}/i;
// The marks this app and the extension put on a tab: never a job's name.
const OUR_MARK = /^(?:jobpilotto-fill(?:=|$)|jp-(?:read|posting|board)(?:-|$))/;

/** The part after "#" when it names the job, else ''. */
export function jobPart(url) {
  const text = String(url || ''), at = text.indexOf('#');
  const part = at < 0 ? '' : text.slice(at + 1);
  return part && !OUR_MARK.test(part) && NAMES_A_JOB.test(part) ? part : '';
}

/** A job's address as a session keeps it: without a page anchor or our mark, with the part that names the job. */
export function jobAddress(url) {
  const part = jobPart(url);
  return String(url || '').split('#')[0] + (part ? `#${part}` : '');
}

/** A job's address as a key: jobAddress without the slash at the end of its page. */
export function jobKeyOf(url) {
  const part = jobPart(url);
  return String(url || '').split('#')[0].replace(/\/+$/, '') + (part ? `#${part}` : '');
}

/** True when both addresses are the same job; two empty ones are not. */
export const sameJob = (a, b) => !!jobKeyOf(a) && jobKeyOf(a) === jobKeyOf(b);
