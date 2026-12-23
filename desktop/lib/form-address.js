// Where a posting's application form lives and whether a reported page is that form: ONE rule for opening a tab (apply.js) and for knowing whose tab it is (review.js,
// journey-identity). Moved out of apply.js 12 Oct 2026 so the page-to-session match uses the same rule as the opener. Guards: test/unit/main/review.test.js, test/unit/main/app-apply.test.js.
import {jobPart, sameJob} from '../renderer/same-job.js';
import {markedSession} from './session-tab.js';

// Why (QA N16, 18 Dec 2026; #4905, 19 Dec 2026): a query value can name the role on a form path several jobs share, so both stores of kept answers (kept-forms.js, ready-handoff.js) know a job by its whole address.
/** A web address's identity: the whole address with its query, without our own fill mark. -> '' for anything that is not http(s). */
export function addressKey(url) {
  try {
    const parsed = new URL(String(url || ''));
    if (markedSession(url)) parsed.hash = '';
    return ['http:', 'https:'].includes(parsed.protocol) ? parsed.href : '';
  } catch { return ''; }
}

// Tier 1: where the application form lives for a known site, when the posting page only has an "Apply" button in front of it.
// Ashby: <posting>/application, Lever: <posting>/apply, Workable: <posting>/apply. Anything else (or a URL already there) opens as it is.
export function formUrl(url) {
  let parsed;
  try { parsed = new URL(String(url).split('#')[0]); } catch { return String(url || ''); }
  const path = parsed.pathname.replace(/\/+$/, '');
  const host = parsed.hostname.toLowerCase();
  const to = suffix => `${parsed.origin}${path}${suffix}${parsed.search}`;
  if (host === 'jobs.ashbyhq.com' && /^\/[^/]+\/[0-9a-f-]{36}$/i.test(path)) return to('/application');
  if (host === 'jobs.lever.co' && /^\/[^/]+\/[0-9a-f-]{36}$/i.test(path)) return to('/apply');
  if (host === 'apply.workable.com' && /^\/[^/]+\/j\/[0-9A-Za-z]+$/.test(path)) return to('/apply');
  return String(url).split('#')[0];
}

// Is this URL (a page the extension reported) the form of that job's posting: the posting itself, its direct form link, or a
// page below it. Exact on the job, unlike the page-to-session match, so a stuck report never lands on another job at the same company.
// Why (20 Dec 2026, #4905's rest): two jobs of one board page can differ only after "#" (src/job_identity.py). A page address without that part cannot say which of them it is:
// then it is nobody's form here, and the tab's own session decides (its mark, lib/review.js); an empty field is better than another job's letter.
export function isFormOf(reported, posting) {
  if (jobPart(posting) || /#job:/i.test(String(reported || ''))) return sameJob(reported, posting);
  const key = url => String(url || '').split('#')[0].replace(/\/+$/, '');
  const [page, job] = [key(reported), key(posting)];
  return !!page && !!job && (page === job || page === key(formUrl(posting)) || page.startsWith(`${job}/`));
}

// The parts of a posting's address that name the job: every part with a number of 4 digits or more, and the last path part when neither it nor a query value has one.
function namesOfJob(posting) {
  const parsed = new URL(String(posting).split('#')[0]), parts = parsed.pathname.split('/').filter(Boolean), values = [...parsed.searchParams.values()];
  const numbered = text => /\d{4,}/.test(text), last = parts.at(-1);
  const names = [...parts, ...values].filter(numbered);
  return names.length && last && !numbered(last) && !values.some(numbered) ? [...names, last] : names;
}

// A posting named by words only (/o/senior-nurse-bern): its own site may send it to another path that ends with those words. Same host, and the last part must read
// like a title (two or more words joined by hyphens), never a word like "apply", "new" or "jobs".
const carriesSlug = (parsed, posting) => {
  const slug = posting.pathname.split('/').filter(Boolean).at(-1) || '';
  return parsed.host === posting.host && /[^-]-[^-]/.test(slug) && parsed.pathname.split('/').filter(Boolean).at(-1) === slug;
};

// Why (23 Dec 2026, two nights "no-record" with 5 fields filled): a careers page sent its posting address to another path, so the night never found its own form's report.
// May an address the night's own tab landed on be taken for this posting: only while it still carries every part that names the job (another job, or the list a closed one is sent to, does not).
export function carriesPosting(address, posting) {
  try {
    const parsed = new URL(String(address)), held = new Set([...parsed.pathname.split('/'), ...parsed.searchParams.values()]);
    const names = namesOfJob(posting);
    return names.length ? names.every(name => held.has(name)) : carriesSlug(parsed, new URL(String(posting)));
  } catch { return false; }
}
