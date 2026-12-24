// Picks the stable release that goes to the Microsoft Store next, and starts msix-store.yml for it (used by .github/workflows/msix-store-weekly.yml, started by the Worker on Mondays and
// Thursdays, and by the Store watcher right after Microsoft accepts a version).
//   node tools/msix-store-weekly.mjs            (env GH_TOKEN, GITHUB_REPOSITORY; DRY_RUN=1 prints the pick and starts nothing)
//   node tools/msix-store-weekly.mjs next       (prints the pick and starts nothing; next_version=<X.Y.Z | ''> and next_why=<sent | cap | none> on $GITHUB_OUTPUT, for the watcher's message)
// Why (24 Dec 2026, owner, on "microsoft versions are way behind": "Let's change to publishing twice a week." and "As soon as the last is accepted: when Microsoft accepts a version, the newest
// stable that is at least one day old is sent automatically. No waiting for Monday."; read together, via coordinator 27): a pick right after each acceptance, and on Monday and Thursday,
// at most MAX_IN_7_DAYS submissions in any 7 days.
// Why (7 Nov 2026, owner: "how the microsoft publishes are going? If we release stable every day, and they take 4 days to approve one version" · "To release less often on Microsoft store" ·
// "Weekly, a fixed day (Recommended)": "One submission a week (e.g. Monday's stable), only after it has run a day on the .exe without a red"): until then every stable started a Store submission,
// 0.9.1 … 0.9.16 were all skipped behind 0.8.86, which sat in review for 5 days.
// Invariants: only a stable desktop release; stable for at least MIN_AGE_HOURS; no failed main-check run on its commit;
// newer than the last version submitted (the Store wants each submission higher; a version Microsoft refused is therefore not sent again until a newer stable passes);
// nothing here submits: it starts msix-store.yml, which keeps its own "a version still in review waits" guard.
import fs from 'node:fs';
import {compareVersions} from './msix-store-watch.mjs';

export const MIN_AGE_HOURS = 24;
/** Workflows whose failed run on a release's commit means "red": the checks main runs on every push. */
export const RED_WORKFLOWS = ['build.yml', 'e2e.yml'];
/** Conclusions that are not a pass. */
const NOT_A_PASS = ['failure', 'timed_out', 'startup_failure'];
/** Candidates looked at per week: a few days of stables; older ones are not worth an API walk. */
export const MAX_CANDIDATES = 8;
/** Submissions in any 7 days, at most (owner, 24 Dec 2026: "publishing twice a week"). */
export const MAX_IN_7_DAYS = 2;
/** The msix-store.yml step that runs only after a good submission: a run where it passed is one submission. */
export const SUBMITTED_STEP = 'Hand the submitted version to the watcher';

/**
 * The tag to send, from `stables` ([{version, tag, publishedAt}] in any order). Newest first (at most MAX_CANDIDATES): too young (< MIN_AGE_HOURS since `promotedAt(stable)`, the date
 * tools/release-stable.sh recorded when it made the release stable; '' = none recorded, as for stables promoted before 7 Nov 2026: then `publishedAt`, the beta's date, which is earlier), or blocked
 * (`isRed(stable)` returns a reason: a run that did not pass, or unreadable) is skipped for the next older one; the first that passes is the pick, unless it is not newer than `lastSubmitted`.
 * -> {tag: string, reason: string}; tag '' = send nothing this week.
 */
export async function pick(stables, {now = new Date(), lastSubmitted = '', isRed = async () => '', promotedAt = async () => ''} = {}) {
  const skipped = [];
  for (const stable of [...stables].sort((a, b) => compareVersions(b.version, a.version)).slice(0, MAX_CANDIDATES)) {
    let since = stable.publishedAt, blocked = '';
    try { since = await promotedAt(stable) || since; blocked = await isRed(stable); }
    catch (error) { blocked = `could not be checked (${error.message})`; }   // an unreadable candidate is skipped, never trusted and never a failed week
    const ageHours = (now - new Date(since)) / 3600000;
    if (ageHours < MIN_AGE_HOURS) { skipped.push(`${stable.version} has been stable ${Math.floor(ageHours)} h`); continue; }
    if (blocked) { skipped.push(`${stable.version} ${blocked}`); continue; }
    if (lastSubmitted && compareVersions(stable.version, lastSubmitted) <= 0) return {tag: '', reason: `${stable.version} is the newest that passes and is not newer than ${lastSubmitted}, already submitted${skipped.length ? ` (${skipped.join('; ')})` : ''}`};
    return {tag: stable.tag, reason: `${stable.version} passes${skipped.length ? ` (${skipped.join('; ')})` : ''}`};
  }
  return {tag: '', reason: stables.length ? `no stable is old enough and green: ${skipped.join('; ')}` : 'no stable release'};
}

/**
 * The next submission: nothing while MAX_IN_7_DAYS went in the last 7 days, else the pick. `gh` as github() below.
 * -> {tag, reason, why: 'sent' (tag is the pick) | 'cap' (two went this week) | 'none' (nothing newer passes yet)}.
 */
