// What the extension's requests are answered with: its token, the Applied-session bookkeeping, the Apply-with-Claude tickets, the version
// check, and localEnv (the environment the shared worker code runs in) with the learning after a fill. Re-exported by server.js.
// Guarded by desktop/test/unit/extension/local-server.test.js, automation.test.js, app.test.js and cover-letter.test.js.
import {withoutMoveNotes} from '../renderer/notes-aside.js';
import {flat} from './store/markdown-page.js';
import {noteUse} from './declaration-uses.js';
import {noteSent} from './sent-jobs.js';
import {employerOf} from './fill-notice.js';
import {savedAgain} from './saved-again.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as claudeCode from './claude-code.js';
import * as cvlib from './cv.js';
import * as experience from './experience.js';
import * as pipeline from './pipeline.js';
import * as viewCache from './view-cache.js';
import {markUnconfirmed} from './desktop-ai-changes.js';
import {isPermit, withoutPlaceless} from './placeless-permits.js';
import {withoutContested} from './contested-answers.js';
import {createAskCovered} from './ask-covered.js';
import * as notion from './notion.js';   // Notion-only: the extension's Notion calls only when Notion is the store (notionTexts); this Mac's go through env.store
import * as notionGate from './notion-gate.js';
import {openStore} from './store/index.js';
import {extensionStore, matchAt} from './store/extension-store.js';
import * as questions from './questions.js';
import * as verdicts from './question-verdicts.js';
import {claudeAi} from './question-ai.js';
import * as terminals from './terminals.js';
import * as reports from './reports.js';
import {jobKey} from '../shared/app-core/extension.js';
import {byQueryId} from '../shared/app-core/job-id.js';
import {log as appLog} from './log.js';
import {pageKey} from './server-pages.js';
import {devVersion} from './dev-extension-version.js';
import {newer} from './updater.js';
import {checkoutCommits} from './build-state.js';
import {captureAnswer} from './live-capture.js';
import {client as engineClient, keptAnswerClient} from './ai/index.js';
import * as learnings from './learnings.js';
import {answeredBySources, savedLinesFor} from './ask-sources.js';
import {noteForm} from './learning-counts.js';
import {nightAnswers} from './ready-handoff.js';
import {jobOfTab} from './session-job.js';
import {answersOffered, storeRoute} from './continue-report.js';
import {changedFactsFor, setChangedFactsSources, withCurrentKits} from './changed-facts.js';
import {countOpenAgain} from './answered-again.js';
import {keptFormsFor} from './kept-forms.js';
import {applicationSent} from './mail-after-send.js';
import * as gmailOffer from './gmail-offer.js';
import {t} from '../i18n/server-notices.js';
import {answerReporter, appliedHook, errorWatcher, formIssue, notify, servedCopyGone, proposalReporter, sharedLogger, tellWindow} from './server-hooks.js';
import {NAMES} from './ai/names.js';
import {cvFactsText} from '../shared/app-core/cv-facts.js';
import {configForPrompt} from './config-text.js';
import {factsOf, askCountries, workTable} from './base-facts.js';
import {confirmedInChrome} from './press-line.js';
import {sendOwnerFor} from './send-owner.js';
import {oweSend, owedLater, settledSend} from './owed-sends.js';
import {OWNER_VALUES} from './owner-guard-env.js';   // test harness only: null in a user's app

export function extensionToken(storage) {
  let token = storage.secret('EXTENSION_TOKEN');
  if (!token) {
    token = crypto.randomBytes(24).toString('hex');
    storage.setSecret('EXTENSION_TOKEN', token);
  }
  return token;
}

// The application was submitted: record that (the Agent Runs row), stop Claude, and take the session off
// Application sessions. The job stays on Jobs as Applied. A session already marked Submitted is removed too,
// so one left on screen from before this still goes away on the next job-list read.
// Every session for that job ends, not one: a job can have a Claude session and a form session at once (Reopen form, Take over with Claude).
export function sessionSubmitted(url) {
  const same = String(url || '').replace(/\/$/, '');
  const found = terminals.list().filter(session => String(session.url || '').replace(/\/$/, '') === same);
  for (const session of found) {
    if (session.outcome !== 'submitted') terminals.setOutcome(session.id, 'submitted');
    if (session.background?.server?.saved) servedCopyGone(session.id);   // sent: its saved answers and sign-in go with it (A118)
    terminals.remove(session.id);
  }
  return found.length ? found[found.length - 1].id : null;
}

