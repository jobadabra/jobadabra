// Ready to send's "Open in my browser" (private spec jobadabra-lab:docs/specs/2026-10-17-ready-to-send.md, PR 5b; owner 18 Oct 2026: carry the cookies, the normal fill takes over):
// the hand-off the night's server gave for one job (page address, its browser storage, a snapshot of the filled fields) waits here until the
// extension, in the tab the app opened for that job, asks for it once. Only that page's own site's cookies leave this module: the night's browser
// also holds other sites' cookies. Pure apart from the kept forms. Guard: test/unit/ready-fill/ready-handoff.test.js.
import {addressKey, formUrl} from './form-address.js';
import {sameQuestion} from './same-question.js';

const WAIT_MS = 10 * 60 * 1000;   // a hand-off nobody asked for in 10 minutes is dropped (the tab never opened)
// The night's own decisions for the page (owner, 18 Oct 2026: "It should be all cached, every read and filled, from the 1st millisecond"; sketch
// https://claude.ai/artifact/ABDhNT7fNFCD6PmEiSu2hd, option A): the page's role and the AI's answers, replayed for that page instead of judged again.
// Kept for the morning's visit (2 h), not taken once: the fill asks for them after the tab moved and loaded.
const NIGHT_MS = 2 * 60 * 60 * 1000;
// Why (#4905, 19 Dec 2026): kept by site and path, a form two jobs share gave the second job's tab the first one's cover letter, page and cookies. One entry is one job's: it is
// found by the job of the asking tab's session, never by the page alone. No job known: nothing (an empty field is better than another employer's letter).
const forms = new Map();           // the job's address -> {addresses, handoff (until taken), role, answers, at}
const MAX_ANSWERS = 200;
export const MAX_VALUE = 20000;   // Why (20 Dec 2026): at 2,000 a letter the person had edited came back cut, and both sides of the check before Submit were cut alike; no form's box takes more than this
const DRAFTS = new Set(['draft', 'outline']);   // page/fill-marks.js: what the AI wrote and the person has not read yet, finished or not; typed back, it is marked again
/** A question's words, for telling whether two wordings are the same one: no case, marks or punctuation. Pure. */
export const words = text => String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// Pure: what the hand-off's `night` may carry: a role word and answers with the question they were for (any other key is dropped).
export function nightOf(given) {
  const role = ['form', 'account', 'posting', 'other'].includes(given?.role) ? given.role : '';
  const answers = (Array.isArray(given?.answers) ? given.answers : []).filter(each => each?.field && each.answer && typeof each.answer === 'object' && each.answer.value !== '' && each.answer.value != null)
    .slice(0, MAX_ANSWERS).map(each => ({field: String(each.field).slice(0, 200), label: String(each.label || '').slice(0, 300), answer: each.answer}));
  return {role, answers};
}

const KINDS = ['text', 'choice', 'tick', 'file'], MAX_OPEN = 12;
const collapsed = (text, max) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
// Why (#5425): a bare "begins with" let a filled "Name" hide an open "Name of reference". The same words, or one text cut at a reader's limit that the other begins with (same-question.js).
const oneQuestion = (one, other) => sameQuestion(one, other) || sameQuestion(other, one);
// The one place of the page a question belongs to, by its words: the id an answer is kept and typed under (a radio group's name, else the field's id). '' when no place or more than one has
// these words: an answer given in the app would have nowhere to go, so that question waits for the page (lib/review.js noteServed).
function placesOf(fields) {
  const list = (Array.isArray(fields) ? fields : []).filter(each => each?.id || each?.name).map(each => ({field: String(each.type === 'radio' ? each.name : each.id || each.name).slice(0, 200), label: collapsed(each.label, 300)}));
  return label => {
    const found = new Set(list.filter(each => each.label && oneQuestion(each.label, label)).map(each => each.field));
    return found.size === 1 ? [...found][0] : '';
  };
}
/**
 * The required questions our server left open on a form it filled (the hand-off's `night.open`: [{label, kind, options}], the employer's own wording, never an answer), held to their fixed shape.
 * Why (24 Dec 2026, A333, seen live): such a form came back with a count only, so its row said Continue and nobody could answer the one question without opening the form again.
 * `fields`: the hand-off's own snapshot of the page; a question whose field holds a value there was answered after the fill ended and is left out.
 * Each comes with `field`, its place on the page ('' when not found).
 * -> the list, or null when the hand-off has none (an older server, or no hand-off): the row then stays as it was.
 */
