// The light triage read (#3519): load the page, read its controls, ask the page kind once (kept per page shape), report a verdict. Replaces the whole apply journey for a read tab.
// Why (7 Nov 2026, owner: "we don't need to go through normal flow of applying… Load the page and read form controls… a more simpler/faster flow specifically for form triaging", "for that it would be 5 seconds"):
// no Apply press, no 20 s watch for a missing form, no form judge (~49 s) and no answer plan (~15 s); one settle of at most 3 s. The judgment stays the AI's (askKind); the counts only AND with it (triage-verdict.js).
import {labelReaderIn, pageShape, pageSketchOf, wholePageSketchOf} from './page-reads.js';
import {questionsShown} from './judge-sketch.js';
import {pageStill} from './page-still.js';
import {STILL_MS, readWhileDrawing} from './ladder/still-drawing.js';
import {decide} from './log.js';
import {brokenOf, closedOf} from './ladder/site-broken.js';
import {verdictOf} from './triage-verdict.js';
import {checkLookAt} from './limit-look.js';
import {settings} from './flow.js';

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
// Nothing to read on the page yet: no heading, button, control or frame (the same rule by which the app does not ask its AI: desktop/lib/ladder/rung2-sketch.js askSketch "empty page").
const nothingDrawn = async tabId => { const page = await pageSketchOf(tabId); return !!page && ['headings', 'buttons', 'controls', 'frames'].every(part => !page[part]?.length); };
const DRAW_MS = 10000;   // how long one look waits in all for pages with nothing on them (before and after its Apply press together); under the app's 30 s of silence (desktop/lib/triage-reader.js SILENT_MS)
/** Waits while nothing at all is drawn, until the page changes and is still again, for at most the look's `left.ms`, which it uses up. -> {waited, blank}. No AI is asked meanwhile. */
async function untilDrawn(tabId, {blank, still, now, left}) {
  let empty = await blank(tabId), waited = false;
  while (empty && left.ms > 0) {
    const from = now();
    waited = true;
    await still(tabId, {...STILL_MS, maxMs: Math.min(STILL_MS.maxMs, left.ms)});
    left.ms -= now() - from;
    empty = await blank(tabId);
  }
  return {waited, blank: empty};
}
const noControls = counts => ['fields', 'textareas', 'files', 'anyFiles', 'passwords', 'choices'].every(part => !counts[part]);

// One page judged: {counts, kind, verdict}, or {end}: the look is over with that report (null: the tab moved on meanwhile).
async function judged(tab, {broken, askKind, gone, ...page}) {
  let counts = await countsOf(tab.id, page);
  if (!counts || broken(counts)) return {end: notAForm(counts)};
  // Why (18 + 19 Dec 2026, owner's app.log): a EURES posting that draws itself by script was judged half a second after its load, 4 of 4 times, with nothing on it yet, and the job said "Couldn't read".
  if (noControls(counts)) {
    const drawn = await untilDrawn(tab.id, page);
    if (gone()) return {end: null};
    if (drawn.blank) return {end: {unreadable: true, why: 'blank'}};
    if (drawn.waited) counts = (await countsOf(tab.id, page)) || counts;
    if (broken(counts)) return {end: notAForm(counts)};
  }
  const first = await askKind(tab);
  // Its header came first and the AI says the rest is still being drawn: read again as the fill does (ladder/still-drawing.js).
  const kind = await readWhileDrawing(first, {again: () => askKind(tab, {fresh: true}), still: () => page.still(tab.id, STILL_MS), log: decide, host: hostOf(tab.url)});
  if (gone()) return {end: null};
  if (kind !== first) counts = (await countsOf(tab.id, page)) || counts;
  return closedOf(kind, counts) ? {end: {...GONE_POSTING}} : {counts, kind, verdict: verdictOf(kind, counts)};
}

/**
 * What the read tab shows, for the app: {look, simple, why}, {unreadable: true, why} (`posting_gone`: the site answered 404 or 410, named in `answered`, or the AI calls the page closed; `blank`: nothing was drawn on it in DRAW_MS), or null when this look must not report (the tab moved on: the page it moved to is read by its own look).
 * `step` is the flow's step ({tab, gen, flow}); the page-kind ask is the flow's own askKind. A posting whose application is a form behind its Apply button gets that button pressed once (owner, 7 Nov 2026: "Press Apply
 * once, then read", because most of his jobs open a posting first); nothing else is pressed, filled or typed. `parts` = {prepare, press, told} (the flow's preparePage and pressPosting, passed in by fill-flow.js: importing them here would make a cycle through account-step.js; `told(step)` tells the app the read's step, false when the app gave the read up) and, in a test, {shape, blank, still, now, wait}.
 */