/** The job at `url` was dismissed on Jobs: a card that would go on from a copy kept here leaves the list, and the copy is deleted (A118). */
export function dropServed(url) {
  const same = String(url || '').replace(/\/$/, '');
  for (const session of terminals.list().filter(each => each.background?.server?.saved && String(each.url || '').replace(/\/$/, '') === same)) {
    servedCopyGone(session.id);
    terminals.remove(session.id);
  }
}

// Sessions whose job is already Applied (or past it) in Notion: the form was submitted — that is what Applied
// means — so they leave Application sessions, whatever state the window happens to be in.
export const APPLIED = new Set(['Applied', 'Confirmation received', 'Screening', 'Interview scheduled', 'Interviewing',
                                'Offer', 'Rejected', 'Withdrawn', 'No response']);
export function appliedSessions(jobs = []) {
  const applied = new Set((jobs || []).filter(job => APPLIED.has(job.stage)).map(job => String(job.url || '').replace(/\/$/, '')));
  return terminals.list().filter(session => applied.has(String(session.url || '').replace(/\/$/, ''))).map(session => session.url);
}
// Run on every fresh job list (main.js 'jobs'): a session for an Applied job is left over from a previous run —
// the extension's report arrived while the app was closing, or the job was marked Applied in the window itself.
// Idempotent: once the session is gone there is nothing to end, so this can run on every read.
export function reconcileAppliedSessions(jobs = []) {
  const ended = [];
  for (const url of appliedSessions(jobs)) { if (sessionSubmitted(url)) ended.push(url); }
  return ended;
}

// cv/cv.json → the <cv_facts> text; '' (logged once per fill) when the CV was not imported yet.
export function cvFactsOf(storage) {
  const base = cvlib.baseCv(storage);
  const withBank = () => { try { return base && experience.withExtras(storage, base); } catch { return base; } };   // a bank that cannot be read leaves the main CV as it was
  const text = cvFactsText(withBank());   // the experience bank's extra bullets and skills too (other CV versions, LinkedIn export): a written answer may rest on them (16 Oct 2026)
  if (!text) appLog('extension', 'cv facts: none (CV not imported yet)');
  return text;
}

// The person's own calendar day of a time, as the store stamps it (YYYY-MM-DD).
const day = at => { const on = new Date(at); return [on.getFullYear(), on.getMonth() + 1, on.getDate()].map(part => String(part).padStart(2, '0')).join('-'); };
/** How long a fresh job-list read answers the kit look-up's misses before the window has read one: a minute, so a wave of forms shares one read. */
export const FRESH_READ_MS = 60000;
const MATCH_STATUS = {Applied: 'applied', Dismissed: 'dismissed'};   // the store's words as the job list's (src/desktop_jobs.py)
const GONE = new Set(['Not seen', 'Closed']);   // the same file's GONE: postings the job list leaves out, so they are a miss here too
const lastRead = new WeakMap();   // storage -> {at, jobs: Promise}: the last fresh read, or the one under way (at 0) (localEnv is built per request)
/**
 * The extension's environment on this Mac (app-core/src/extension.js `env`): the job's kit, the Profile and answers texts, the AI client, and the one irreversible step `markApplied`.
 * `submitted` ends the session behind a confirmed submit. Tests inject `find` (the job list's lookup), `matchOf` (one job of the store by its address), `readJobs` (the fresh job-list read), `setStatus` (saves the stage) and `runs` (the store holding the fill rows); the defaults are the real ones.
 * Failures: `markApplied` returns {ok: false, error} when the job is unknown or its stage cannot be saved; a fill row that cannot be stamped Submitted is logged and never undoes Applied.
 */