export async function next(gh, now = new Date()) {
  const sent = await gh.recentSubmissions(now);
  if (sent >= MAX_IN_7_DAYS) return {tag: '', why: 'cap', reason: `${sent} versions were submitted in the last 7 days, at most ${MAX_IN_7_DAYS}`};
  const chosen = await pick(await gh.stables(), {now, lastSubmitted: await gh.lastSubmitted(), isRed: stable => gh.isRed(stable), promotedAt: stable => gh.promotedAt(stable)});
  return {...chosen, why: chosen.tag ? 'sent' : 'none'};
}

/** The GitHub calls the pick needs, over `fetcher`. */
export function github(env = process.env, fetcher = fetch) {
  const base = `${env.GITHUB_API_URL || 'https://api.github.com'}/repos/${env.GITHUB_REPOSITORY}`;
  const call = async (path, init = {}) => {
    const answer = await fetcher(`${base}/${path}`, {...init, headers: {Authorization: `Bearer ${env.GH_TOKEN}`, Accept: 'application/vnd.github+json', ...(init.body ? {'Content-Type': 'application/json'} : {})}, signal: AbortSignal.timeout(20000)});
    if (!answer.ok) throw new Error(`${path}: GitHub ${answer.status}`);
    return answer;
  };
  return {
    async stables() {
      const releases = await (await call('releases?per_page=50')).json();
      return releases.filter(r => !r.prerelease && !r.draft).map(r => ({tag: r.tag_name, version: /^desktop-v(\d+\.\d+\.\d+)$/.exec(r.tag_name)?.[1], publishedAt: r.published_at})).filter(r => r.version);
    },
    async lastSubmitted() {
      const refs = await (await call('git/matching-refs/tags/msstore-submitted-')).json();
      return refs.map(ref => ref.ref.slice('refs/tags/msstore-submitted-'.length)).filter(v => /^\d+\.\d+\.\d+$/.test(v)).sort(compareVersions).pop() || '';
    },
    /** '' when the release's commit has no RED_WORKFLOWS run that did not pass; else why. */
    async isRed(stable) {
      const {sha} = await (await call(`commits/${stable.tag}`)).json();
      const runs = [];
      for (let page = 1; page <= 5; page++) {
        const {workflow_runs: batch = []} = await (await call(`actions/runs?head_sha=${sha}&per_page=100&page=${page}`)).json();
        runs.push(...batch);
        if (batch.length < 100) break;
      }
      const file = run => String(run.path || '').split('@')[0].split('/').pop();
      const bad = runs.find(run => RED_WORKFLOWS.includes(file(run)) && NOT_A_PASS.includes(run.conclusion));
      // Why (7 Nov 2026, measured): a release's commit does not always carry a build.yml run (0.9.13's has none, 0.9.15's has one), so "no green build.yml" would skip good releases for old ones: only a run that did not pass blocks.
      return bad ? `has a ${bad.conclusion} ${file(bad)} run` : '';
    },
    /** When tools/release-stable.sh made the release stable (the annotated tag stable-promoted-X.Y.Z), '' when none was recorded. */
    async promotedAt(stable) {
      const answer = await fetcher(`${base}/git/ref/tags/stable-promoted-${stable.version}`, {headers: {Authorization: `Bearer ${env.GH_TOKEN}`, Accept: 'application/vnd.github+json'}, signal: AbortSignal.timeout(20000)});
      if (answer.status === 404) return '';
      if (!answer.ok) throw new Error(`stable-promoted-${stable.version}: GitHub ${answer.status}`);
      const {object} = await answer.json();
      return object?.type === 'tag' ? (await (await call(`git/tags/${object.sha}`)).json()).tagger?.date || '' : '';
    },
    /** How many Store submissions went in the 7 days before `now`: msix-store.yml runs whose SUBMITTED_STEP passed (a run that only waited for a review, or built a package, did not submit). */
    async recentSubmissions(now = new Date()) {
      const since = new Date(now - 7 * 86400000).toISOString();
      const {workflow_runs: runs = []} = await (await call(`actions/workflows/msix-store.yml/runs?created=%3E%3D${since}&per_page=30`)).json();
      let count = 0;
      for (const run of runs) {
        const {jobs = []} = await (await call(`actions/runs/${run.id}/jobs?per_page=50`)).json();
        if (jobs.some(job => (job.steps || []).some(step => step.name === SUBMITTED_STEP && step.conclusion === 'success'))) count++;
      }
      return count;
    },
    async dispatch(tag) { await call('actions/workflows/msix-store.yml/dispatches', {method: 'POST', body: JSON.stringify({ref: 'main', inputs: {tag}})}); },
  };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  try {
    const gh = github(), only = process.argv[2] === 'next';
    const {tag, reason, why} = await next(gh);
    console.log(`Store pick: ${tag || 'nothing'} (${reason})`);
    if (only) {
      const lines = [`next_version=${tag.replace(/^desktop-v/, '')}`, `next_why=${why}`];
      if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`);
      console.log(lines.join(' '));
    } else if (tag && !process.env.DRY_RUN) { await gh.dispatch(tag); console.log(`started msix-store.yml for ${tag}`); }
  } catch (error) { console.error(error.message); process.exit(1); }
}