export async function lookAtForm(step, parts = {}) {
  const {tab} = step, {askKind, late} = step.flow;
  const {prepare, press, leftFrame = async () => false, told = () => {}, shape = pageShape, blank = nothingDrawn, still = pageStill, now = Date.now, wait = ms => new Promise(resolve => setTimeout(resolve, ms))} = parts;
  const gone = what => late(tab, step.gen, what);
  await prepare(step);   // a cookie popup closed and collapsed sections opened, as a person would, before the controls are counted
  const left = {ms: DRAW_MS};
  const judge = (broken, name) => judged(tab, {shape, blank, still, now, wait, left, askKind, broken, gone: () => gone(name)});
  let seen = await judge(brokenOf, 'triage page kind');
  if ('end' in seen) return seen.end;
  if (seen.verdict.why === 'no form' && await leftFrame({...step, host: hostOf(tab.url)})) return null;   // Apply led off the posting: its form frame gets its own look (fill-flow-steps.js openLeftFrame)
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
  const asked = await requiredQuestions(step.tab.id, parts);
  if (gone('triage questions read')) return null;   // the tab moved on while its labels were read: the page it moved to has its own look
  const {limited = async () => false, checkLook = async tab => checkLookAt(tab, await settings())} = parts;
  const check = await limited() ? await checkLook(step.tab).catch(() => 'unsure') : '';   // a job a captcha limited: is there still a check?
  if (gone('triage check look')) return null;
  return {look, simple, why, ...(check ? {checkLook: check} : {}), questions: asked?.questions ?? null, ...(asked?.picks.length ? {picks: asked.picks} : {}), ...(asked?.consentControls ? {consentControls: asked.consentControls} : {})};
}

// Question types a saved fact or answer can settle: a box to type or choose in. A radio or checkbox names its OPTION ("Yes", "I agree"), not the question: those, the button menus and the Yes/No pairs come from the page's own reader (page/asked-fields.js questions).
const TYPED = new Set(['text', 'email', 'tel', 'url', 'number', 'date', 'textarea', 'select']);
const MAX_QUESTIONS = 30;

const keyed = label => label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// The same question read twice: the same words, or one a longer reading of the other (the sketch cuts a label at 80 characters; a tail such as "(required)").
const sameQuestion = (one, other) => { const [a, b] = [keyed(one), keyed(other)].sort((x, y) => x.length - y.length); return a === b || (a.length >= 8 && b.startsWith(a)); };

/**
 * The form's required questions, for the app's one match against saved details (L2b, owner 7 Nov 2026: "can apply automatically" or "needs your details: ..."). Read only, never the value of a box.
 * Takes the tab id and, in a test, {sketch, labels, shown}. Returns {questions, picks, consentControls}; the latter two list the labels of choice controls and controls covered by the consent setting, respectively. Returns null when the page cannot be read.
 */
export async function requiredQuestions(tabId, {sketch = wholePageSketchOf, labels = labelReaderIn, shown = questionsShown} = {}) {
  let page = null, more = null;
  try { await labels(tabId); page = await sketch(tabId); more = page && await shown(tabId); } catch { return null; }   // null: the page refused this read; the form is still simple but its answers were not read, and the app says so (never a guess)
  if (!page || !Array.isArray(more)) return null;
  const typed = (page.controls || []).filter(control => control.required === true && TYPED.has(control.type)).map(control => ({label: String(control.label || '').trim(), pick: control.type === 'select'}));
  const rows = [];
  for (const {label, pick, consentControl} of [...typed, ...more]) {
    if (!label) continue;
    const known = rows.find(row => sameQuestion(row.label, label));
    const consent = consentControl === true ? {label, pick: pick === true} : null;
    if (!known) rows.push({label, pick: pick === true, consent});
    else {
      known.pick ||= pick === true;
      if (consent) known.consent = consent;
      if (label.length > known.label.length) known.label = label;
    }
  }
  const kept = rows.slice(0, MAX_QUESTIONS);
  const consentControls = kept.filter(row => row.consent?.pick === row.pick && keyed(row.consent.label) === keyed(row.label) && row.label.length <= 120).map(row => row.label);
  return {questions: kept.map(row => row.label), picks: kept.filter(row => row.pick).map(row => row.label), ...(consentControls.length ? {consentControls} : {})};
}