export function localEnv(storage, submitted = sessionSubmitted, {find: injected, setStatus = pipeline.setStatus, runs: injectedRuns, readJobs = pipeline.jobs, matchOf = url => matchAt(storage, url), stageOf = async url => { const app = await extensionStore(storage).findJob(url); return app?.url === url ? app.stage : ''; }, wait = undefined, now = Date.now} = {}) {
  const settings = storage.settings();
  const summary = job => ({title: job.title, company: job.company, stage: job.status, url: job.url, notion_url: ''});
  const inList = (jobs, url) => { const key = jobKey(url); return jobs.find(job => job.url === url || (key && job.url.includes(key))) || byQueryId(jobs, url); };
  const find = injected || (async url => inList((await readJobs(storage)).jobs, url));
  // Why (17-20 Dec 2026, owner's app.log): the kit's look-up read the whole job list (38-107 s) for one job. Chrome gives the extension 6 connections to the app; six forms' kit asks held them all, so a form check's
  // page-kind ask got no answer in its 40 s and the job said "Couldn't read" (Elastic, 3 of 5). Sharing one read for a wave of forms (#4931) was not enough: one read still holds them all. So: the list the window last read
  // (lib/view-cache.js), then the store asked for that one job (one added since: Gitar on #4820). Only before the window ever read a list is it read here, once for every miss of FRESH_READ_MS.
  const readFresh = () => {
    const last = lastRead.get(storage);
    if (last && (!last.at || now() - last.at < FRESH_READ_MS)) return last.jobs;   // a read under way (no `at` yet) is joined
    const entry = {at: 0, jobs: null};
    entry.jobs = Promise.resolve().then(() => readJobs(storage)).then(read => { entry.at = now(); return read.jobs || []; }, error => { lastRead.delete(storage); throw error; });
    lastRead.set(storage, entry);
    return entry.jobs;
  };
  const findKept = injected || (async url => { const kept = viewCache.recall(storage, 'jobs')?.result?.jobs; const known = kept && inList(kept, url); if (known) return known;
    // Why (23 Dec 2026): a store that does not answer is not a miss. Its failure goes out as it is, so the kit ask answers 502 ("could not be read"), never 404 ("not tracked": fill without a kit).
    const match = await matchOf(url);
    if (match && GONE.has(match.status)) return null;
    return match ? {...match, status: MATCH_STATUS[match.status] || 'unreviewed'} : kept ? null : inList(await readFresh().catch(() => []), url); });   // the store answered "not this job": a list that cannot be read adds nothing
  // Notion only when it is the store (lib/store): with the data on this Mac nothing reaches a Notion still connected.
  const notionTexts = notionGate.notionInUse(storage);
  const notionToken = notionTexts ? storage.secret('NOTION_TOKEN') : '';
  const runs = injectedRuns || (!notionTexts && notionGate.tracking(storage) ? extensionStore(storage) : null);   // the store that holds the fill rows: only with the data on this Mac
  const ids = notionTexts ? settings.notionIds || {} : {};
  // extension.js calls Notion through the app's paced, retrying call(), and reads the Profile and standard answers
  // from the kept pages (lib/notion.js), or this Mac's files: only when a request needs them (getters), not on every poll.
  // The moved notes block is found by its heading, so it is left out before the page is flattened (flat text has no heading marks).
  const text = async name => { const page = openStore(storage).page(name); return name === 'profile' ? flat(withoutMoveNotes(await page.outline())) : page.text(); };
  const kept = (name, id) => (!notionTexts ? text(name) : id ? notion.pageText(notionToken, id) : Promise.resolve(''));
  // Strategy's minimum as the first salary to state (lib/learnings.js salarySeed): judged once per minimum and places, after a fill. -> learnings added.
  const seedSalary = async () => {
    const seed = learnings.salarySeed(await openStore(storage).page('profile').outline(), storage.settings().salarySeed || '');
    if (!seed) return 0;
    const done = await learnings.learn(storage, {answers: seed.answers, client: engineClient(storage), job: {place: seed.place}});
    if (done?.judged.length) storage.saveSettings({salarySeed: seed.sig});
    return done ? done.counts.added + done.counts.extended + done.counts.conflicts : 0;
  };
  return {
    // With the data on this Mac: the job, its kit and the fill's record from the store (app-core/src/extension.js env.store).
    ...(!notionTexts && notionGate.tracking(storage) ? {store: withCurrentKits(extensionStore(storage), changedFactsFor(storage))} : {}),
    jobPlace: async url => String((await matchOf(url).catch(() => null))?.location || ''),   // a job only found by the search has no application: its place still reaches the answer call (A153)
    jobSource: async url => String((await matchOf(url).catch(() => null))?.found_via || ''),   // how the search found the job (A146, src/store.py public_source); '' for one found before it was kept
    notionCall: (route, method = 'GET', body) => notion.call(notionToken, method, route, body),
    savedPages: async () => { const [profile, standard] = await Promise.all([kept('profile', ids.NOTION_PROFILE_PAGE_ID), kept('answers', ids.NOTION_ANSWERS_PAGE_ID)]); return {profile, standard, cvFacts: cvFactsOf(storage)}; },   // as saved, with the lines a fill is not shown (two answers, a permit of no country): lib/changed-facts.js
    get PROFILE_TEXT() { return Promise.resolve(kept('profile', ids.NOTION_PROFILE_PAGE_ID)).then(text => withoutPlaceless(storage, markUnconfirmed(storage, text))); },
    get WORK_TABLE() { return workTable(storage); },   // Nationality and the zones, as codes (lib/work-table.js)
    onUnknownCountries: codes => askCountries(storage, codes).then(added => { if (added) { appLog('fill', `added ${added} country row(s) to Work eligibility, to be answered once`); tellWindow('moved', ['open questions']); } }),
    get ANSWERS_TEXT() { return Promise.resolve(kept('answers', ids.NOTION_ANSWERS_PAGE_ID)).then(text => withoutContested(withoutPlaceless(storage, text))); },
    // The imported CV's jobs and schools (cv/cv.json) for the form AI. Never imported by a fill: no cv.json, no block, no AI call (cc, 11 Oct 2026).
    get CV_FACTS_TEXT() { return Promise.resolve(cvFactsOf(storage)); },
    savedLinesFor: (labels, saved) => savedLinesFor(storage, labels, saved),   // the line that answers a question an earlier fill left empty
    get SEARCH_TEXT() { return Promise.resolve(configForPrompt(storage, 'search.json')); },   // the strategy's search settings: what the user is aiming for (no note: lib/config-text.js)
    EXTENSION_TOKEN: extensionToken(storage),
    ANTHROPIC_API_KEY: storage.secret('ANTHROPIC_API_KEY'),
    // The user's own Claude Code answers the form when they chose it (Settings → Connections → AI); the API key otherwise.
    get aiClient() { return claudeCode.client(storage, {lane: 'page'}) || keptAnswerClient(storage); },   // the page lane: ahead of side work
    NOTION_TOKEN: notionToken,
    NOTION_APPLICATIONS_DB: ids.NOTION_APPLICATIONS_DB || '',
    NOTION_AGENT_RUNS_DB: ids.NOTION_AGENT_RUNS_DB || '',
    NOTION_PROFILE_PAGE_ID: ids.NOTION_PROFILE_PAGE_ID || '',
    NOTION_ANSWERS_PAGE_ID: ids.NOTION_ANSWERS_PAGE_ID || '',
    // extension.js reads the Profile and standard answers pages from Notion.
    JOBADABRA_KIT_MODEL: pipeline.MODELS.kit,
    // `sent`: the job of the session (or the server run) that sent it, {url, title, company}: recorded on that one, never looked up again. `orElse`: the same, used only when `url` is no tracked job.
    // Why (23 Dec 2026, owner live, 0.9.106): the page's address spelled the job differently, so a confirmed Send "isn't in your list"; the look-up also knew only the list's first 200 rows.
    markApplied: async (url, decision = '', {job: sent = null, orElse = null} = {}) => {
      const known = sent && ((!injected && viewCache.recall(storage, 'jobs')?.result?.jobs?.find(each => each.url === sent.url)) || sent);
      const job = known || (!injected && viewCache.recall(storage, 'jobs')?.result?.jobs?.find(each => each.url === url)) || await find(url)   // Why (21 Dec 2026, A102; since 23 Dec only for a sender that is not known): this read the whole job list first, 30 s in which a confirmed Send was not marked. Only the very address: a look-alike from an old list must not become Applied
        || orElse;
      // Irreversible, so what decided it and on what evidence goes to the app's log (grep 'extension' logs/app.log):
      // for a month the app could not answer "why is this Applied?" after the fact (1 Oct 2026).
      appLog('extension', `mark Applied: ${job ? job.url : url} — ${decision || 'no reason given (older extension)'}`);
      if (!job) return {ok: false, error: 'This job isn\'t in your list'};
      const owed = oweSend(storage, job, decision), sentAt = owed.at, sentOn = day(sentAt), later = sentOn !== day(Date.now()) ? {on: sentOn} : undefined;   // kept before the first write: a crash or a busy store does not lose it (owed-sends.js)
      let tried = owed.tries > 0;
      const mark = async () => {   // asked again only while the store does not say it: a first call may have been saved and its answer lost, and the mail may have moved the job on since
        if (tried && APPLIED.has(await stageOf(job.url).catch(() => ''))) return {ok: true};   // a stage that cannot be read never holds the write back: the store keeps a later one itself
        tried = true;
        return setStatus(storage, job.url, 'applied', ...(later ? [later] : []));
      };
      const result = await savedAgain(mark, {took: saved => !!saved?.ok, failed: (_, tries) => appLog('extension', `mark Applied was not saved, asked again (${tries})`), ...(wait ? {wait} : {})}).catch(error => ({ok: false, error: error.message}));
      if (!result.ok) { owedLater(storage, job.url); return {ok: false, error: result.error || 'Could not mark it Applied'}; }
      settledSend(storage, job.url);
      // The confirmation page is the submission (the extension only reports one): the session that filled that
      // form is over too, not left in Application sessions as if Claude were still on it. The "I submitted it"
      // button's own end, without pressing anything.
      submitted(job.url);
      confirmedInChrome(job.url);
      sendOwnerFor(storage).chromeEnded(job.url, 'confirmed');
      // Why (14 Dec 2026, live test): nothing pressed in the window did this, so nothing there read the list again: three jobs our servers had sent stood under "Can be applied automatically" with an Apply button.
      tellWindow('moved', ['applied']);
      // The fill's row says it was submitted (what the recap reads): the same row in every Apply mode. A row that cannot be stamped never undoes Applied.
      if (runs) await runs.receiptRun(job.url, new Date().toISOString()).then(stamped => { if (!stamped.ok) appLog('extension', `no fill row to stamp as submitted: ${job.url}`); }, error => appLog('extension', `run row not stamped as submitted: ${error.message}`));
      appliedHook({how: 'extension'});
      applicationSent();   // a Gmail check in a few minutes, for the employer's confirmation (lib/mail-after-send.js)
      noteSent(storage, job.url, sentAt);   // the Gmail check tells by it which job a receipt is about (lib/sent-jobs.js)
      try { gmailOffer.afterApply({storage, tell: tellWindow, employer: job.company}); } catch (error) { appLog('extension', `Gmail offer not made: ${error.message}`); }   // Why (2 Nov 2026, owner): the first Submit is the moment to offer Gmail; an offer that fails never undoes Applied
      const where = notionGate.notionInUse(storage) ? t('serverNotice.whereNotion') : t('serverNotice.whereApp');   // about Notion
      notify(t('serverNotice.appliedTitle', {employer: employerOf(job)}), '', {view: 'jobs', job: job.code || job.url}, 'good', {step: t('serverNotice.stepOpen')});
      return {ok: true, message: t('serverNotice.appliedMessage',{where})};
    },
    localJob: async url => { const job = await findKept(url); return job ? summary(job) : null; },
    // The extension's own decisions (worker /extension/log), cleaned at that boundary: written here so a decision made
    // in Chrome is in the app's log with everything else (1 Oct 2026: nothing recorded why a job went Applied).
    onLog: entries => {
      errorWatcher(entries);
      const receivedAt = new Date();
      for (const entry of Array.isArray(entries) ? entries : []) {
        const at = Date.parse(entry?.at);
        // Why (30 Oct 2026, ap): keep receipt-ordered prefixes for log readers, source time for spans, and a second clock only beyond 1 s skew.
        const times = Number.isFinite(at) ? {extensionAt: entry.at, ...(Math.abs(receivedAt.getTime() - at) > 1000 ? {receivedAt: receivedAt.toISOString()} : {})} : {};
        appLog('extension', `${entry?.kind || 'note'}: ${entry?.text || ''}`, {...entry?.fields, ...times});
      }
    },
    // Each AI answer for a form's questions (app-core/src/extension.js answerForm): counts and field ids only, in the log; counts only to the site.
    ownerValues: OWNER_VALUES,   // the e2e harness's list of the owner's own values (answers matching it are never typed); null outside the harness
    onAnswerCall: call => { captureAnswer(call); noteUse(storage, call.url, call.answers); },
    isPermit: label => isPermit(storage, label),   // a permit or sponsorship question is never kept open by a restore (A157, app-core/src/kept-open.js)
    askCovered: createAskCovered(storage),   // nor one a saved answer covers, once a run (A161)
    nightAnswers: async (url, fields) => {
      const job = jobOfTab(url), night = nightAnswers(url, fields, job);
      if (!night) await changedFactsFor(storage).drop(job);   // an answer whose saved fact changed is asked again (A309)
      return night || keptFormsFor(storage).answersFor(url, fields, job);
    },   // Ready to send's answers, or a restarted session's own kept form; only this tab's own job (#4905)
    onKeptChecked: (url, checked) => { keptFormsFor(storage).markChecked(url, checked, jobOfTab(url)); },   // a restored date or number checked once (app-core/src/kept-recheck.js), then trusted
    onKeptDoubted: (url, keys) => { keptFormsFor(storage).markDoubted(url, keys, jobOfTab(url)); },   // its saved fact changed: never typed until the AI has said (A328)
    onAsked: (url, said) => { keptFormsFor(storage).noteAsked(url, said, jobOfTab(url)); },   // each question's answer, so a restart gives the open ones back as they were (lib/kept-questions.js)
    onNightAnswers: counts => { appLog('fill', `answered ${counts.fromNight} of ${counts.fields} question(s) from last night's fill`, counts); },   // written only under the e2e harness (lib/live-capture.js): the asked fields and answer kinds, no values
    onAnswer: trace => {
      appLog('fill', `${NAMES[trace.engine] || 'The AI'} answered ${trace.kept} of ${trace.fields} question(s)`, trace);
      if (trace.withheld?.length) appLog('privacy', `owner's own value kept out of ${trace.withheld.length} field(s): ${trace.withheld.map(w => `${w.field} (${w.kind})`).join(', ')}`);   // field ids and kinds, never the value
      answerReporter(trace);
    },
    // The drafts' check beside a fill (app-core/src/drafts-beside.js): field ids, code words, time and cost, never a text.
    onDrafts: ({said, ms, usd}) => { appLog('fill', `Checked ${said.length} drafted answer(s) against what is saved`, {drafts: said.slice(0, 20), ms, usd}); },
    onReviewAnswer: call => { appLog('fill', `Reviewed one written answer (${call.chars} characters)`, call); },   // counts and cost only, never the text (app-core/src/written-answer.js)
    onRun: async run => {
      // A running count of forms the extension filled (technical reports' daily health line: how much it helps).
      storage.saveSettings({formsFilled: (storage.settings().formsFilled || 0) + 1});
      const offered = keptFormsFor(storage).offeredAgain(run, jobOfTab(run.pageUrl));
      if (offered) { appLog('fill', `${offered} answer(s) typed before the restart were only offered after it`); answersOffered(storeRoute(storage.settings()), offered); }
      countOpenAgain(storage, run.trace, {url: jobOfTab(run.pageUrl) || run.url});
      const job = await find(run.url).catch(() => null);
      const counted = {asks_again: 0, asks_source_had: 0};   // what this form taught and asked, in numbers (lib/learning-counts.js)
      const sourceHas = async labels => {
        const {answered, looked} = await answeredBySources(storage, labels, {url: run.url, ai: claudeAi(storage)});
        counted.asks_source_had = looked ? answered.size : undefined;
        return answered;
      };
      const added = await questions.collect(storage, run, job?.company || '', undefined, async labels => verdicts.judge(storage, labels, {facts: await factsOf(storage), answered: await verdicts.answeredOf(storage, await questions.standardAnswers(storage)),
        company: job?.company || '', url: run.url, host: hostOf(run.url), ai: claudeAi(storage), sourceHas}),
        (labels, {again}) => { counted.asks_again = again; return verdicts.record(storage, labels, {url: run.url, company: job?.company || ''}); },
        labels => notify(t('serverNotice.rememberedTitle'), t('serverNotice.rememberedBody',{count:labels.length,company:job?.company || t('serverNotice.secondEmployer')}), job?.url ? {view: 'jobs', job: job.url} : {view: 'jobs'}, 'good')).catch(error => {
        console.error('Open questions:', error.message);
        return null;   // not known, never counted as none
      });
      // Why (PR B2, owner 28 Oct 2026): what the fill's AI answered becomes one learning per topic, judged by the AI against the ones kept (lib/learnings.js).
      const learnt = await learnings.learn(storage, {answers: learnings.fromFill(run), client: engineClient(storage), owned: (await factsOf(storage).catch(() => [])).map(fact => fact.label),
        job: {company: job?.company || '', place: job?.location || ''}, propose: items => proposalReporter(items)}).catch(error => { console.error('Learnings:', error.message); return null; });
      verdicts.noteGuessed(storage, learnt?.guessed);   // first: noteLearned below keeps the cache's size
      if (learnt) verdicts.noteLearned(storage, learnt.evidence, {url: run.url, company: job?.company || ''});
      noteForm(storage, jobOfTab(run.pageUrl) || run.url, {...(added === null ? {} : {...counted, asks_added: added + (learnt?.counts.asked || 0)}),
        ...(learnt ? {learned_gained: learnt.counts.added, learned_widened: learnt.counts.extended, learned_conflict: learnt.counts.conflicts, learned_matched: learnt.counts.same} : {})});
      const seeded = await seedSalary().catch(error => { console.error('Salary seed:', error.message); return 0; });
      const taught = learnt ? learnt.counts.added + learnt.counts.extended + learnt.counts.conflicts : 0;   // the seed is Strategy's, never this employer's (Gitar on #2335)
      if (added || taught || seeded || learnt?.counts.asked) tellWindow('moved', ['open questions']);   // the Jobs page reads the answers page again (it is not re-read on every reload, 6 Oct 2026)
      if (seeded) notify(t('serverNotice.salaryTitle'), t('serverNotice.salaryBody'), {view: 'settings', section: 'profile'}, 'good');
      if (added) notify(t('serverNotice.questionTitle'), t('serverNotice.questionBody',{count:added,company:job?.company || t('serverNotice.aForm')}), job?.url ? {view: 'jobs', job: job.url} : {view: 'jobs'}, 'warn');
      reports.send(storage, run, undefined, sharedLogger, {latest: latestExtension()}).then(report => {  // each field also shows in the app reports (/telemetry)
        // A fill that failed while Chrome ran an older copy than this app ships is explained first, as its own
        // report: otherwise the fields read as "the extension can't fill these", and the cause stays invisible
        // (1 Oct 2026: a Claude session hit exactly that and filled the whole form by hand).
        const stale = staleExtension(run.debug?.version || '', latestExtension());   // the version Chrome said, not the report's "-dev" build name
        if (stale) formIssue({site: report.site, label: 'Jobadabra extension', type: 'version', reason: stale, version: report.version});
        for (const field of report?.fields || []) formIssue({site: report.site, label: field.label, type: field.type, reason: field.reason, version: report.version, ...(field.control ? {control: field.control} : {}), ...('waited_ms' in field ? {waited_ms: field.waited_ms} : {}), ...('seen' in field ? {seen: field.seen} : {})});   // control: fixed words (lib/reports.js controlOf)
      }).catch(error => console.error('Fill report:', error.message));
    },
  };
}

