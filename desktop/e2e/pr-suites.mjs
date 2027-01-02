// Which e2e suites a PR runs (lib/pr-suites.mjs): the table of suites that quote UI text it removes, and with --plan the suites main-steps.yml starts after a merge (pr-suites.yml, which ran them on every PR, is gone since 1 Nov 2026). Exits 0 (the e2e run decides), except --changed-steps (the PR check, pr-e2e-steps.yml), which exits 1 when it cannot read the diff: it fails closed, never as "no step changed".
// Job: pick the suites
//   node pr-suites.mjs --base origin/main          the table
//   node pr-suites.mjs --base origin/main --plan   also: `suites=a,b` and `steps={suite: [step names]}` for the run (workflow pr-suites.yml with --pull-request: no step names, every suite whole;
//                                                  main-steps.yml after a merge: the picked steps). Optional --catches <file>: public {suite: count} snapshot. Needs the staged app files and installs, like e2e.yml's plan
//   node pr-suites.mjs --base origin/main --plan --changed-steps   the PR check (pr-e2e-steps.yml): `suites=` and `steps=` hold the steps the after-merge plan of this diff runs plus the steps it adds or edits, on Linux, at most lib/pr-affected.mjs PR_STEP_CAP; both empty when none
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {isAppFile, removedStrings, suitesExpecting, report, planPrSuites, stepCalls, stepLists, stepsQuoting, windowsSmoke, windowsCiText, WINDOWS_SMOKE, rehomeQuotes, pointedWithMap, deferredLines} from './lib/pr-suites.mjs';
import {ownSteps, pickChangedSteps} from './lib/own-steps.mjs';
import {affectedPlan, goneNames, prLinux, removedStepNames} from './lib/pr-affected.mjs';
import {suitePartsFor, suitesFor} from './lib/plan.mjs';
import {suitesUsing, watchesWithImports} from './lib/import-graph.mjs';
import {suitesReading} from './lib/page-reach.mjs';
import {hunksFromDiff, mapShas, stepNamesFor, steplessSuites, stepsCovering, stillWholeBy, storeFor, watchedFiles} from './lib/coverage-pick.mjs';
import {STORES, WHY, whyLines} from './lib/pick-why.mjs';
import {isDataFile, READER_DIRS, readHunks} from './lib/data-reads.mjs';
import os from 'node:os';

