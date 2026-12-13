// Which one fact of the Profile forms asked for most and nobody has given yet: the source of the "Add it once" hint (lib/feature-hints.js).
// Why (owner, 13 Dec 2026: the Profile is discovered "from real moments, not one big form"): counted from what forms really asked, never a checklist.
// Invariants: read-only (the stored form checks as the Jobs list holds them, and the count kept per question); a fact is named only when it is in the fixed
// catalogue (lib/fact-catalog.js), so a form's own question is never shown as a Profile fact; the number is "at least": a long check keeps only its first items.
// Languages also count from what postings require (owner, 13 Dec 2026: "Languages only, free"): the engine already read them (src/desktop_jobs.py languages_asked).
// Guard: test/unit/main/asked-facts.test.js.
import {CATALOG} from './fact-catalog.js';

export const MIN_FORMS = 2;
const OPEN = new Set(['unreviewed', 'saved']);   // a job still to decide on
const plain = text => String(text || '').replace(/\s+/g, ' ').trim().toLowerCase();

/** The language most of these jobs' postings require: {language, count}, or null. */
function mostAsked(jobs, languages) {
  const tally = {};
  for (const job of jobs) for (const code of new Set(languages?.[job.url] || [])) tally[code] = (tally[code] || 0) + 1;
  const [first] = Object.entries(tally).sort((a, b) => b[1] - a[1]);
  return first ? {language: first[0], count: first[1]} : null;
}

/**
 * The facts forms lacked, most asked first: [{id, label, count, url}]. `url`: an open job whose stored check lacks it, or '' when only fills met it.
 * The larger of the counts, never their sum: the same job can be in each. `language`: set when the count is the jobs whose posting requires that language ('de'), the one most of them ask.
 * @param {{jobs?: object[], verdicts?: object, never?: string[], languages?: object}} known the Jobs list's rows ({status, url, check}), settings.questionVerdicts, and the facts the person never wants asked;
 * `languages`: {job url: [codes its posting requires]}
 */
export function askedFacts({jobs = [], verdicts = {}, never = [], languages = {}} = {}) {
  const open = jobs.filter(job => OPEN.has(job.status) && !job.stale);
  return CATALOG.filter(fact => !never.includes(fact.id)).map(({id, label}) => {
    const same = text => plain(text) === plain(label);
    const lacking = open.filter(job => (job.check?.match?.missing || []).some(item => item.kind === 'detail' && same(item.label)));
    const met = Object.values(verdicts).filter(each => each?.reuse === 'details' && same(each.fact)).map(each => each.asked || 0);
    const fact = {id, label, count: Math.max(lacking.length, 0, ...met), url: lacking[0]?.url || ''};
    const spoken = id === 'languages' ? mostAsked(open, languages) : null;
    return spoken && spoken.count > fact.count ? {...fact, ...spoken} : fact;
  }).filter(fact => fact.count >= MIN_FORMS).sort((a, b) => b.count - a.count);
}

/** The first of them with no value now. `held`: Your details as [{label, value}] (lib/base-facts.js factsOf); null when it could not be read: then nothing is asked. */
export function stillMissing(asked, held) {
  if (!held) return null;
  const given = new Set(held.filter(fact => String(fact.value ?? '').trim()).map(fact => plain(fact.label)));
  return asked.find(fact => !given.has(plain(fact.label))) || null;
}
