// The light triage read (#3519): load the page, read its controls, ask the page kind once (kept per page shape), report a verdict. Replaces the whole apply journey for a read tab.
// Why (7 Nov 2026, owner: "we don't need to go through normal flow of applying… Load the page and read form controls… a more simpler/faster flow specifically for form triaging", "for that it would be 5 seconds"):
// no Apply press, no 20 s watch for a missing form, no form judge (~49 s) and no answer plan (~15 s); one settle of at most 3 s. The judgment stays the AI's (askKind); the counts only AND with it (triage-verdict.js).
import {labelReaderIn, pageShape, pageSketchOf} from './page-reads.js';
import {pageStill} from './page-still.js';
import {brokenOf, closedOf} from './ladder/site-broken.js';
import {verdictOf} from './triage-verdict.js';

// Why (13 Dec 2026, live check): a posting answered with a 404 was reported as a page that could not be read, so the person was told "Couldn't read" and every later check opened it again.
const GONE_POSTING = {unreadable: true, why: 'posting_gone'};
// `answered`: the site's own 404 or 410. Why (13 Dec 2026): only that closes a job in the app; a page the AI calls closed may be read wrong.
const notAForm = counts => (brokenOf(counts) === 'gone' ? {...GONE_POSTING, answered: Number(counts.status)} : {unreadable: true, why: 'unreadable'});
const SETTLE_MS = 3000;   // the most a page that draws its form after the load is given (Why 2026-11-07, #3519: the old read waited up to 4 s here plus 20 s for a no-form page)

/** The counts of a page, looked at again while an empty page is still growing, for at most SETTLE_MS in all. Returns pageShape's counts or null when the page could not be read. */
const hostOf = url => { try { return new URL(url).hostname; } catch { return ''; } };
async function countsOf(tabId, {shape, still, now, wait}) {
  const from = now();
  let counts = await shape(tabId);
  for (let again = 0; !counts && again < 4; again++) { await wait(500); counts = await shape(tabId); }   // a page can refuse a read right after its load (the old readPage looked again for 4 s)
  while (counts && now() - from < SETTLE_MS && !counts.fields && !counts.textareas && !counts.files && !counts.anyFiles && !counts.passwords && !counts.choices) {
    await still(tabId, {maxMs: 1000});
    const next = await shape(tabId);
    if (!next) break;
    const growing = next.nodes !== counts.nodes;
    counts = next;
    if (!growing) break;
  }
  return counts;
}

const lookOf = (kind, counts) => ({role: kind?.role || '', fields: (counts.fields || 0) + (counts.textareas || 0), files: counts.files || 0, frames: counts.frames || 0});
// One page judged: {counts, kind, verdict}, or {end}: the look is over with that report (null: the tab moved on meanwhile).
async function judged(tab, {broken, askKind, gone, ...page}) {
  const counts = await countsOf(tab.id, page);
  if (!counts || broken(counts)) return {end: notAForm(counts)};
  const kind = await askKind(tab);
  if (gone()) return {end: null};
  return closedOf(kind, counts) ? {end: {...GONE_POSTING}} : {counts, kind, verdict: verdictOf(kind, counts)};
}

/**
 * What the read tab shows, for the app: {look, simple, why}, {unreadable: true, why} (`posting_gone`: the site answered 404 or 410, named in `answered`, or the AI calls the page closed), or null when this look must not report (the tab moved on: the page it moved to is read by its own look).
 * `step` is the flow's step ({tab, gen, flow}); the page-kind ask is the flow's own askKind. A posting whose application is a form behind its Apply button gets that button pressed once (owner, 7 Nov 2026: "Press Apply
 * once, then read", because most of his jobs open a posting first); nothing else is pressed, filled or typed. `parts` = {prepare, press, told} (the flow's preparePage and pressPosting, passed in by fill-flow.js: importing them here would make a cycle through account-step.js; `told(step)` tells the app the read's step, false when the app gave the read up) and, in a test, {shape, still, now, wait}.
 */