export function openOf(given, fields = []) {
  if (!Array.isArray(given?.open)) return null;
  // The two labels are read by different code (the fill's record, cut there; the page's snapshot) and were never compared on a real page (oneQuestion above).
  // No field that matches means it is asked: once too often is better than hiding an open one (agreed with the site's side, 24 Dec 2026).
  const held = answersFromSnapshot(fields).map(each => collapsed(each.label, 300)).filter(Boolean), answered = {has: label => held.some(own => oneQuestion(own, label))};
  const seen = new Set(), out = [], places = placesOf(fields);
  for (const each of given.open) {
    const label = collapsed(each?.label, 300), kind = KINDS.includes(each?.kind) ? each.kind : 'text';
    if (!label || seen.has(label) || answered.has(label)) continue;
    seen.add(label);
    const options = kind === 'choice' && Array.isArray(each.options) ? each.options.map(option => collapsed(option, 150)).filter(Boolean).slice(0, 300) : [];
    out.push({label, kind, options, field: places(label)});
    if (out.length === MAX_OPEN) break;
  }
  return out;
}

function snapshotValue(field) {
  // A placeholder with an empty value can clear a kept answer, but its displayed label is never an answer.
  if (String(field.type).startsWith('select') && field.picked !== true) return field.value === '' ? '' : null;
  return field.shown || (typeof field.value === 'string' ? field.value.trim() : null);
}

/** The answers a hidden-browser page already held (live.mjs SNAPSHOT fields), as the night's answers, so the person's browser types them back with no AI and no
 * retyping. Pure. Text, text area and dropdown with a value, and the checked radio of a group by its name; a checkbox (a consent box) stays the person's, as does
 * every empty field, and a dropdown still on its placeholder, a disabled or hidden option, or the option the page loaded with (live.mjs picked).
 * With includeClears, a captured empty value is returned so the kept-form merge can remove it before capping the stored answers; not one on a step that is not showing (live.mjs `unseen`), which says nothing.
 * Why (16 Dec 2026, owner: "when I try to finish the missing fields/steps, it basically starts a new session from scratch"): only our server's
 * runs carried answers, so a local hand-over's form was read and asked again. */
export function answersFromSnapshot(fields = [], {includeClears = false} = {}) {
  const answer = (field, label, value, each) => ({field: String(field).slice(0, 200), label: String(label || '').slice(0, 300), ...(includeClears && each.ours === true ? {ours: true} : {}), ...(includeClears && each.untouched === true ? {untouched: true} : {}), ...(includeClears && each.hand === true ? {hand: true} : {}), ...(includeClears && value === '' && each.emptied === true ? {emptied: true} : {}),   // ours: still as our fill left it; untouched: the site's own, no hand on it; emptied: by the person's own hand (kept-theirs.js)
    answer: {field: String(field).slice(0, 200), value: String(value).slice(0, MAX_VALUE), confidence: 'high', note: 'filled before the hand-over', category: 'normal', use: 'fill', fact: 'none', link_box: 'none',
      ...(each.declares ? {declares: each.declares} : {}), ...(DRAFTS.has(each.draft) ? {draft: each.draft} : {}), ...(each.ours === false ? {mine: true} : {})}});   // mine: the person's own answer, never asked again (app-core/src/kept-recheck.js)
  const out = [];
  for (const each of Array.isArray(fields) ? fields : []) {
    const key = each?.id || each?.name;
    if (!key || ['hidden', 'submit', 'button', 'checkbox', 'reset', 'image'].includes(each.type)) continue;
    if (each.type === 'radio') { if (each.value === true && each.name && each.shown) out.push(answer(each.name, each.label, each.shown, each)); continue; }
    const value = snapshotValue(each);
    if (value || (includeClears && value === '' && !each.unseen)) out.push(answer(key, each.label, value, each));
  }
  return includeClears ? out : out.slice(0, MAX_ANSWERS);
}