const here = path.dirname(fileURLToPath(import.meta.url));
const hasBase = process.argv.includes('--base');
const base = hasBase ? process.argv[process.argv.indexOf('--base') + 1] : 'origin/main';
const git = args => execFileSync('git', args, {cwd: here, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024});
// The code → suite map (gate G1b): --map <file>, else the newest `e2e-coverage-map` artifact (e2e.yml's coverage-map job after a scheduled main run). None yet: {}.
function loadMap() {
  const file = process.argv.includes('--map') ? process.argv[process.argv.indexOf('--map') + 1] : '';
  try {
    if (file) return JSON.parse(fs.readFileSync(file, 'utf8'));
    const repo = process.env.GITHUB_REPOSITORY;
    if (!repo) return {};
    const run = execFileSync('gh', ['api', `repos/${repo}/actions/artifacts?name=e2e-coverage-map&per_page=1`, '--jq', '.artifacts[0].workflow_run.id // ""'], {encoding: 'utf8'}).trim();
    if (!run) return {};
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-coverage-'));
    execFileSync('gh', ['run', 'download', run, '-R', repo, '-n', 'e2e-coverage-map', '-D', dir], {stdio: 'ignore'});
    return JSON.parse(fs.readFileSync(path.join(dir, 'coverage-map.json'), 'utf8'));
  } catch (error) { console.log(`pr-suites: no coverage map (${error.message.split('\n')[0]}): the other picks only`); return {}; }
}
// A changed data file (docs, config, JSON the app reads by path) counts as the lines that read it, in the commit a suite was recorded on: {dataFile: {reader: ranges}}
// (lib/data-reads.mjs). Why (2 Nov 2026, betas 16 and 17): #2926 changed docs/notion-profile-template.md, which strategy.js:92 reads for the wizard's AI ask, and no step ran.
function dataHunks(sha, dataFiles) {
  const out = {};
  for (const file of dataFiles) {
    let found = '';
    try { found = git(['-C', '../..', 'grep', '-n', '-F', '-e', path.posix.basename(file), sha, '--', ...READER_DIRS]); }
    catch (error) { if (error.status !== 1) throw error; }   // git grep exits 1 when no line names the file
    out[file] = readHunks(found, file);
  }
  return out;
}
// The suites and STEPS whose recorded lines this PR changes: the diff from each suite's recorded commit to the PR's head, for the files the PR changes (a superset when
// main moved on). byFile retains every file that reached each suite for watched-part selection. -> {map, picked: {suite: {steps, setup, whole, reason}}} (lib/coverage-pick.mjs stepsCovering).
function covered(changedFiles, watched = {}, reads = {}) {
  const map = loadMap(), bySha = {}, readsBySha = {}, data = changedFiles.filter(isDataFile);
  if (!changedFiles.length) return {map, picked: {}, byFile: {}};   // `git diff <sha> HEAD --` with no path would diff the whole repo since the map's commit
  for (const sha of mapShas(map)) {
    try {
      bySha[sha] = hunksFromDiff(git(['-C', '../..', 'diff', '-U0', sha, 'HEAD', '--', ...changedFiles]));
      readsBySha[sha] = dataHunks(sha, data);
      for (const byReader of Object.values(readsBySha[sha])) for (const [reader, ranges] of Object.entries(byReader)) (bySha[sha][reader] ||= []).push(...ranges);
    } catch { /* commit not here: that suite is not picked by lines */ }
  }
  const byFile = Object.fromEntries(changedFiles.map(file => {
    const only = Object.fromEntries(Object.entries(bySha).map(([sha, hunks]) => [sha, readsBySha[sha]?.[file] || {[file]: hunks[file] || []}]));
    return [file, Object.keys(stepsCovering(map, only, {watched, reads}))];
  }));
  return {map, picked: stepsCovering(map, bySha, {watched, reads}), byFile};
}
// The after-merge plan of this diff (main-steps.yml; the PR check takes it too, lib/pr-affected.mjs): every pick rule, nothing printed but the coverage table.
// -> {facts, linux, map, plan, steps, stores, dropped, picked, pointedBy, hits, quoting, own, why, reasons, stepCount, whole, selectedParts}
async function mergePlan({changedFiles, strings, sources, catches, renamed}) {
  (await import('./lib/ensure-staged.mjs')).ensureStaged(path.resolve(here, '..'));   // the suites imported below need desktop/shared/, which a PR job never staged (test/ensure-staged.test.mjs)
  const {suiteFacts} = await import('./plan-run.mjs');
  const facts = await suiteFacts();
  const linux = {};
  for (const suite of facts.all) linux[suite] = (await facts.os(suite)) === 'ubuntu-24.04';   // unchanged: the after-merge plan's own OS read (the PR check asks prLinux below)
  // A suite's own watched files (exact paths, not folders) are never shared code for it: quality runs for a score.py line (lib/coverage-pick.mjs stepsCovering).
  // The suites that read a changed page (their source quotes an element it draws) keep a line most suites ran: lib/page-reach.mjs (#2694's Focus row ran no `focus` step).
  const appTexts = Object.fromEntries(changedFiles.filter(file => /^desktop\/(renderer|lib)\//.test(file) && fs.existsSync(path.resolve(here, '../..', file))).map(file => [file, fs.readFileSync(path.resolve(here, '../..', file), 'utf8')]));
  const {map, picked: all, byFile} = covered(changedFiles, watchedFiles(facts.watches, facts.judges), suitesReading(appTexts, sources, suitesUsing(here)));
  const picked = Object.fromEntries(Object.entries(all).filter(([suite]) => facts.all.includes(suite)));   // a suite removed since the map was made: gone
  const covering = Object.fromEntries(Object.entries(picked).map(([suite, p]) => [suite, p.reason]));
  // A suite a changed file points at runs whole, unless the step map recorded that file for it (a watched src/ Python file): then its lines pick the steps.
  const pointing = {...facts, watches: watchesWithImports(facts.watches), uses: suitesUsing(here)};
  // A changed file of steps (a suite, or a helper holding `ctx.run` steps: lib/apply-journeys.mjs) runs the steps the change touches, in each suite that runs them
  // (owner, 26 Oct 2026: "a change to a suite runs that suite's affected steps (apply/applyflows included)"); a file several suites share goes by each suite's
  // `ownsStep` (applyflows runs apply.mjs's 'flows' steps). A change outside a named step, or any other file (a plain helper, the extension, a watched file the map
  // has not seen), runs its suites whole.
  const stepDiff = git(['diff', '-U0', `${base}...HEAD`, '--', 'suites/', 'lib/']), users = suitesUsing(here);
  const {own, direct, byStep} = await ownSteps({changedFiles, diff: stepDiff, sources, users, all: facts.all, map, ownsStepOf: async suite => (await import(`./suites/${suite}.mjs`)).ownsStep});   // lib/own-steps.mjs
  const exactWatches = {...pointing, watches: Object.fromEntries(Object.entries(pointing.watches).map(([suite, paths]) => [suite, paths.filter(path => !path.endsWith('/'))]))};
  const pointsAt = file => pointedWithMap(file, suitesFor([file], facts.all, pointing), suitesFor([file], facts.all, exactWatches), map);   // lib/pr-suites.mjs
  const pointedBy = stillWholeBy(changedFiles.filter(file => !byStep.has(file)), pointsAt, map), pointedElse = Object.keys(pointedBy);
  // Removed text → the steps that quote it, each in the suite that runs it (rehomeQuotes: #2137's channels step was picked in activityfailures).
  const {hits, quoting} = rehomeQuotes(suitesExpecting(strings, sources), stepsQuoting(suitesExpecting(strings, sources), sources), map);
  const pointed = [...new Set([...pointedElse, ...Object.keys(own)])];
  const pullRequest = process.argv.includes('--pull-request');   // pr-suites.yml; main-steps.yml (after a merge) leaves it out
  // Why (2026-10-28, owner; verdict #2376; updated 30 Oct 2026): --base always supplies lanes, even without --pull-request, so a PR cannot exempt itself.
  let lanes = {};
  try {
    lanes = JSON.parse(hasBase ? git(['show', `${base}:desktop/e2e/lanes.json`]) : fs.readFileSync(path.join(here, 'lanes.json'), 'utf8'));
    if (!lanes?.suites || typeof lanes.suites !== 'object' || Array.isArray(lanes.suites)) throw new Error('not a registry');
  } catch { lanes = {}; console.log('pr-suites: lane registry not read; every reached suite remains backbone'); }
  const plan = planPrSuites({pointed, hits, covering, direct: [...direct], catches, lanes, linux: suite => linux[suite], cadence: facts.cadence, pullRequest});
  // Steps per suite after a merge; a pull request runs each suite whole (lib/pr-suites.mjs stepLists).
  const steps = stepLists({suites: plan.suites, pullRequest, pointedElse, quoting, picked, byLines: stepNamesFor(picked), own});
  for (const [suite, names] of Object.entries(goneNames(steps, Object.values(sources), renamed))) {
    console.log(`pr-suites: ${suite} runs whole: no step is named ${names.map(name => `"${name}"`).join(', ')} any more (renamed since the coverage map was recorded)`);
    delete steps[suite];
  }
  // The store each suite's picked steps run on: the one they were recorded on (lib/coverage-pick.mjs storeFor; #2156's settings and strategy picked steps that exist
  // only on the Notion stand-in, failed "not found" on SQLite and ran whole again). A step no store of the run has is named and left out.
  const stores = {}, dropped = {};
  for (const suite of Object.keys(steps)) {
    if (!map.suites?.[suite]?.stores) continue;
    const chosen = storeFor(map.suites[suite], steps[suite]);
    if (!chosen.steps.length) { dropped[suite] = chosen.dropped; delete steps[suite]; continue; }   // every picked step is the Notion path's (stand-in only): named, and the suite runs whole on this Mac's store
    stores[suite] = chosen.store; steps[suite] = chosen.steps;
    if (chosen.dropped.length) dropped[suite] = chosen.dropped;
  }
  const why = Object.entries(picked).map(([suite, p]) => `| \`${suite}\` | ${plan.deferred.includes(suite) ? 'run after merge' : !plan.suites.includes(suite) ? 'not in this PR run' : steps[suite] ? steps[suite].map(name => `"${name}"`).join(', ') : 'whole suite'} | ${p.reason} |`).join('\n');
  const stepCount = Object.values(steps).reduce((sum, names) => sum + names.length, 0), whole = plan.suites.filter(suite => !steps[suite]);
  const reasons = [...whyLines({suites: plan.suites, steps, stores, dropped, picked, pointedBy, hits, quoting, own}),
    ...deferredLines({left: plan.deferred, picked, pointedBy, hits, quoting, own})];
  const selectedParts = Object.fromEntries(Object.entries(facts.parts || {}).map(([suite, parts]) => [suite, suitePartsFor(changedFiles, watchesWithImports(parts), changedFiles.filter(file => pointsAt(file).includes(suite) || byFile[file]?.includes(suite) || (hits[suite] && isAppFile(file))))]));
  return {facts, linux, map, plan, steps, stores, dropped, picked, pointedBy, hits, quoting, own, why, reasons, stepCount, whole, selectedParts};
}
// Why (code review, 10 Nov 2026): a suite whose steps come from helpers has no literal count; costing it 1 would always fit the cap, so it counts as a large one (apply's 25).
const UNKNOWN_STEPS = 25;
// A whole suite's step count for the PR cap: its steps in the coverage map, else the literal steps of its own file.
const stepTotal = (map, sources, suite) => Object.keys(map.suites?.[suite]?.steps || {}).filter(name => !name.startsWith('(')).length || stepCalls(sources[`suites/${suite}.mjs`] || '').length || UNKNOWN_STEPS;
// (suite, names) -> the words of the steps the runner adds before them (each suite's `stepNeeds`, lib/runner.mjs wantedWords), for the plan's log and its cap.
async function needsReader(suites) {
  const {wantedWords} = await import('./lib/runner.mjs');
  const needs = Object.fromEntries(await Promise.all([...new Set(suites)].map(async suite => [suite, (await import(`./suites/${suite}.mjs`)).stepNeeds || {}])));
  return (suite, names) => wantedWords(names, needs[suite] || {});
}
// The step names this diff renames or removes: in a changed step file at the merge base, in no step file now (lib/pr-affected.mjs removedStepNames).
function renamedSteps(changedFiles, sources) {
  const at = git(['merge-base', base, 'HEAD']).trim(), before = [];
  for (const file of changedFiles.filter(name => /^desktop\/e2e\/(suites|lib)\/[^/]+\.mjs$/.test(name))) {
    try { git(['cat-file', '-e', `${at}:${file}`]); } catch { continue; }   // Why (code review of #pe, 10 Nov 2026): a file this PR adds has no steps before it; asked by exit status, never by git's wording
    before.push(...stepCalls(git(['show', `${at}:${file}`])).map(call => call.name));
  }
  return removedStepNames(before, Object.values(sources).flatMap(text => stepCalls(text).map(call => call.name)));
}
try {
  // --catches is opt-in local JSON {suite: count}; no private scorecard reads or invented counts.
  const catches = process.argv.includes('--catches') ? JSON.parse(fs.readFileSync(process.argv[process.argv.indexOf('--catches') + 1], 'utf8')) : {};
  const changedFiles = git(['diff', '--name-only', `${base}...HEAD`]).split('\n').filter(Boolean);
  const strings = removedStrings(git(['diff', '-U0', `${base}...HEAD`, '--', '../']));
  const sources = {};
  for (const dir of ['suites', 'lib']) for (const name of fs.readdirSync(path.join(here, dir))) if (name.endsWith('.mjs')) sources[`${dir}/${name}`] = fs.readFileSync(path.join(here, dir, name), 'utf8');
  const out = report({strings, hits: suitesExpecting(strings, sources), changedFiles, sources});
  console.log(out.text);
  if (process.argv.includes('--changed-steps')) {
    // The PR check (pr-e2e-steps.yml): the steps the after-merge plan of this diff runs, on Linux, at most PR_STEP_CAP (owner, 10 Nov 2026: "Yes, affected steps only (Recommended)"),
    // plus the steps it adds or edits (owner, 2 Nov 2026: "A PR adding a new e2e or modifying the e2e.. should have it as a PR CI check"). lib/pr-affected.mjs
    const renamed = renamedSteps(changedFiles, sources), full = await mergePlan({changedFiles, strings, sources, catches, renamed}), {facts, map} = full, linux = await prLinux(facts);
    const stepDiff = git(['diff', '-U0', `${base}...HEAD`, '--', 'suites/', 'lib/']);
    const changed = await pickChangedSteps({changedFiles, diff: stepDiff, sources, users: suitesUsing(here), facts: {all: facts.all, cadence: facts.cadence, linux: suite => linux[suite]}, map, ownsStepOf: async suite => (await import(`./suites/${suite}.mjs`)).ownsStep});
    const pr = affectedPlan({full: {...full.plan, steps: full.steps, stores: full.stores, reasons: full.reasons, parts: full.selectedParts}, changed, linux: suite => linux[suite], cadence: facts.cadence,
      stepTotal: suite => stepTotal(map, sources, suite), needsOf: await needsReader([...full.plan.suites, ...changed.suites]), renamed});
    const summary = `### E2E steps this PR's files reach\n${pr.lines.slice(0, 200).map(line => `- ${line}`).join('\n')}\n`;
    console.log(`\n${summary}`);
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
    const suites = pr.suites.join(','), stepsOut = pr.none ? '' : JSON.stringify(pr.steps);
    console.log(`suites=${suites}\nsteps=${stepsOut}`);
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `suites=${suites}\nsteps=${stepsOut}\n`);
  } else if (process.argv.includes('--plan')) {
    const {map, plan, steps, stores, why, reasons, stepCount, whole, selectedParts} = await mergePlan({changedFiles, strings, sources, catches});
    if (why) console.log(`\n### Steps that run the lines this PR changes (coverage map)\n\n| Suite | Steps | Why |\n|---|---|---|\n${why}\n`);
    console.log(`\n### Why each one runs (suite [store] · step ← the changed line that reached it)\n${reasons.join('\n')}\n`);
    console.log(`Precise: ${plan.suites.length} suite(s); ${stepCount} picked step(s) in ${Object.keys(steps).length}, ${whole.length} whole (${whole.join(', ') || 'none'})`);
    const stepless = steplessSuites(map);
    if (stepless.length) console.log(`Map: ${stepless.length} of ${Object.keys(map.suites).length} suites have no steps yet (${[...new Set(stepless.map(entry => `${entry.sha} ${entry.at}`))].join('; ')}): a line they ran picks them whole until a whole run of each records its steps`);
    const stepsOut = JSON.stringify({...steps, '(parts)': selectedParts, ...(Object.keys(stores).length ? {[STORES]: stores} : {}), [WHY]: reasons});   // metadata keys no suite has: e2e.yml reads steps by suite name
    console.log(`suites=${plan.suites.join(',')}\nleft=${plan.left.join(',')}\nsteps=${stepsOut}`);
    const ciText = windowsCiText(file => { try { return fs.readFileSync(path.join(here, '..', '..', file), 'utf8'); } catch { return null; } });
    const windows = windowsSmoke(changedFiles, ciText) ? JSON.stringify(WINDOWS_SMOKE.steps) : '';
    if (windows) console.log(`\nWindows: ${WINDOWS_SMOKE.suite} · ${WINDOWS_SMOKE.steps.join(', ')} (this PR changes CI plumbing or shell)`);
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `suites=${plan.suites.join(',')}\nleft=${plan.left.join(',')}\nsteps=${stepsOut}\nwindows=${windows}\n`);
  }
} catch (error) {
  console.log(`pr-suites: could not read the diff (${error.message.split('\n')[0]}); nothing reported`);
  // Why (2 Nov 2026, Gitar on #2980): --changed-steps is a PR gate, so an error must never read as "no step changed" (pr-e2e-steps.yml would go green with no e2e run: #2954, #2963). Exit non-zero; the other modes keep the soft fallback.
  if (process.argv.includes('--changed-steps')) process.exitCode = 1;
}
