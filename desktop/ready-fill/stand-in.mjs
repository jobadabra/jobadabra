// The app the night's extension talks to (private spec jobadabra-lab:docs/specs/2026-10-17-ready-to-send.md): a small local server that answers like the Mac's, from the batch only. /extension/me and /extension/kit are keyed by the job's address (its form and the pages below it count as the job);
// every other call answers {} (no AI judging, no Notion, no Keychain, no site password: phase 1 has no accounts). It keeps what the fill reported: the run record's counts and the page's role (an account or sign-in page is a wall).
// It holds no secret and no network access beyond 127.0.0.1. Guard: desktop/test/unit/ready-fill/ready-fill.test.js.
import {UNANSWERED} from './unanswered-routes.mjs';
import http from 'node:http';
// The app's own rule for a job's form address (desktop/lib/form-address.js); in the image it sits at /desktop/lib, which this same path reaches from /night.
import {carriesPosting, isFormOf} from '../../desktop/lib/form-address.js';

const HEADERS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Content-Type': 'application/json'};
const file = (name, base64) => (base64 ? {data: base64, name, type: 'application/pdf'} : null);

// batch: {contact, jobs: [{id, url, title, company, kit, cv, letterPdf}]}. The read task (read-night.mjs) adds `background(body)`, its answer to the extension's background poll, and `pageKind(body)`, the AI's page kind;
// a fill night passes `pageKind` too (night.mjs) and no `background`, so its poll is refused. The auto night (auto-night.mjs) adds `routes`: {route: body => answer} for the form judge and the confirmation.
// -> {port, close, outcome(url), asked}
const MOST_OPEN = 12, words = (text, most) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, most);
const kindOf = (type, options) => (type === 'file' ? 'file' : options.length || /^(radio|combobox|select|toggle|choice)/.test(type) ? 'choice' : type === 'checkbox' ? 'tick' : 'text');
/**
 * Where a tab is, for the container's log: the host and the shape of the path only ("jobs.example.com/word/n-words"), never a word of the path, a query or a fragment. '' for anything that is no web address.
 * Why (24 Dec 2026, two of the owner's fills): one ended "no-record" and one "no-form", and nothing said which page the tab was on or whose report had come.
 */
export function shapeOf(address) {
  let at; try { at = new URL(String(address || '')); } catch { return ''; }
  if (!/^https?:$/.test(at.protocol)) return '';
  const part = text => (/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(text) ? 'id' : /^\d+$/.test(text) ? 'n' : /^\d+-/.test(text) ? 'n-words' : /-/.test(text) ? 'words' : 'word');
  return [at.hostname, ...at.pathname.split('/').filter(Boolean).slice(0, 8).map(part)].join('/');
}
/**
 * The required questions a fill left empty, in page order, from its own record (the body of /extension/run: `trace` and `debug.form`). -> at most 12 {label, kind: 'text' | 'choice' | 'tick' | 'file', options: the offered answers};
 * [] for a record without them, never a throw. The page's words only: never what was typed, picked or tried. They go to the person's own app in the sealed hand-off (night.mjs, `night.open`); our site's
 * 30-day store gets the labels alone (jobadabra-web api/ready-left.js; owner, 24 Dec 2026).
 */
