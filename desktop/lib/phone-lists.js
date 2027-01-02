// What the locked copy for the person's iPhone holds, and nothing else: Focus, Jobs and Applying, cut to the fields the owner approved (24 Dec 2026, "i approve"; jobadabra-web docs/superpowers/specs/2026-12-24-phone-copy-design.md).
// A job also carries what its posting says (1 Jan 2027, "To see all the details of a job").
// Every field is picked by name here, never copied over with its row, so a new field of a job, a step or an application stays on this computer until somebody adds it here and to FIELDS' test.
// Never in it: CV, letters, answers, Profile, salary wishes (a posting's own stated pay goes), e-mails and messages, notes, passwords, keys. Pure. Guard: test/unit/main/phone-lists.test.js.
// `saved`: the most saved jobs, best match first. `jobs`: the first rows, where the new ones stand; also how many saved jobs keep their posting text. `newJobs`: the places new ones have at least (chosenJobs).
// `copy`: bytes of the whole cut, under lib/phone-link.js MAX_COPY with room for the presses it adds. `about`: the most of one posting (the engine's own cap on a description).
export const LIMITS = {focus: 20, jobs: 100, saved: 300, newJobs: 30, applying: 100, about: 12_000, line: 300, sentDays: 7, copy: 950_000};
const AT_LEAST = 50;   // the digest's own default (src/digest.py MIN_DIGEST_SCORE)
const OPEN = ['unreviewed', 'saved'], STAGES = ['filling', 'needs', 'ready', 'sent'], DAY = 86400_000;
const text = (value, most = LIMITS.line) => { const said = String(value ?? '').trim(); return said.length > most ? `${said.slice(0, most - 1).trimEnd()}…` : said; };
const parts = value => String(value || '').split(/;\s+/).map(one => text(one)).filter(Boolean).slice(0, 8);
const web = value => (/^https:\/\//.test(value || '') ? text(value, 2000) : '');   // a button on the phone opens nothing but a web page
const day = value => String(value || '').slice(0, 10);
const number = value => (Number.isFinite(value) ? value : null);
const lines = (value, split = /\n+|;\s+/) => (Array.isArray(value) ? value : String(value || '').split(split)).map(one => text(one)).filter(Boolean).slice(0, 12);
const joined = value => text((Array.isArray(value) ? value.join(', ') : String(value || '')).replace(/ \+(?=,|$)/g, ' (a plus)'));

/** What the search read from the posting itself (its Job Matches row, src/stores/base.py MATCH_FIELDS). Never the person's own wishes or notes. */
const facts = match => ({salary: text(match.salary), contract: text(match.contract, 60), workload: text(match.workload, 60), seniority: text(match.seniority, 60), languages: joined(match.languages), technologies: joined(match.technologies),
  does: lines(match.responsibilities), remote: text(match.remote_scope), visa: text(match.visa), onCall: text(match.on_call), deadline: day(match.deadline)});

/** The Job Matches columns this file reads (`facts`, `job`): the read asks for these only (lib/phone-lists-read.js). */
export const MATCH_COLUMNS = ['url', 'code', 'salary', 'contract', 'workload', 'seniority', 'languages', 'technologies', 'responsibilities', 'remote_scope', 'visa', 'on_call', 'deadline', 'fit_detail'];
const LISTS = ['does', 'fits', 'check'], FACT_WORDS = Object.keys(facts({})).filter(name => name !== 'does');
const WORDS = ['role', 'company', 'place', 'reason', 'mark', 'title', 'line', 'due'];
/** The lines under a Focus step's title. A recruiter's own words (`detail`), what they pay and who wrote are left out: `meta` alone mixes them, so only the job and the day are taken. */
const step = item => ({kind: text(item.kind, 40), title: text(item.headline), company: text(item.company), line: text(item.job), due: text(item.badge), tone: text(item.tone, 20), button: text(item.link_label, 60), link: web(item.link), job: web(item.job_url)});
const job = (row, about, match = {}, why = row.fit_detail?.strengths || row.fit_detail?.gaps ? row.fit_detail : match.fit_detail) => ({id: text(row.code, 60), role: text(row.title), company: text(row.company), place: text(row.location), mode: text(row.work_mode, 40), fit: number(row.fit), reason: text(row.reason),
  fits: parts(why?.strengths), check: parts(why?.gaps), found: day(row.first_seen_at), posted: day(row.posted_at), link: web(row.url), about: text(about, LIMITS.about), saved: row.status === 'saved', kit: !!row.kit, ...facts(match)});
const application = row => ({id: text(row.id, 60), role: text(row.title), company: text(row.company), place: text(row.location), fit: number(row.fit), step: row.stage, section: text(row.section, 20), mark: text(row.line), sent: row.stage === 'sent' ? day(row.sentAt) : '', form: text(row.form, 60), ...(row.count > 0 && {count: row.count})});

/**
 * The jobs that go in: open ones. Saved ones (Kit ready too), best match first, up to LIMITS.saved; and new ones, at least LIMITS.newJobs of them and more when the saved ones leave room,
 * those at AT_LEAST first (a fixed bar: the account copy's builder does not know the person's own minimum). Jobs of one day and score go by their code, so both builders choose alike.
 * The new ones stand inside the first LIMITS.jobs rows, so an iPhone that keeps only the first ones has the best saved jobs and the new ones. The same rule as the account copy's list (jobadabra-web shared/store/phone-lists.js).
 */
export function chosenJobs(jobs) {
  const byCode = (a, b) => (a < b ? -1 : a > b ? 1 : 0);   // never by a language's rules: a Danish one puts 'aa' last, and the account copy must order alike
  const newest = (a, b) => day(b.first_seen_at).localeCompare(day(a.first_seen_at)) || (b.fit ?? -1) - (a.fit ?? -1) || byCode(a.code, b.code), strong = row => (row.fit ?? -1) >= AT_LEAST;
  const best = (a, b) => (b.fit ?? -1) - (a.fit ?? -1) || day(b.first_seen_at).localeCompare(day(a.first_seen_at)) || byCode(a.code, b.code);
  const open = jobs.filter(row => row.code && OPEN.includes(row.status));
  const saved = open.filter(row => row.status === 'saved').sort(best).slice(0, LIMITS.saved);
  const fresh = open.filter(row => row.status !== 'saved').sort((a, b) => strong(b) - strong(a) || newest(a, b)).slice(0, Math.max(LIMITS.newJobs, LIMITS.jobs - saved.length));
  const first = LIMITS.jobs - Math.min(LIMITS.newJobs, fresh.length);
  return [...saved.slice(0, first), ...fresh, ...saved.slice(first)];
}

/** The Focus steps that are shown, in the order they go in: the Mac's Up next. An item's `done` says it has a Done button (src/focus_items.py _item), not that it is done. */
export const shownSteps = focus => focus.filter(item => item.place === 'up_next' && item.headline).slice(0, LIMITS.focus);
/** The Applying rows that are shown, in the order they go in. A Sent row with no day is not shown: nothing says it is from this week. */
export const shownApplying = (applying, now = Date.now()) => applying.filter(row => STAGES.includes(row.stage) && (row.stage !== 'sent' || now - Date.parse(row.sentAt) <= LIMITS.sentDays * DAY)).slice(0, LIMITS.applying);

/** Needs you's question rows, the fewest questions first (then the best match); every other row keeps its place, and one with no count stays after the counted. The same rule as the account copy's. */
function fewestFirst(rows) {
  const asks = row => row.stage === 'needs' && row.section === 'answer', count = row => row.count || Infinity, fit = row => row.fit ?? -1;
  const sorted = rows.filter(asks).sort((a, b) => (count(a) === count(b) ? (count(a) === Infinity ? 0 : fit(b) - fit(a)) : count(a) - count(b)));
  return rows.map(row => (asks(row) ? sorted.shift() : row));
}

/** Saved ones after the first LIMITS.jobs carry their lines but no posting text: the copy and the account's answer stay small. */
function jobsIn(rows, draw) {
  let saved = 0;
  return rows.map(row => draw(row, !(row.status === 'saved' && ++saved > LIMITS.jobs)));
}

const size = lists => Buffer.byteLength(JSON.stringify(lists));
const over = lists => size(lists) > LIMITS.copy;

/** Short postings go whole; only the longest are cut, all to the same length, the longest that fits. */
function trimPostings(lists) {
  const whole = lists.jobs.map(one => one.about), trim = most => lists.jobs.forEach((one, n) => { one.about = most ? text(whole[n], most) : ''; });
  let low = 0, high = LIMITS.about;
  while (low < high) {
    const most = Math.ceil((low + high) / 2);
    trim(most);
    if (over(lists)) high = most - 1; else low = most;
  }
  trim(low);
}
const shortenLines = most => lists => { for (const one of lists.jobs) for (const name of LISTS) one[name] = one[name].slice(0, most); };
const bare = one => { for (const name of LISTS) one[name] = []; for (const name of FACT_WORDS) one[name] = ''; };
function dropWeakFacts(lists) {
  for (const one of [...lists.jobs].sort((a, b) => (a.fit ?? -1) - (b.fit ?? -1))) { if (!over(lists)) return; bare(one); }
}
const shortenWords = most => lists => { for (const one of [...lists.jobs, ...lists.applying, ...lists.focus]) for (const name of WORDS) if (typeof one[name] === 'string') one[name] = text(one[name], most); };

/**
 * The copy is never over LIMITS.copy, and no job is dropped. Postings give way first, then the lines of the lists, then the facts of the weakest jobs,
 * and for rows that are still too long, their own words.
 */
function fit(lists) {
  for (const give of [trimPostings, shortenLines(6), shortenLines(3), dropWeakFacts, shortenWords(150), shortenWords(80), shortenWords(40)]) if (over(lists)) give(lists);
  return lists;
}

/**
 * The lists for the copy. `jobs`, `focus`: the last good reads (lib/view-cache.js). `applying`: the rows as Applying's own window drew them (stage, section, line), so the phone never says another thing about an application than this computer.
 * `about`: a job's code -> its posting's text. `matches`: the store's Job Matches rows. `atLeast`: the person's digest minimum. A job already applied to, dismissed or closed is not in Jobs; its application is in Applying.
 */
// The iPhone matches a job to its application by title and company (jobadabra-phone lib/copy.mjs), so one title at one stored company is sent under one name, jobs and applications alike: an application
// at another address of the posting carries no real name. Only where every such row says the same one is it sent; otherwise all keep the stored one, and no row borrows a name. Another title has no say.
function namesOf(rows) {
  const said = new Map(), posting = row => JSON.stringify([row.company, row.title]);
  for (const row of rows) said.set(posting(row), said.has(posting(row)) && said.get(posting(row)) !== (row.company_shown || '') ? '' : row.company_shown || '');
  return row => ({...row, company: said.get(posting(row)) || row.company});
}

export function phoneLists({jobs = [], focus = [], applying = [], about = {}, matches = [], atLeast = AT_LEAST, language = 'en', now = Date.now()}) {
  const found = new Map(matches.flatMap(match => [match.url, match.code].filter(Boolean).map(key => [key, match])));
  const named = namesOf([...jobs, ...applying]);
  return fit({version: 1, made: new Date(now).toISOString(), language: text(language, 10), atLeast: Number.isFinite(atLeast) ? atLeast : AT_LEAST,
    focus: shownSteps(focus).map(step),
    jobs: jobsIn(chosenJobs(jobs), (row, posting) => job(named(row), posting ? about[row.code] : '', found.get(row.url) || found.get(row.code))),
    applying: fewestFirst(shownApplying(applying, now)).map(row => application(named(row)))});
}
