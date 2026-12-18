// The daily Chrome Web Store check: the store's version against the latest stable's extension; resubmits once, and tells the owner when the store is still behind after the review time.
// Why (owner, 18 Dec 2026, via coordinator 27, "All three"): a version held back by another one in review ("wait": the next stable carries ours) or never submitted stayed behind
// with nothing to say so, and users' cards said "on its way" for days. Used by .github/workflows/extension-store-publish.yml (job watch), started daily by the Worker (app-core/src/scheduler.js).
//   node tools/webstore-watch.mjs   env CWS_TOKEN, CWS_PUBLISHER_ID, CWS_ITEM_ID, GH_TOKEN, GITHUB_REPOSITORY, TAG (the latest stable), STABLE_REPO (its checkout), PROMOTED_AT (ISO)
//   -> act=none|resubmit|alert and why=<one line> on $GITHUB_OUTPUT. A resubmit starts the publish job for TAG (the one upload path, with its own failure alert); an alert is sent by the workflow.
// State is git tags (the owner's rule: state in tags): cws-watch-resubmitted-X / cws-watch-alerted-X, claimed before the action (GitHub refuses a ref that exists), so a version is resubmitted
// and said at most once. Invariants: nothing here uploads; only a stable tag is ever published (the publish job refuses a beta). Guard: desktop/test/tooling/release/webstore-watch.test.js.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {API, decide, newer, storeState} from './webstore-publish.mjs';

export const REVIEW_DAYS = 3;   // the Chrome Web Store reviews most items within a few days; past that, a person looks
const DAY = 24 * 3600 * 1000;

/** -> {act: 'none'|'resubmit'|'alert', why}. `ours`: the latest stable's extension version; `resubmitted`/`alerted`: this check already did that for `ours`; `stableForMs`: since its promotion. Pure. */
export function watchVerdict(status, ours, {resubmitted = false, alerted = false, stableForMs = 0} = {}) {
  const s = storeState(status), verdict = decide(status, ours);
  if (!s.takenDown && s.published && !newer(ours, s.published)) return {act: 'none', why: `the store has ${s.published}`};
  const once = why => (alerted ? {act: 'none', why: `${why} (already said)`} : {act: 'alert', why});
  if (verdict.action === 'stop') return once(verdict.why);
  if (verdict.action === 'publish' && !resubmitted) return {act: 'resubmit', why: verdict.why};
  if (stableForMs < REVIEW_DAYS * DAY) return {act: 'none', why: `${verdict.why}; within the ${REVIEW_DAYS}-day review time`};
  return once(`the store still has ${s.published || 'nothing'}, ${REVIEW_DAYS} days after ${ours}'s stable: ${verdict.why}`);
}

// A tag that names this version's step, created once (422 = it exists: the step was done). -> true when this call made it.
async function claim(name, version, {repo, token, sha, fetch = globalThis.fetch}) {
  const res = await fetch(`https://api.github.com/repos/${repo}/git/refs`, {method: 'POST', headers: {Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json'},
    body: JSON.stringify({ref: `refs/tags/cws-watch-${name}-${version}`, sha})});
  if (res.status === 201) return true;
  if (res.status === 422) return false;
  throw new Error(`the ${name} tag for ${version} could not be written: HTTP ${res.status}`);
}
const claimed = async (name, version, {repo, token, fetch = globalThis.fetch}) => (await fetch(`https://api.github.com/repos/${repo}/git/ref/tags/cws-watch-${name}-${version}`, {headers: {Authorization: `Bearer ${token}`}})).status === 200;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = name => process.env[name] || (console.error(`${name} is not set`), process.exit(2));
  const repo = env('GITHUB_REPOSITORY'), token = env('GH_TOKEN'), tag = env('TAG'), stable = env('STABLE_REPO');
  const {build} = await import('./store-zip.mjs');
  const {version} = build(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cws-watch-')), 'x.zip'), {repo: stable});   // the version that stable ships (desktop/scripts/extension-stamp.mjs)
  const res = await fetch(`${API}/v2/publishers/${env('CWS_PUBLISHER_ID')}/items/${env('CWS_ITEM_ID')}:fetchStatus`, {headers: {Authorization: `Bearer ${env('CWS_TOKEN')}`}});
  if (!res.ok) { console.error(`Chrome Web Store fetchStatus: HTTP ${res.status}`); process.exit(1); }
  const gh = {repo, token};
  const verdict = watchVerdict(await res.json(), version, {resubmitted: await claimed('resubmitted', version, gh), alerted: await claimed('alerted', version, gh),
    stableForMs: Date.now() - Date.parse(process.env.PROMOTED_AT || '') || 0});
  const sha = execFileSync('git', ['-C', stable, 'rev-parse', 'HEAD'], {encoding: 'utf8'}).trim();
  let act = verdict.act;
  if (act !== 'none' && !(await claim(act === 'resubmit' ? 'resubmitted' : 'alerted', version, {...gh, sha}))) act = 'none';   // another run took this step first
  if (act === 'resubmit') execFileSync('gh', ['workflow', 'run', 'extension-store-publish.yml', '-R', repo, '--ref', 'main', '-f', `tag=${tag}`], {stdio: 'inherit'});
  console.log(`${tag} (extension ${version}): ${act}: ${verdict.why}`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `act=${act}\nwhy=${verdict.why.replace(/\n/g, ' ')}\nversion=${version}\n`);
}