export function openOf({trace, debug} = {}) {
  const read = new Map((Array.isArray(debug?.form) ? debug.form : []).map(field => [field?.label, field]));
  return (Array.isArray(trace) ? trace : []).filter(row => row?.required && row.outcome !== 'filled' && words(row.label, 1)).slice(0, MOST_OPEN).map(row => {
    const field = read.get(row.label), offered = (Array.isArray(field?.options) ? field.options : []).map(each => words(typeof each === 'object' ? each?.label ?? each?.text : each, 150)).filter(Boolean).slice(0, 300);
    const kind = kindOf(String(row.type || field?.type || ''), offered);
    return {label: words(row.label, 300), kind, options: kind === 'choice' ? offered : []};
  });
}
// Why each of those was left, for our site's counts: codes only, "<why>:<kind>" (jobadabra-web api/ready-gaps.js), never a question's words, an answer or an employer. Read from the fill's own reason
// sentences (extension/page/fill-report.js); the test reads them from that file, so a new one does not become "other" unseen.
const WHY = [['upload: no file', 'no_file'], ['no place to attach', 'no_file'], ['no CV in the app', 'no_file'], ['password:', 'password'], ['legal/consent', 'consent'], ['written:', 'written'], ['demographic:', 'sensitive'], ['the AI gave no answer', 'no_ai_answer'],
  ['question on the page not read', 'not_read'], ['question text not found', 'not_read'], ['answered no:', 'answered_no'], ['proposed for you', 'needs_confirm'], ['dropdown that opens only', 'real_click'], ['your answer differs', 'rows_differ'],
  ['a detail of yours not saved', 'no_saved_detail'], ['no answer in the kit', 'no_saved_answer'], ['answer given, but', 'not_taken']];   // words-ok: the extension's own reason sentences, not page knowledge
/** -> ['<why>:<kind>', …], one for each required field a fill left empty (at most 12), also one whose question was not read; [] without a record. */
export function gapsOf({trace, debug} = {}) {
  const read = new Map((Array.isArray(debug?.form) ? debug.form : []).map(field => [field?.label, field]));
  return (Array.isArray(trace) ? trace : []).filter(row => row?.required && row.outcome !== 'filled').slice(0, MOST_OPEN)
    .map(row => `${WHY.find(([start]) => String(row.reason || '').startsWith(start))?.[1] || 'other'}:${kindOf(String(row.type || read.get(row.label)?.type || ''), read.get(row.label)?.options || [])}`);
}
// The fill's own record of each field for the phone's review (review.mjs): words and where an answer came from, never a value.
const rowsOf = ({trace} = {}) => (Array.isArray(trace) ? trace : []).slice(0, 200).map(row => ({label: words(row?.label, 300), source: words(row?.source, 60), outcome: words(row?.outcome, 10), reason: words(row?.reason, 200), low: words(row?.low, 200), category: words(row?.category, 30), ...(Array.isArray(row?.options) && !row.multiple && {options: row.options.slice(0, 300).map(option => words(option, 150)).filter(Boolean)}), fact: words(row?.fact, 30)}));
const HEARD = ['/extension/event', '/extension/review'];   // read for what they report; nothing to answer

