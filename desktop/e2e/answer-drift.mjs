// Sample stored prompts offline by default, or report a CI-only fresh subscription-model drift night.
// Job: serve stored answers
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildReport} from './lib/answer-drift.mjs';
import {requireOidc, runLive} from './lib/answer-drift-live.mjs';
import {finalizeNight} from './lib/answer-drift-rate.mjs';

function readHistory(file) {
  if (!file || !fs.existsSync(file)) return [];
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(data)) throw new Error('live history must be a newest-first array');
  return data;
}

// Why (17 Dec 2026, coordinator 27 after the 16 Dec red): GitHub starts this schedule up to 20 h late, so two runs can share one UTC day; one night spends all
// 24 drift calls (DAILY.drift), and the second run was refused after 1 call and turned red as "incomplete" with nothing broken.
const dayOf = date => date.toISOString().slice(0, 10);
const measuredOn = (history, day) => history.find(night => night.complete && night.day === day);

/** A night already measured today is not asked again: no broker call, a notice instead of a red. */
function skippedNight(done, day) {
  const line = `skipped: ${day} was already measured by run ${done.runId}; no broker call`;
  return {mode: 'live', day, complete: false, verdict: {state: 'skipped', line}, issue: null, notice: line, markdown: `# Stored AI answer drift — ${day}\n\n${line}\n`};
}

/** The lane's daily cap, spent by another run, while yesterday or today was measured: skipped, not red. An older last night stays red. */
function budgetSkip(report, history, now) {
  if (report.verdict?.state !== 'incomplete' || !/budget:daily/.test(report.incompleteReason || '')) return report;
  const days = [dayOf(now), dayOf(new Date(now.getTime() - 86400000))];
  const last = history.find(night => night.complete && days.includes(night.day));
  if (!last) return report;
  const line = `skipped: budget, the drift lane's calls for ${days[0]} were already spent by another run (${report.incompleteReason}); last complete night ${last.day}, run ${last.runId}`;
  return {...report, verdict: {...report.verdict, state: 'skipped', line}, notice: line, markdown: `# Stored AI answer drift — ${days[0]}\n\n${line}\n\n${report.markdown}`};
}

function parseOptions(args) {
  const result = {limit: 20, live: false, dry: false, out: 'ai-answer-drift'};
  const flags = {'--live': 'live', '--dry-run': 'dry'};
  const values = {'--limit': 'limit', '--history': 'historyFile', '--out': 'out'};
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (Object.hasOwn(flags, arg)) { result[flags[arg]] = true; continue; }
    if (!Object.hasOwn(values, arg)) throw new Error(`unsupported option: ${arg}`);
    const value = args[++index];
    if (!value || value.startsWith('--')) throw new Error(`${arg} needs a value`);
    result[values[arg]] = arg === '--limit' ? Number(value) : value;
  }
  return result;
}

/** Run the offline-default CLI or a CI/OIDC-only night; dependencies permit offline broker tests. */
export async function main(args = process.argv.slice(2), {env = process.env, ask, now = () => new Date()} = {}) {
  const {limit, live, dry, historyFile, out} = parseOptions(args);
  if (live && dry) throw new Error('choose --live or --dry-run');
  if (!live) {
    const history = historyFile ? JSON.parse(fs.readFileSync(historyFile, 'utf8')) : {};
    const report = await buildReport({limit, history});
    console.log(JSON.stringify(report, null, 2));
    return report;
  }
  requireOidc(env);
  const history = readHistory(historyFile), rotation = {}, at = now();
  const done = measuredOn(history, dayOf(at));
  if (done) return write(skippedNight(done, dayOf(at)), out);
  for (const night of [...history].reverse()) for (const row of night.observations) rotation[row.promptId || row.id] = {lastChecked: night.day};
  const liveReport = await runLive({env, ask, limit, history: rotation});
  const night = finalizeNight(liveReport, history, {runId: env.GITHUB_RUN_ID, day: dayOf(at)});
  const report = budgetSkip(night.report, history, at), next = night.history;
  write(report, out);
  if (historyFile) {
    fs.mkdirSync(path.dirname(historyFile), {recursive: true});
    fs.writeFileSync(historyFile, `${JSON.stringify(next, null, 2)}\n`);
  }
  return report;
}

function write(report, out) {
  fs.mkdirSync(out, {recursive: true});
  fs.writeFileSync(path.join(out, 'ai-answer-drift.json'), `${JSON.stringify(report, null, 2)}\n`);
  fs.writeFileSync(path.join(out, 'ai-answer-drift.md'), report.markdown);
  const escape = value => value.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  console.log(`::notice::${escape(report.notice)}`);
  return report;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(report => {
    // Why (30 Oct 2026, owner, JOB-45): only this standalone nightly check turns red; incomplete is never healthy, and warm-up only warns.
    if (['red', 'incomplete'].includes(report.verdict?.state)) process.exitCode = 1;
  }).catch(error => { console.error(error.message); process.exitCode = 1; });
}