/** The places of a page that answersFromSnapshot leaves out: a field on a step that is not showing, a radio group with no choice made, a menu on its first or default choice. -> [{field, label, value: what it holds}],
 * for the proof of the person's answers (kept-theirs.js): a place left out would say nothing, and an answer gone from it would still count. */
export function otherPlaces(fields = []) {
  const list = (Array.isArray(fields) ? fields : []).filter(each => each?.id || each?.name), radio = each => each.type === 'radio';
  const place = (each, value) => ({field: String(radio(each) ? each.name : each.id || each.name).slice(0, 200), label: String(each.label || '').slice(0, 300), value});
  const chosen = new Set(list.filter(each => radio(each) && each.value === true).map(each => each.name));
  const groups = new Map(list.filter(each => radio(each) && each.name && !chosen.has(each.name)).map(each => [each.name, place(each, '')]));
  return [...groups.values(), ...list.filter(each => each.unseen && each.value === '').map(each => place(each, '')),
    ...list.filter(each => String(each.type).startsWith('select') && each.picked !== true && each.value !== '').map(each => place(each, String(each.shown || each.value)))];
}

// A page's identity for matching: its origin and path, no #mark, no query, no trailing slash.
export function pageKey(url) {
  try { const at = new URL(String(url || '')); return `${at.origin}${at.pathname.replace(/\/+$/, '')}`; } catch { return ''; }
}

// The site a cookie belongs to, as the last two labels of its host (enough for the hosts job forms live on: boards.greenhouse.io and
// job-boards.greenhouse.io share greenhouse.io). A cookie for another site never goes with this page.
const siteOf = host => String(host || '').replace(/^\./, '').toLowerCase().split('.').slice(-2).join('.');

// Playwright's storageState cookies -> what chrome.cookies.set takes, for this page's site only.
export function cookiesFor(pageUrl, cookies = []) {
  let host = '';
  try { host = new URL(pageUrl).hostname; } catch { return []; }
  const site = siteOf(host);
  return cookies.filter(cookie => cookie?.name && siteOf(cookie.domain) === site).map(cookie => {
    const domain = String(cookie.domain || host);
    const set = {url: `${cookie.secure === false ? 'http' : 'https'}://${domain.replace(/^\./, '')}${cookie.path || '/'}`, name: String(cookie.name), value: String(cookie.value ?? ''),
      path: cookie.path || '/', secure: cookie.secure !== false, httpOnly: !!cookie.httpOnly};
    if (domain.startsWith('.')) set.domain = domain;   // a host-only cookie stays host-only
    if (['Strict', 'Lax', 'None'].includes(cookie.sameSite)) set.sameSite = {Strict: 'strict', Lax: 'lax', None: 'no_restriction'}[cookie.sameSite];
    if (Number(cookie.expires) > 0) set.expirationDate = Number(cookie.expires);
    return set;
  });
}

// What the extension gets: the page to load, its cookies, its own origin's storage, and the snapshot (never a password: the server never takes one).
export function forExtension(handoff) {
  const url = String(handoff?.url || '');
  let origin = '';
  try { origin = new URL(url).origin; } catch { return null; }
  const local = (handoff.storage?.origins || []).find(each => each.origin === origin)?.localStorage || [];
  return {url, cookies: cookiesFor(url, handoff.storage?.cookies), localStorage: Object.fromEntries(local.map(item => [item.name, item.value])),
    sessionStorage: handoff.sessionStorage || {}, snapshot: {fields: handoff.snapshot?.fields || [], files: handoff.snapshot?.files || []}, fromNight: true};   // the night's answers stay in the app (nightAnswers): the tab only knows the night filled it
}