const plain = text => String(text ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/** The row of `rows` that asks `label`'s question: the same words, or (a long one cut short) the same words from the start. */
export const told = (rows, label) => { const words = plain(label); return rows.find(row => plain(row.label) === words) || rows.find(row => words.length > 30 && plain(row.label).length > 30 && words.startsWith(plain(row.label))); };

// A private answer the person typed on their phone (`job.private`: [{label, value}]) is typed into its own field by this server and never asked of the AI: the field leaves the ask, the value joins the reply.
function split(body, own) {
  const mine = own.length ? (body?.fields || []).map(field => [field, told(own, field.label)]).filter(([, one]) => one) : [];
  if (!mine.length) return {rest: body, theirs: []};
  const ids = new Set(mine.map(([field]) => field.field)), others = rows => (Array.isArray(rows) ? rows.filter(row => !ids.has(row.field) && !told(own, row.label)) : rows);
  return {rest: {...body, fields: others(body.fields), ...(body.filled && {filled: others(body.filled)}), ...(body.kit_drafts && {kit_drafts: others(body.kit_drafts)})},
    theirs: mine.map(([field, one]) => ({field: field.field, value: one.value, category: 'demographic', use: 'fill', confidence: 'high'}))};
}

/**
 * Start the night's stand-in for the desktop app. -> {port, close, outcome(url), asked, …}; `answer`, `pageKind`, `pickChoice`, `dismissPopup`, `cookieButtons`: the night's AI (night-answering.mjs); `log`: the run's log.
 * A route nothing answers gets {} and is logged; `batch` comes from the site and is all the data served.
 */
export async function createStandIn(batch, {answer = null, background = null, pageKind = null, pickChoice = null, dismissPopup = null, cookieButtons = null, routes = {}, unread = () => false, log = () => {}} = {}) {   // unread(url): that job's kit cannot be read (502), for tests
  // A page the extension reports belongs to the job whose form it is (the posting, its form address, or a page below it, the way the app matches):
  // every lookup and every count is kept under that job's address, so a press on Apply or a next step stays on the same job.
  // `landed`: the addresses the night's own tab reached for a job (a redirect). A job's own form always wins over another job's landed address.
  // `led`: where a posting's own address moved on to before any page of this fill was judged. It stands for the job only once the AI says that very page is a form (never a list or another posting).
  const landed = new Map(), led = new Map(), bare = address => String(address || '').split('#')[0];
  const ledJob = address => (address ? batch.jobs.find(job => led.get(bare(job.url)) === bare(address)) : null) || null;
  let judged = false, lines = 0;
  let blocking = false;
  const trail = (what, row) => { if (lines++ < 40) log(what, row); };   // where the tab was and whose report came: hosts and shapes only (shapeOf)
  const jobOf = address => batch.jobs.find(job => isFormOf(bare(address), job.url)) || batch.jobs.find(job => (landed.get(bare(job.url)) || []).some(to => isFormOf(bare(address), to))) || null;
  const key = address => bare(jobOf(address)?.url ?? address);
  const jobs = new Map(batch.jobs.map(job => [key(job.url), job]));
  const {acceptConsents, ...person} = batch.contact || {}, consent = {acceptConsents: acceptConsents === true};   // the person's "Consent boxes" switch (lib/ready-batch.js); anything but a clear "on" leaves consents to them; always said, true or false
  const passes = new Map(), roles = new Map(), stuck = new Map(), started = new Map(), said = new Map(), asked = [];   // said: per job, the AI's answers with the question each was for (the morning's Open in Chrome replays them)
  let answered = 0;   // the AI answers asked since the form now filling started (forms fill one at a time: the live line's count)   // passes: per job, the counts of each fill pass (a second pass fills only what the first left)
  let ended = '';
  const missed = new Set();   // routes already reported as not answered
  let asking = 0;   // the AI asks (answers, page kind) not answered yet
  // Each ask's name and seconds, and when in the night it began, never what was asked or answered. Why (31 Dec 2026): two forms ran out of time and the log could not say which step took it.
  const born = Date.now();
  let timed = 0;
  const open = async (step, ask) => { asking++; const from = Date.now(); try { return await ask(); } finally { asking--; if (timed++ < 60) log('ai ask', {step, at: Math.round((from - born) / 1000), s: Math.round((Date.now() - from) / 100) / 10}); } };
  const answers = {
    '/extension/fill-settings': () => ({ok: true, ...consent}),
    '/extension/pair': port => ({url: `http://127.0.0.1:${port}`, token: 'night'}),
    '/extension/run': () => ({ok: true, id: 'night-run'}),
    '/extension/answer': async (port, url, body) => {
      answered++;
      const {rest, theirs} = split(body, (jobOf(body?.url) || ledJob(body?.url))?.private || []);
      const done = answer ? await open('answers', () => answer(rest)) : {answers: [], usd: 0};
      if (rest?.url && Array.isArray(done?.answers)) keepSaid(rest, done.answers);   // the person's private ones are never kept
      return theirs.length ? {...done, answers: [...(done?.answers || []), ...theirs]} : done;
    },   // the night's AI (night-ai.mjs) when the batch has facts; otherwise the questions the kit and the rules do not cover stay open
    '/extension/me': (port, url) => {
      const job = jobs.get(key(url)) || ledJob(url);
      return {contact: person, ...consent, contactSource: 'night', ...(file('CV.pdf', job?.cv) ? {resume: file('CV.pdf', job.cv)} : {}), ...(file('Cover letter.pdf', job?.letterPdf) ? {coverLetterFile: file('Cover letter.pdf', job.letterPdf)} : {})};
    },
    '/extension/background-apply': (port, url, body) => (background ? background(body) : {ok: false}),
    ...(pageKind ? {'/extension/page-kind': async (port, url, body) => kindSaid(body, await open('page-kind', () => pageKind(body)))} : {}),
    ...(pickChoice ? {'/extension/pick-choice': (port, url, body) => open('pick-choice', () => pickChoice(body))} : {}),
    ...(dismissPopup ? {'/extension/dismiss-popup': (port, url, body) => open('dismiss-popup', () => dismissPopup(body))} : {}),
    ...(cookieButtons ? {'/extension/cookie-buttons': (port, url, body) => open('cookie-buttons', () => cookieButtons(body))} : {}),
    '/extension/kit': (port, url) => { if (unread(url)) return {httpStatus: 502, error: 'NoAnswer: Notion did not answer'}; const job = jobs.get(key(url)) || ledJob(url); return job ? {job: {title: job.title, company: job.company, url: job.url}, kit: job.kit || null} : {error: 'not tracked'}; },
    ...Object.fromEntries(Object.entries(routes).map(([route, handle]) => [route, (port, url, body) => handle(body)])),
  };
  // Why (24 Dec 2026, reproduced on a made-up page): a posting's address went on to its form by itself, the form was filled, and its report was thrown away as a stranger's.
  function kindSaid(body, found) {
    if (!found?.kind || !body?.url) return found;
    const job = jobOf(body.url) ? null : ledJob(body.url);
    if (job && found.kind === 'form') landed.set(bare(job.url), [...(landed.get(bare(job.url)) || []), bare(body.url)].slice(-10));
    judged = true;
    blocking = found.botCheck === true && found.kind !== 'form';   // a check in front of the page (a widget standing on a form is not)
    trail('page judged', {kind: found.kind, check: found.botCheck === true, at: shapeOf(body.url), job: jobOf(body.url)?.id || ''});
    return found;
  }
  // The night's answers for a job, each with its question's id and label (the morning matches a field by them): only answers it typed or proposed, never an empty one.
  function keepSaid(body, answers) {
    const label = Object.fromEntries((body.fields || []).map(f => [String(f.field || ''), String(f.label || '')]));
    const list = said.get(key(body.url)) || [];
    for (const each of answers) if (each?.field && each.value !== '' && each.value != null && label[each.field] !== undefined) list.push({field: String(each.field), label: label[each.field], answer: each});
    said.set(key(body.url), list.slice(-200));
  }
  // A call nothing here answers is named in the run's log, once, so it is never mistaken for the page's fault.
  function report(route) {
    if (answers[route] || HEARD.includes(route) || missed.has(route)) return;
    missed.add(route); log('route not answered', {route, why: UNANSWERED[route] || 'no reason listed'});
  }
  let port = 0;
  const server = http.createServer((request, response) => {
    if (request.method === 'OPTIONS') { response.writeHead(204, HEADERS); response.end(); return; }
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', async () => {
      const [route, query = ''] = request.url.split('?');
      const url = new URLSearchParams(query).get('url') || '';
      asked.push(route); if (process.env.JP_NIGHT_DEBUG && route === '/extension/event') console.log('event', body.slice(0, 300));
      let parsed = null;
      try { parsed = body ? JSON.parse(body) : null; } catch { /* not JSON */ }
      if (route === '/extension/run' && parsed?.url) {   // the fill's own record: counts, and the texts of the questions left empty. An update (`update` set) restates the last pass; a new record is a new pass.
        const list = passes.get(key(parsed.url)) || [], pass = {rows: rowsOf(parsed), fields: Number(parsed.fields) || 0, unfilled: Number(parsed.unfilled) || 0, usd: Number(parsed.usd) || 0, open: openOf(parsed), gaps: gapsOf(parsed)};
        if (parsed.update && list.length) list[list.length - 1] = {...pass, usd: list[list.length - 1].usd}; else list.push(pass);
        passes.set(key(parsed.url), list);
        trail('fill record', {job: jobOf(parsed.url)?.id || '', filled: pass.fields, left: pass.unfilled, as: shapeOf(parsed.url), at: shapeOf(parsed.pageUrl)});
      }
      if (route === '/extension/event' && parsed?.type === 'fill-started' && parsed.url) started.set(key(parsed.url), (started.get(key(parsed.url)) || 0) + 1);
      if (route === '/extension/event' && parsed?.type === 'stuck' && parsed.url) stuck.set(key(parsed.url), {why: String(parsed.why || ''), needs: String(parsed.needs || '')}), trail('dead end', {why: String(parsed.why || '').slice(0, 20), job: jobOf(parsed.url)?.id || ''});   // the fill's own dead end: its reason and the fixed sentence, no page text
      if (route === '/extension/review' && parsed?.url) roles.set(key(parsed.url), String(parsed.role || ''));
      report(route);
      const found = answers[route] ? await answers[route](port, url, parsed) : {};
      if (route === '/extension/page-kind' && found?.role) ended = found.role;
      response.writeHead(found?.httpStatus || 200, HEADERS); response.end(JSON.stringify(found));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;   // kept: a call still arriving after close() is answered too, and a closed server has no address
  return {
    port, asked,
    // What the fill reported for a job: filled count, required left, the page's role. null until the extension posted its record.
    outcome: url => { const list = passes.get(key(url)); return list?.length ? {filled: list.reduce((sum, pass) => sum + pass.fields, 0), left: list.at(-1).unfilled, open: list.at(-1).open, ...(list.at(-1).gaps.length && {gaps: list.at(-1).gaps}), role: roles.get(key(url)) || '', usd: list.reduce((sum, pass) => sum + pass.usd, 0)} : null; },
    started: url => started.get(key(url)) || 0,
    trace: url => (passes.get(key(url)) || []).flatMap(pass => pass.rows).reverse(),   // the latest pass first: it has the last word on a field
    role: url => roles.get(key(url)) || '',
    checkedOn: () => blocking,   // the last page judged since the reset was a check in front of it
    endedOn: () => ended,   // what the AI called the last page it judged since the reset (forms fill one at a time)
    stuck: url => stuck.get(key(url)) || null,
    answered: () => answered,
    asking: () => asking,
    said: url => said.get(key(url)) || [],
    jobOf,
    // The night's tab for the job at `posting` is now at `address`: its reports count for that job when the address still names it.
    // `own`: the fill opened this tab itself (fill-job.mjs), so a move before any page was judged is the posting's own; the scheduled send never says it.
    landed: (posting, address, {own = false} = {}) => {
      const mine = carriesPosting(address, posting);
      if (mine) landed.set(bare(posting), [...(landed.get(bare(posting)) || []), bare(address)].slice(-10));
      else if (own && !judged && shapeOf(address) && !jobOf(address)) led.set(bare(posting), bare(address));
      if (own) trail('tab moved', {at: shapeOf(address), job: jobOf(address)?.id || '', led: led.get(bare(posting)) === bare(address)});
    },
    // A form added to the night while it runs (a 2nd Fill again joins the line): its kit and files are served like the others.
    add: job => { if (!batch.jobs.some(each => each.id === job.id)) batch.jobs.push(job); jobs.set(key(job.url), job); },
    // Before a form fills (again): what an earlier pass of it reported is forgotten, so its outcome is this fill's.
    reset: url => { landed.delete(bare(url)); led.clear(); judged = false; blocking = false; lines = 0; for (const map of [passes, roles, stuck, started, said]) map.delete(key(url)); answered = 0; ended = ''; },
    close: () => new Promise(resolve => server.close(resolve)),
  };
}