export async function lookAtForm(step, parts = {}) {
  const {tab} = step, {askKind, late} = step.flow;
  const {prepare, press, told = () => {}, shape = pageShape, still = pageStill, now = Date.now, wait = ms => new Promise(resolve => setTimeout(resolve, ms))} = parts;
  const gone = what => late(tab, step.gen, what);
  await prepare(step);   // a cookie popup closed and collapsed sections opened, as a person would, before the controls are counted
  const judge = (broken, name) => judged(tab, {shape, still, now, wait, askKind, broken, gone: () => gone(name)});
  let seen = await judge(brokenOf, 'triage page kind');
  if ('end' in seen) return seen.end;
  if (seen.verdict.why === 'posting') {
    Object.assign(step, {kind: seen.kind, role: seen.kind.role, counts: seen.counts, host: hostOf(tab.url)});
    if (await told('pressing') === false) return null;   // the app gave this read up: nothing is pressed for it (Why, 13 Dec 2026: an Apply button was pressed 4.5 s after the read had ended)
    if (!await press(step)) return null;   // false: the press moved the tab to another page, which gets its own look
    if (gone('triage apply press')) return null;
    if (step.kind.botCheck === true) return {look: lookOf(step.kind, seen.counts), ...verdictOf(step.kind, seen.counts)};   // the press ended at a check in front of the page (fill-flow-steps.js checkInFront): said as it is, not asked again
    if (step.pressed) {
      told('looking');   // the form Apply brought in this tab is read now (the app names it the landed page)
      seen = await judge(counts => brokenOf(counts) === 'gone', 'triage page kind after the press');   // the page the press brought: its kept answer is keyed by its own shape, so a form seen before costs nothing
      if ('end' in seen) return seen.end;
    }
    if (seen.verdict.why === 'posting') seen.verdict = {simple: false, why: 'no form'};   // pressed or not, no form came
  }
  const {kind, counts, verdict} = seen;
  const {simple, why} = verdict;
  const look = lookOf(kind, counts);
  return reportOf({look, simple, why}, step, parts);
}

/** The report for a finished verdict: unreadable for a form this read cannot see, the bare verdict for a page that is not a form to fill, and for a form (simple, or one that may need a check) also its required questions (null when the tab moved on meanwhile). */
async function reportOf({look, simple, why}, step, parts) {
  if (why === 'unknown' || why === 'frame') return {unreadable: true, why, look};   // a page whose form this read cannot see is "not checked", never a guess
  if (!simple && why !== 'check') return {look, simple, why};   // Why (14 Nov 2026, #4325): a form that may need a check still has its questions read, so the app can say which answers are missing
  const gone = what => step.flow.late(step.tab, step.gen, what);
  if (gone('triage questions')) return null;
  const questions = await requiredQuestions(step.tab.id, parts);
  if (gone('triage questions read')) return null;   // the tab moved on while its labels were read: the page it moved to has its own look
  return {look, simple, why, questions};
}

// Question types a saved fact or answer can settle: a box to type or choose in. A radio or checkbox names its OPTION ("Yes", "I agree"), not the question, so it is left out (known limit, stated in the PR).
const TYPED = new Set(['text', 'email', 'tel', 'url', 'number', 'date', 'textarea', 'select']);
const MAX_QUESTIONS = 30;

/**
 * The words of the form's required text questions, for the app's one match against saved details (L2b, owner 7 Nov 2026: "can apply automatically" or "needs your details: ..."). Read only, never the value of a box.
 * Takes the tab id and, in a test, {sketch, labels}. Returns an array of labels (empty when the form has none) or null when the page cannot be read (the app then says its answers were not checked).
 */
export async function requiredQuestions(tabId, {sketch = pageSketchOf, labels = labelReaderIn} = {}) {
  let page = null;
  try { await labels(tabId); page = await sketch(tabId); } catch { return null; }   // null: the page refused this read; the form is still simple but its answers were not read, and the app says so (never a guess)
  if (!page) return null;
  const words = (page?.controls || []).filter(control => control.required === true && TYPED.has(control.type)).map(control => String(control.label || '').trim()).filter(Boolean);
  return [...new Set(words)].slice(0, MAX_QUESTIONS);
}