// onError: the port can be taken (another copy of the app, a test run); the app keeps working without
// the extension connection instead of crashing.
const hostOf = url => { try { return new URL(url).hostname; } catch { return ''; } };

// The extension version in the app's folder (the one Chrome loads unpacked): an older one in Chrome reloads itself.
export function latestExtension(read = fs.readFileSync) {
  try {
    const version = JSON.parse(read(`${pipeline.REPO}/extension/manifest.json`, 'utf8')).version || '';
    // A development copy keeps the base version in its manifest and is told the stamped one, so it reloads itself after a pull (extension/tab-report.js).
    return version && developmentCopy() ? devVersion(version, checkoutCommits(pipeline.REPO).length) : version;
  } catch { return ''; }
}

// A development copy (npm start from a checkout) has Chrome load the repo's extension/ itself, and since 13 Oct 2026 its version stays the base ("0.9"):
// the build stamps the rest (desktop/scripts/extension-stamp.mjs), so after a pull the extension cannot tell it changed. Said once per extension start,
// when a file there is newer than that start. A packaged app's copy never changes while it runs (an update brings a new stamped version).
export const developmentCopy = () => fs.existsSync(path.join(pipeline.REPO, '.git'));
export function newestExtensionFile(dir = path.join(pipeline.REPO, 'extension')) {
  let newest = 0;
  const walk = at => { for (const entry of fs.readdirSync(at, {withFileTypes: true})) {
    const file = path.join(at, entry.name);
    if (entry.isDirectory()) walk(file); else newest = Math.max(newest, fs.statSync(file).mtimeMs);
  } };
  try { walk(dir); } catch { return 0; }
  return newest;
}
export const EXTENSION_CHANGED = 'extension changed: reload it (chrome://extensions → ↻ on Jobadabra); a development copy does not reload itself';
export function extensionChangedNote({boot, version, at}, state, {latest, newest}) {
  const next = state && state.boot === boot ? state : {boot, at, told: false};
  if (next.told || !version || version !== latest || !(newest() > next.at)) return {state: next, note: ''};
  return {state: {...next, told: true}, note: EXTENSION_CHANGED};
}

