// Applying from the iPhone with the computer off: one real form filled by the night's filler (fill-job.mjs), then told as the phone shows it before any Send: a picture and every field with
// where its answer came from. Nothing here presses Send or keeps the tab: the browser is ended after the look.
// Invariants: an answer is "saved" only when it came from the person's own details or settings; anything else we typed is a guess, and our drafted answers say "check". What the box held
// before the fill is the page's, never ours. A private field's value (demographic, legal, password, secret number) is never kept, in the list or in the picture. Guard: integration/extension/phone-fill-review.test.mjs.
import {secretLabel} from '../../app-core/src/fill-values.js';   // in the image: /app-core, reached by the same path from /night
import {judgePage} from '../../desktop/lib/confirmation-judge.js';
import {fillJob} from './fill-job.mjs';
import {readAnswers} from './form-answers.mjs';
import {EXTENSION_DIR} from './night.mjs';
import {siteClient} from './night-ai.mjs';
import {answeringFor} from './night-answering.mjs';
import {endNight, openNightBrowser} from './night-browser.mjs';
import {net} from './no-submit.mjs';
import {createStandIn, told} from './stand-in.mjs';

/* global document, window -- the functions that run in the page */
const MAX_PICTURE = 1.5 * 1024 * 1024, MOST_FIELDS = 150;
const PRIVATE = ['demographic', 'legal'], HIDDEN = [...PRIVATE, 'knockout'], OWN_WORDS = /your details|your consent setting|standard answer/;
const plain = text => String(text ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

// By its words and which of them it is: two "Employer" boxes are two questions.
function byQuestion(rows) {
  const times = new Map(), keyed = new Map();
  for (const row of rows || []) { const words = plain(row.label), nth = (times.get(words) || 0) + 1; times.set(words, nth); keyed.set(`${words}\n${nth}`, row); }
  return keyed;
}

const isPrivate = (now, said, own = []) => PRIVATE.includes(said?.category) || now.type === 'password' || secretLabel(now.label) || !!told(own, now.label);

/** Pure. Whether a picture of the filled page could hold what the list hides: a private answer or a box we cannot read on the page, or a private field the fill typed that the
 * reading did not find. `own`: the private answers typed for this fill. A knockout counts too: a criminal record or a public official cannot be told apart from the other knockouts. A password is drawn as dots. */
export function showsPrivate(after = [], trace = [], own = []) {
  const held = (now, said) => isPrivate(now, said, own) || said?.category === 'knockout';
  const onPage = after.some(now => now.type !== 'password' && (now.readable === false || (held(now, told(trace, now.label)) && !!String(now.value ?? ''))));
  return onPage || trace.some(said => HIDDEN.includes(said.category) && said.outcome === 'filled' && !after.some(now => told([said], now.label)));
}

function stateOf({now, was, said, offered, own}) {
  const hidden = isPrivate(now, said, own);
  if (hidden) return {state: 'yours', value: '', filled: !!String(now.value ?? '')};   // of a private box: only whether it holds something
  if (now.readable === false) return {state: 'unread', value: ''};
  const value = String(now.value ?? '');
  // Suggested by the fill and not typed: shown for the person to confirm or change.
  if (!value && offered && /^proposed/.test(said?.reason || '')) return {state: 'proposed', value: offered};
  if (!value) return {state: now.required ? 'missing' : 'empty', value};
  if (was && String(was.value ?? '') === value) return {state: 'page', value};
  if (now.kind === 'file') return {state: 'document', value};
  if (said?.outcome !== 'filled') return {state: 'page', value};
  if (said.fact === 'drafted_kit') return {state: 'check', value};
  return {state: OWN_WORDS.test(said.source) && !said.reason && !said.low ? 'saved' : 'guess', value};
}

// A choice question's own answers, for the phone's list: the box's (a menu, radios), else the fill's record of it (a dropdown the page draws itself). Never of a private or unread box, nor where several can be picked.
function choicesOf(state, now, said) {
  if (['yours', 'unread', 'document'].includes(state)) return [];
  // The fill's record cuts a choice at 120 characters and a list at 300 (extension/page/fill-report.js): a cut text or list is not the form's, so no list is given at all.
  const record = said?.options?.length >= 300 ? [] : said?.options || [];
  const [offered, most] = now.options?.length ? [now.options, 150] : [record, 119];
  const options = [...new Set(offered.map(option => String(option ?? '')).filter(Boolean))];
  return options.length <= 300 && options.every(option => option.length <= most) ? options : [];
}

/** Pure. `before`, `after`: readAnswers rows of the page before and after the fill; `trace`: the fill's own record of each field (labels and sources, no values).
 * `answers`: what the AI gave, with each question.
 * -> [{label, kind, required, value, state: saved | guess | check | proposed | document | page | missing | empty | yours | unread, why, options?}]. */
export function reviewOf({before = [], after = [], trace = [], answers = [], own = []} = {}) {
  const had = byQuestion(before);
  // A password is never read off the page; the fill's record still says it is there, for the person.
  const passwords = trace.filter(row => /^password:/.test(row.reason) && !after.some(now => told([row], now.label)))
    .map(row => ({label: row.label, kind: 'text', required: true, value: '', state: 'yours', why: ''}));
  const read = [...byQuestion(after)].slice(0, MOST_FIELDS).map(([key, now]) => {
    const said = told(trace, now.label), offered = told(answers, now.label)?.answer?.value;
    const {state, value, filled} = stateOf({now, was: had.get(key), said, offered: String(offered ?? ''), own}), options = choicesOf(state, now, said);
    return {label: now.label.slice(0, 300), kind: now.kind, required: !!now.required, value: value.slice(0, 4000), state, ...(filled !== undefined && {filled}), ...(said?.category && {category: said.category}), why: ['guess', 'check', 'proposed'].includes(state) ? String(said?.reason || said?.low || '').slice(0, 200) : '', ...(options.length && {kind: 'choice', options})};
  });
  // An answer of the person's whose question the page does not show: still told, as open, never silently dropped.
  const lost = own.filter(one => !after.some(now => told(own, now.label) === one)).map(one => ({label: one.label, kind: 'text', required: true, value: '', state: 'yours', filled: false, why: ''}));
  return [...read, ...passwords.filter((one, at) => passwords.findIndex(each => each.label === one.label) === at), ...lost];
}

// The boxes of a form another site draws in the page run apart from it and are reached by their own session.
const framesOf = (context, page) => async () => {
  const found = [];
  for (const [n, frame] of page.frames().slice(1).entries()) { const cdp = await context.newCDPSession(frame).catch(() => null); if (cdp) found.push({id: `frame${n}`, cdp}); }
  return found;
};
async function look(context, page) {
  const cdp = await context.newCDPSession(page).catch(() => null);
  if (!cdp) return null;
  const opened = [cdp], targets = async () => { const found = await framesOf(context, page)(); opened.push(...found.map(each => each.cdp)); return found; };
  try { return await readAnswers(cdp, {targets}); }
  catch { return null; }
  finally { await Promise.all(opened.map(each => each.detach?.().catch(() => {}))); }
}
async function picture(page) {
  for (const fullPage of [true, false]) {
    const shot = await page.screenshot({type: 'jpeg', quality: 55, fullPage, timeout: 15000}).catch(() => null);
    if (shot && shot.length <= MAX_PICTURE) return shot.toString('base64');
  }
  return '';
}
// A page where nothing was filled may be saying the person has applied already. The AI is asked with the question it answers after a Send: does this page acknowledge an application as received?
async function saysReceived(page, client) {
  try {
    const seen = await page.evaluate(() => ({url: window.location.href, title: document.title, headings: [...document.querySelectorAll('h1, h2, h3')].map(one => one.innerText).slice(0, 20),
      text: String(document.body?.innerText || '').slice(0, 4000), inputs: document.querySelectorAll('input:not([type=hidden]), select, textarea').length}));
    return (await judgePage(client, seen)).confirmation === true;
  } catch { return false; }   // not judged: it stays "no form", and nothing is sent either way
}
// The one word the phone's screen is built from.
const verdict = done => (done.humanCheck ? 'bot-check' : ['prepared', 'partial'].includes(done.state) ? 'filled' : done.state === 'wall' ? 'sign-in' : done.wall === 'unreachable' ? 'unreachable' : ['no-form', 'closed', 'stopped'].includes(done.state) ? done.state : 'failed');

/**
 * Fill `batch.jobs[0]`'s form and look at it. The batch is the night's own shape (lib/ready-batch.js) and `site`/`token` answer the fill's AI.
 * -> {state: filled | already-applied | bot-check | sign-in | no-form | closed | unreachable | stopped | failed, fields, picture (base64 jpeg or ''), pressed: 0}.
 */
export async function fillForReview({chromium, batch, site, token, fetchImpl = fetch, extensionDir = EXTENSION_DIR, fillSeconds = 120, settleMs = 3000, extraArgs = [], launchOptions = {}, record = async () => null, onStep = async () => false, log = () => {}}) {
  const [job] = batch.jobs, standIn = await createStandIn(batch, {...await answeringFor({batch, site, token, fetchImpl}), log});
  let context = null, profile = '';
  try {
    ({context, profile} = await openNightBrowser({chromium, standIn, extensionDir, extraArgs, launchOptions}));
    const guard = await net(context);
    let page = null, before = [];
    context.on?.('page', opened => { page ||= opened; });
    standIn.reset(job.url);
    const done = await fillJob({context, standIn, job, fillSeconds, settleMs, record, onStep: async (step, n) => {
      if (step === 'form' && page) before = await look(context, page) || [];
      return onStep(step, n);
    }});
    let state = verdict(done);
    // A check standing in front of the page is no missing form. Read here only: the night's own outcome words stay as they are (fill-job.mjs classify).
    if (!done.filled && standIn.checkedOn()) state = 'bot-check';
    if (['no-form', 'failed', 'closed'].includes(state) && done.page && await saysReceived(done.page, siteClient({site, token, fetchImpl}))) state = 'already-applied';
    const after = ['filled', 'bot-check'].includes(state) ? await look(context, done.page) : null;
    // A check page often cannot be read: it is still a check, told with no fields.
    if (after === null && state === 'filled') return {state: 'failed', fields: [], picture: '', pressed: guard.blocked.length};
    return {state, fields: reviewOf({before, after: after || [], trace: standIn.trace(job.url), answers: standIn.said(job.url), own: job.private || []}), picture: (after || state === 'already-applied') && !showsPrivate(after || [], standIn.trace(job.url), job.private || []) ? await picture(done.page) : '', pressed: guard.blocked.length};
  } finally {
    if (context) await endNight(context, profile);
    await standIn.close().catch(() => {});
  }
}