/** Keeps a hand-off for one job (`jobUrl`: the address its session is opened with), for the pages its tab may show: the job's link, its form address and the page the
 * night ended on. A later hand-off of the same job replaces it; entries past NIGHT_MS are dropped. -> false when the hand-off has no page or the job no address. */
export function keepForJob(handoff, jobUrl, now = Date.now()) {
  const ready = forExtension(handoff), job = addressKey(jobUrl);
  if (!ready || !job) return false;
  for (const [key, form] of forms) if (now - form.at > NIGHT_MS) forms.delete(key);
  forms.set(job, {...nightOf(handoff.night), handoff: ready, addresses: [jobUrl, formUrl(jobUrl), ready.url], at: now});
  return true;
}

// The same page: site and path, and every query value the kept address names (one may be the role); a value the site adds later (a tracking tag) changes nothing.
function samePage(kept, url) {
  if (!pageKey(url) || pageKey(kept) !== pageKey(url)) return false;
  const asked = new URL(url).searchParams;
  return [...new URL(kept).searchParams].every(([name, value]) => asked.getAll(name).includes(value));
}
// The form kept for `jobUrl` when the tab at `url` shows one of its pages, else null.
const formFor = (url, jobUrl) => { const form = forms.get(addressKey(jobUrl)); return form?.addresses.some(kept => samePage(kept, url)) ? form : null; };

/** The extension's ask for the tab at `url` of the job `jobUrl` (session-job.js jobOfTab): that job's hand-off, its page and cookies, once; else null. */
export function take(url, jobUrl, now = Date.now()) {
  const form = formFor(url, jobUrl), handoff = form?.handoff;
  if (!handoff) return null;
  form.handoff = null;
  return now - form.at > WAIT_MS ? null : handoff;
}

const nightFor = (url, jobUrl, now) => { const night = formFor(url, jobUrl); return night && now - night.at <= NIGHT_MS ? night : null; };

/** The page kind the night's fill went by for this job, for the app's page-kind route: 'form' only (the night filled it as one), else '' and the normal ask runs. */
export const nightKind = (url, jobUrl, now = Date.now()) => (nightFor(url, jobUrl, now)?.role === 'form' ? 'form' : '');
export function forgetNightKind(url, jobUrl) { const night = formFor(url, jobUrl); if (night) night.role = ''; }   // the page said otherwise (fill-flow.js forgetKind): its answers stay

// The extension's questions on that page, answered from the night: a field by its id and question, else by its question alone when one night answer has it.
// `jobUrl`: the asking tab's own job. -> null when the night holds nothing for this job and page; else {answers (under today's field ids), rest (the questions the night did not see: the normal AI asks them)}.
export function nightAnswers(url, fields, jobUrl, now = Date.now()) {
  const night = nightFor(url, jobUrl, now);
  return night?.answers.length ? matchAnswers(night.answers, fields) : null;
}
/** Pure: `fields` answered from kept answers ({field, label, answer}), as the night's are matched -> {answers, rest}. Also a restored form's (lib/kept-forms.js). */
export function matchAnswers(kept, fields) {
  const answers = [], rest = [];
  // Kept labels are cut at 300 and a page's may be longer (A114). A cut label answers a longer question only when one question on the form begins with it.
  const asked = label => words(String(label || '').slice(0, 300));
  const fits = (kept, label) => words(kept) === words(label) || (asked(kept) === asked(label) && (fields || []).filter(other => asked(other.label) === asked(kept)).length === 1);
  for (const field of fields || []) {
    const same = kept.find(each => each.field === field.field && (!words(each.label) || asked(each.label) === asked(field.label)));   // a hand-over's field without a label: its own id
    const byQuestion = kept.filter(each => words(each.label) && fits(each.label, field.label));
    const found = same || (byQuestion.length === 1 ? byQuestion[0] : null);
    if (found) answers.push({...found.answer, field: field.field}); else rest.push(field);
  }
  return {answers, rest};
}

export const clear = () => { forms.clear(); };   // tests