// The sentence a stale copy deserves, or '' when the two agree, the copy is not older than the app's, or either is unknown. One wording for the two
// places that need it: the fill failure the app records, and the sessions page's "likely cause" line.
// The Chrome Web Store item's ID (owner, 26 Oct 2026). A store copy updates from the store by itself, after Google's review: never "reload it".
export const STORE_EXTENSION_ID = 'nmbnjhmpofifgcdalfefddbiihccogoi';
let checkedInId = '';   // the ID of the copy that last checked in (server.js, /extension/tabs)
export const noteExtensionId = id => { if (id) checkedInId = id; };
export function staleExtension(version, latest, id = checkedInId) {
  if (!version || !latest || !newer(latest, version)) return '';   // Why (10 Nov 2026, hw): until git has answered a development copy's `latest` is the bare manifest version while a reloaded copy runs a stamped one: newer, never "older"
  if (id === STORE_EXTENSION_ID) return `Chrome runs Jobadabra extension ${version} from the Chrome Web Store; this app ships ${latest}. `
    + 'Chrome updates it by itself once the store has the new version, usually within a day.';
  return `Chrome runs Jobadabra extension ${version}, older than this app's ${latest}: reload it once `
    + '(chrome://extensions → ↻ on Jobadabra); from then on it updates itself.';
}
// Apply with Claude → extension hand-off (extension/hook.js). The launcher (tools/apply-batch-claude.sh) asks
// for a ticket per job (POST /claude/ticket, from this computer, with a header web pages can't send without a
// CORS preflight this server never grants); the Claude session hands it to the extension on the form page, and
// the extension checks it here (POST /extension/ticket, with its token) before filling. Valid for 3 hours.
const tickets = new Map();
const TICKET_HOURS = 3;
export function issueTicket(job, now = Date.now()) {
  for (const [key, entry] of tickets) if (entry.expires < now) tickets.delete(key);
  const ticket = crypto.randomBytes(16).toString('hex');
  tickets.set(ticket, {job: pageKey(job), expires: now + TICKET_HOURS * 3600 * 1000});
  return ticket;
}
export function checkTicket(ticket, job, now = Date.now()) {
  const entry = tickets.get(String(ticket || ''));
  return !!entry && entry.expires > now && entry.job === pageKey(job);
}

setChangedFactsSources(storage => ({texts: () => localEnv(storage).savedPages(), ai: async () => ({client: engineClient(storage), model: pipeline.MODELS.kit})}));
