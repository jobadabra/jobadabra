// What tailoring the CV does to a job's score, as the ring, the rows and the Match tab show it (src/ai/score_evidence.py makes the numbers): points it can win back, or points it won.
// Why (owner, 12 Dec 2026: "the added scored with a different color... To hilight the gain in scoring/matching"): the gain is violet on the ring, never a second number. Pure; guarded by test/unit/renderer/score-gain.test.js.

/** The job's {possible, to} (before tailoring, or after one that won nothing), {gained, from} (after it), or null: nothing to gain, an old score, or a score made without a CV to look in. */
export function scoreGain(job) {
  const {reachable = null, before = null} = job?.fit_detail?.evidence || {};
  if (job?.fit == null || job.stale) return null;
  if (before != null && job.fit > before) return {gained: job.fit - before, from: before};
  return reachable != null && reachable > job.fit ? {possible: reachable - job.fit, to: reachable} : null;
}

/** The gain the ring and its pill show: as scoreGain, but an application already sent has nothing left to win, only what its tailored CV won. */
export function ringGain(job) {
  const gain = scoreGain(job);
  return gain?.possible && job.status === 'applied' ? null : gain;
}

/** A job whose CV was just tailored: marked so, with the score the tailored CV gives (lib/score-after-tailoring.js) when there is one. */
export function tailoredNow(job, result) {
  job.tailored = true;
  if (result?.score) Object.assign(job, {fit: result.score.fit, fit_detail: {...job.fit_detail, evidence: result.score.evidence}});
}

const ORDER = {experience: 0, nowhere: 1, cv_partly: 2, cv: 3}, WEIGHT = {core: 0, required: 1, nice: 2};
/** What the posting asks for, what the person can act on first (only in the Experience, then not found), the weightiest first in each. */
export const asked = job => [...(job?.fit_detail?.evidence?.requirements || [])].sort((a, b) => ORDER[a.shown_in] - ORDER[b.shown_in] || WEIGHT[a.weight] - WEIGHT[b.weight]);
