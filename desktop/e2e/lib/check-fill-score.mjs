// How check:fill scores one replayed case like the form benchmark (right / wrong / empty / not reached) and compares a run with main's stored numbers. Pure; guard: e2e/test/check-fill.test.mjs.
// Why (27 Oct 2026, owner): "We fixed the form filling hundreds of times and it's still regressing": a session needs one pass/fail line before any PR, not a CI wait.
// Job: keep the scorecard

export const BUCKETS = ['right', 'wrong', 'empty', 'not reached'];
// A check kind that names a box left unfilled, a wrong value, or a page the fill never got to; first match in this order wins (a wrong value is worse than an empty box).
const WRONG = /^(valueIs|notTold|notJudged|notPending|traced|notTraced|truth|truthful|atMost|maxTabs|maxNewTabs|agreement|false)/;
const EMPTY = /^(filled|kept|attached|pressed|chosen|valueHas|present|gone|empty|pending|panelHas)/;
const NOT_REACHED = /^(error|isolation|asked|judged|told|stuck|ending|onTop)/;

/** One case's result ({ok, failures}) -> its bucket. A missing result (the browser died) is not reached. */
export function bucketOf(result) {
  if (!result) return 'not reached';
  if (result.ok) return 'right';
  const kinds = (result.failures || []).map(line => line.split(/[:\s]/)[0]);
  if (kinds.some(kind => WRONG.test(kind))) return 'wrong';
  if (kinds.some(kind => NOT_REACHED.test(kind) && !EMPTY.test(kind))) return 'not reached';
  if (kinds.some(kind => EMPTY.test(kind))) return 'empty';
  return 'wrong';
}

/** verdicts [{name, bucket}] -> {total, right, wrong, empty, 'not reached', cases: {name: bucket}} */
export function summarize(verdicts) {
  const out = {total: verdicts.length, right: 0, wrong: 0, empty: 0, 'not reached': 0, cases: {}};
  for (const one of verdicts) { out[one.bucket]++; out.cases[one.name] = one.bucket; }
  return out;
}

/** now against main's stored numbers, over the cases this run has (a quick run is a part of the stored whole): red when a case main had right is not right. -> {red, main: main's counts over those cases}. A case main never saw is only counted. */
export function compare(base, now) {
  const main = {right: 0, wrong: 0, empty: 0, 'not reached': 0};
  for (const name of Object.keys(now.cases)) if (base.cases[name]) main[base.cases[name]]++;
  const red = Object.entries(now.cases).filter(([name, bucket]) => base.cases[name] === 'right' && bucket !== 'right').map(([name, bucket]) => `${name} (${bucket})`);
  return {red, main};
}

/** A run whose harness replayed nothing (no result, or every case stopped at an error or isolation line) is not a finding about the filler: check:fill fails it as a harness error. */
export const replayedNothing = (results, verdicts) => !results.length || verdicts.every(one => one.bucket === 'not reached' && one.failures.some(line => /^(error|isolation)/.test(line)));

/**
 * The cases a retired browser never ran ("not run: browser retired after …") have no verdict, so they run once more in a fresh browser. `replay(items)` -> their results in
 * the same order. -> `results` with theirs replaced; one the second browser also never ran stays "not run" (a second fatal case is a real red). Never throws: a second
 * browser that fails (to start, or at all) leaves the first results, and each case it never ran says why in its own failures (Gitar on #4142, reopened as #4148).
 * Why (14 Nov 2026, main red at 691d7224, runs 43527732560 and 43530467683): one case's failed panel press retired the shared browser and the 56 cases still queued were
 * counted wrong (81/140, main 137/140) though none of them ran; the alone re-run (at most 6) could not reach them.
 */
export async function runUnrun(items, results, replay) {
  const unrun = items.map((_, i) => i).filter(i => results[i]?.retired);
  if (!unrun.length) return results;
  const out = [...results];
  let again;
  try { again = await replay(unrun.map(i => items[i])); }
  catch (error) {
    const why = `second browser failed: ${String(error?.message || error).replace(/\s+/g, ' ').slice(0, 160)}`;
    for (const i of unrun) out[i] = {...results[i], failures: [...results[i].failures, why]};
    return out;
  }
  unrun.forEach((i, k) => { if (again[k]) out[i] = again[k]; });
  return out;
}

const FAILED_ALONE_MAX = 6, RERUN_MAX = 20;
/**
 * The failed cases main had right, each run once more alone: one that passes alone is flaky and counts as passed. Stops when FAILED_ALONE_MAX cases failed alone too (a broad break is red
 * already, and dozens of re-runs take minutes), or after RERUN_MAX re-runs. `replay(item)` -> its result or undefined. -> {results, flaky, notAlone: the failed cases left without a run alone}.
 * Why (14 Dec 2026, main red at 2c22aeac, run 49377478299): the old cap counted every re-run, so on a slow runner 6 flaky cases that passed alone used it up, and the 2 after them were
 * called regressions without their own run. A pass alone says nothing of a broad break, so only a failure alone counts.
 */
export async function rerunAlone(items, results, {wasRight, replay}) {
  const out = [...results], flaky = [], notAlone = [];
  let failedAlone = 0, runs = 0;
  for (const [i, one] of items.entries()) {
    if (out[i]?.ok || !wasRight(one.name)) continue;
    if (failedAlone >= FAILED_ALONE_MAX || runs >= RERUN_MAX) { notAlone.push(one.name); continue; }
    runs += 1;
    const again = await replay(one);
    if (again?.ok) { flaky.push(one.name); out[i] = again; } else failedAlone += 1;
  }
  return {results: out, flaky, notAlone};
}
