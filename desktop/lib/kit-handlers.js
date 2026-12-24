// The application kit and tailored CVs' IPC (moved out of main.js, 8 Oct 2026): drafting a job's kit (questions, answers, cover letter) onto
// its Notion row, tailoring a CV for a job or for the top matches. It hands back prepareKitFor and tailorCv for the groups that use them
// (apply, the CV handlers). main.js passes in the services they share. Guards: the kit, tailor and apply tests in desktop/test.
import {t} from '../i18n/kit-notices.js';
import {skippedBy} from '../renderer/run-skipped.js';
import {kitChanged} from './shown-list.js';
import * as apply from './apply.js';
import * as atUpload from './cv-import-at-upload.js';
import * as claudeCode from './claude-code.js';
import * as cvlib from './cv.js';
import * as inPlace from './cv-inplace-run.js';
import * as experience from './experience.js';
import {wishOf} from './tailor-feedback.js';
import {featureUsed} from './feature-steps.js';
import * as files from './files.js';
import * as github from './github.js';
import * as storeFiles from './store/files.js';
import * as notionGate from './notion-gate.js';
import {registerJobLetterHandlers} from './job-letter-handlers.js';
import * as pipeline from './pipeline.js';
import {registerReadyHandlers} from './ready-handlers.js';
import {readinessOf} from './apply-readiness-registry.js';
import {finishJob} from './apply-tailor.js';
import * as strategy from './strategy.js';
import {log as appLog} from './log.js';
import {currentDocx} from './cv-docx.js';
import {makeDocx} from './cv-docx-tailor.js';
import {scoreAfterTailoring} from './score-after-tailoring.js';
import {trackTailoring} from './tailor-flow.js';
import {templateNote} from './cv-template-note.js';
import * as critical from './critical.js';
import {trackKit} from './everyday-flows.js';
import {runFailure} from './run-failure.js';
import {findOffice} from './office.js';
import {aiNeed} from './ai-needed.js';   // an AI that cannot run: its reason and the AI to go back to (owner, 8 Dec 2026)

const NEEDS_AI = 'Choose your AI in Settings → Connections → AI first.';
// Ready's night gets a job's kit through the app's one Apply readiness step (its kit, then its form check; spec 2026-11-07-apply-readiness-design.md, decision 3 "kit + check").
// The step is looked up when the night runs: apply-handlers.js registers it after this group. → the kit's answer, {ok, error?}.
const readyThroughStep = async (storage, job) => {
  const readiness = readinessOf(storage);
  if (!readiness) return {ok: false, error: 'Apply readiness is not ready yet.'};
  return (await readiness.applyReadiness({...job, title: [job.title, job.company].filter(Boolean).join(' · ')}, {notices: 'failures'})).kit;   // a failure is said, as the night's old direct draft did
};
// Why (#3463): quiet errors feed Apply/pipeline output, so only UI calls resolve display wording while canonical flow values stay unchanged.
const displayError = (quiet,key,canonical) => quiet ? canonical : t(key);
// Why (#3463): select trusted Mac/PC wording before interpolation so personal/provider values are never rewritten.
const localCvNote = () => t(process.platform === 'win32' ? 'kitNotice.onlyPC' : 'kitNotice.onlyMac');

// The answer of a draft the computer's sleep cut off (lib/run-failure.js aroundSleep), which its caller makes once more (`again`); null for any other ending.
const cutBySleep = (again, exit, lines, slept) => (again && exit !== 0 && runFailure({code: exit, tail: lines, slept})?.aroundSleep
  ? {ok: false, ineligible: '', slept: true, error: lines.filter(Boolean).at(-1) || ''} : null);

/** Why the engine stopped a job, in words: a stopped run's last ⚠️ line (src/daily_modes.py prepare_mode); '' for a crash or a run that worked. */
export function stoppedWith(exit, lines) {
  if (exit !== pipeline.JOB_STOPPED) return '';
  return (lines.filter(line => line?.startsWith('⚠️')).at(-1) || '').replace(/^⚠️\s*/, '');
}

/**
 * The kit's "Not eligible" verdict in the engine's printed lines, as `Not eligible: <reason>`, or undefined.
 * Why (8 Nov 2026, owner screenshot: three drafted jobs all ended "Kit prepared", nothing started): the engine prints a bold "Not eligible" header with the reason on the next line (src/ai/kit.py telegram_messages), no colon, since 5 Oct 2026 (8ef8e935); looking only for "Not eligible:" never matched, so an ineligible kit was reported as prepared.
 */
export function notEligibleIn(lines) {
  const plain = lines.map(line => String(line ?? '').replace(/<[^>]+>/g, '').replace(/&(amp|lt|gt|quot|#x27);/g, (_, name) => ({amp: '&', lt: '<', gt: '>', quot: '"', '#x27': "'"})[name]).trim());   // the engine escapes the note (kit.py html.escape)
  const at = plain.findIndex(line => line === 'Not eligible');
  if (at < 0) return undefined;
  const next = plain.slice(at + 1).find(Boolean) || '';
  return KIT_HEADINGS.includes(next) ? 'Not eligible:' : `Not eligible: ${next}`;   // an empty note: the next kept line is the next section's heading, not a reason
}
const KIT_HEADINGS = ['Check before sending', 'Lead with', 'Cover letter'];

export function registerKitHandlers(ctx) {
  const {DEMO, aiReady, allowanceBlock, app, ipcMain, keepLook, log, needsNotion, notify, openTailoredCv, pageImages, powerMonitor, printPdf, readCvPdf, renderDocx, shell, storage, syncJobs = github.syncDatabase, engineRun = pipeline.run, track} = ctx;
  registerReadyHandlers({ipcMain, notify, shell, storage, app, powerMonitor, prepare: {kit: job => readyThroughStep(storage, job), cv: (code, name) => tailorCv(code, name, {show: false, quiet: true})}});   // Ready to send (the owner's install only): the card beside Tailor on Actions, its calls in lib/ready-handlers.js
  const {makeFor: makeJobLetter} = registerJobLetterHandlers({DEMO, ipcMain, printPdf, shell, storage});   // the job's own cover letter, made after its CV
  // The application kit: the form's questions (read from the ATS), an answer for each and a cover letter,
  // saved on the job's Notion Applications row (Stage Kit ready). Apply needs one.
  // No AI ready: the window's own press answers the reason and the AI to go back to, so it asks the AI switch's question (lib/ai-needed.js); a quiet run gets the canonical words.
  const noAi = quiet => (!quiet && aiNeed(storage)) || {ok: false, error: displayError(quiet,'kitNotice.needsAI',NEEDS_AI)};
  const prepareKitFor = async (code, name = 'this job', {quiet = false, silent = false, again = false} = {}) => {   // `again`: the caller asks once more when the computer's sleep cut the draft off, so that try says nothing
    const gate = needsNotion('prepare');
    if (gate) return gate;
    const blocked = await allowanceBlock();
    if (blocked) return blocked;
    // Why (5 Nov 2026, owner: "Confirm during the build that the computer has the AI it needs"; 8 Dec 2026, AI switch point 5): no engine work starts without a ready AI. A press from the window answers the reason and the AI to go back to (lib/ai-needed.js), so the window asks "Your AI isn't working yet" with Stay / Switch back; a quiet pipeline run keeps its canonical words.
    if (!aiReady()) return noAi(quiet);
    // Why (5 Nov 2026, owner: "One press, on this computer"): Apply prepares here even with Always on, so the form opens from the same press. The AI key GitHub uses is copied from this computer.
    // Why (5 Nov 2026, #3297 follow-up): an Always on search fills GitHub's job database; the copy here can lag up to 5 minutes, and a job missing from it is drafted with no posting text.
    if (storage.settings().cloud?.repo) await syncJobs(storage).catch(error => log(`Cloud job list: ${error.message}`));
    // Quietly: the result comes as a notification (and the row's Apply), not as log output.
    const lines = [];
    const {code: exit, result, slept} = await trackKit(quiet ? 'batch' : 'you', async said => {   // Flow health
      let ran;
      try { ran = await engineRun(storage, pipeline.dailyArgs(storage, {mode: 'prepare', job: code}), line => lines.push(line), pipeline.triggerEnv('you')); }
      finally { kitChanged(storage); }   // also when the run throws: it may have written the kit first
      said(ran.code, lines, ran.result, ran.slept);
      return ran;
    });
    const stopped = stoppedWith(exit, lines);
    if (stopped) {
      // The engine's AI stop is already shown with Fix in Settings by the shared pause handler.
      const skipped = skippedBy(lines);   // its sentence names the job and is the whole message
      if (quiet && !silent && !result?.ai?.stopped) notify(t('kitNotice.prepareFailedTitle'), skipped || t('kitNotice.nameReason',{name,reason:stopped}), {view: 'jobs', job: code}, 'bad');   // a batch that started other jobs still says it; Apply readiness (silent) says it on the job's own line
      return {ok: false, stopped: true, error: skipped || `${name}: ${stopped}`};
    }
    const cut = cutBySleep(again, exit, lines, slept);
    if (cut) return cut;
    const ineligible = notEligibleIn(lines);
    if (quiet) {
      if (exit === 0) track('kit_prepared', {});
      return {ok: exit === 0, ineligible: ineligible || '', ...(exit !== 0 ? {error: lines.filter(Boolean).slice(-1)[0] || 'Application kit could not be prepared.'} : {})};
    }  // Why (7 Nov 2026, #3424): Apply needs eligibility and preparation errors to report each drafted job accurately.
    if (exit !== 0) notify(t('kitNotice.prepareFailedTitle'), t('kitNotice.nameReason',{name,reason:lines.filter(Boolean).slice(-1)[0] || t('kitNotice.unexpected')}), {view: 'jobs', job: code}, 'bad');
    else notify(t('kitNotice.preparedTitle'), ineligible ? t('kitNotice.preparedIneligible',{name,reason:ineligible.trim()}) : t('kitNotice.preparedBody',{name}), {view: 'jobs', job: code}, 'good');
    if (exit === 0) track('kit_prepared', {});
    return {ok: exit === 0, ineligible: ineligible || ''};
  };
  const tracked = (code, name, options) => trackTailoring('tailor', options.quiet ? 'batch' : 'you', flow => tailorOne(flow, code, name, options));   // Flow health
  // Why (14 Dec 2026, Flow health: a Tailor CV cut off by "app-closed"): the quit question did not know of it, so a quit lost the CV without a word. A quiet one belongs to work that has its own line there.
  const tailorCv = (code, name = 'this job', options = {}) => (options.quiet ? tracked(code, name, options) : critical.during('Tailoring your CV', () => tracked(code, name, options)));
  const finish = (job, name) => finishJob(job, {kept: () => cvlib.load(storage, job.code)?.cv, posting: () => pipeline.posting(storage, job.code), letter: makeJobLetter, both: () => tailorCv(job.code, name, {show: false, quiet: true})});   // the schedule's
  // Tailored CV for one job: base CV (imported from the CV PDF the first time) + the posting -> Claude ->
  // checked -> PDF. A fixed-page design that overflows gets one second try with that feedback.
  // clean-code-ok: Why (12 Dec 2026): the function is as complex as before (52); only its head changed, to take the person's request (lib/tailor-feedback.js); splitting it is its own refactor.
  const tailorOne = async (flow, code, name, {show = true, quiet = false, request = {}}) => {
    const key = storage.secret('ANTHROPIC_API_KEY'), ai = claudeCode.client(storage);
    flow.step('cv');
    if (!key && !ai) { flow.why('no-ai'); return noAi(quiet); }
    try {
      const current = await atUpload.currentCv(storage, {client: ai, key, look: keepLook}), main = current.cv;
      if (!main) { flow.why('no-cv'); return {ok: false, error: displayError(quiet,'kitNotice.addCV','Add your CV (PDF or Word) in Settings first.')}; }
      let cost = current.usd;
      flow.step('posting');
      const job = await pipeline.posting(storage, code);
      if (!job.ok) { flow.why('no-posting'); return {ok: false, error: job.error}; }
      const base = experience.withExtras(storage, main);   // the main CV + the bank's extra bullets (same jobs and dates)
      const {profile} = await strategy.profileTexts(storage);
      // The person's own PDF edited in place when it can be (same design, fonts and pages); otherwise today's template.
      const own = readCvPdf ? await inPlace.prepare(storage, base, readCvPdf) : {why: 'no PDF reader', code: 'no-reader'};
      if (own.why) appLog('cv', 'tailored CV from the template', {code, why: own.why});
      let template = own.why ? own.code : '';   // why this CV comes from the template (cv-inplace-run CODES): the record keeps it, the flow report counts it
      // request: what the person asked of this CV (Documents → "Tell the AI what to change"). Their words reach the AI inside the same limits: the checks below (applyTailoring) hold either way.
      const wish = wishOf(request);
      let feedback = wish.asked, result, applied, printed, edited = null;
      const about = await cvlib.aboutFor(storage);   // read once, for both attempts
      for (let attempt = 0; attempt < 2; attempt++) {
        flow.step('write');
        const answer = await cvlib.tailor(storage, job, key, {client: ai, feedback, base, room: own.room, about});   // Why (owner, 28 Oct 2026, About you D1c): the prompt takes the About you bundle, not the whole Profile (salary stays out)
        cost += answer.usd;
        result = answer.result;
        flow.step('check');
        applied = cvlib.applyTailoring(base, result, `${profile} ${experience.knownText(storage, main)}`);
        flow.step('print');
        if (own.doc) {
          // A Word CV: its own .docx edited and drawn again (lib/cv-docx-tailor.js); else, or when that fails, its PDF edited in place.
          const docx = renderDocx && currentDocx(storage);
          edited = docx ? await makeDocx(storage, docx, applied, base, {readPdf: readCvPdf, renderDocx, soffice: findOffice(storage.path('office'))}) : null;
          if (edited?.why) appLog('cv', 'Word CV not edited, its PDF is', {code, why: edited.why});
          if (!edited || edited.why) edited = await inPlace.make(own, base, applied, {cacheDir: storage.path('fonts')});
          if (!edited.why) { applied = {...applied, warnings: edited.warnings, review: edited.review}; printed = {pdf: edited.pdf, overflow: []}; template = ''; break; }
          appLog('cv', 'tailored CV from the template', {code, why: edited.why});
          template = edited.code || 'write-failed';
          edited = null;
        }
        printed = await printPdf(cvlib.writeHtml(storage, applied.cv, `${code}.html`));
        if (!printed.overflow.length) break;
        feedback = `${wish.again}Your last version didn't fit on page ${printed.overflow.join(', ')}: make the bullets on that page shorter or drop one, so it fits.`;
        if (attempt === 1) applied.warnings.push(`Page ${printed.overflow.join(', ')} is too full and its end is cut off: tailor again, or shorten it by hand.`);
      }
      const record = {job: {code, title: job.title, company: job.company, url: job.url}, createdAt: new Date().toISOString(),
        model: cvlib.MODEL, usd: Math.round(cost * 100) / 100, changes: result.changes, warnings: applied.warnings, cv: applied.cv, review: applied.review, result, ...wish.kept,
        ...(edited ? {inPlace: edited.inPlace} : {}), ...(template ? {template} : {})};
      cvlib.save(storage, code, record, printed.pdf);
      flow.done(template && `template-${template}`);
      if (template) templateNote(storage, template, notify);   // a PDF that truly can't be edited: said once (lib/cv-template-note.js)
      if (edited) try { cvlib.savePages(storage, code, await pageImages(cvlib.pdfPath(storage, code), edited.inPlace.pages.length)); }
      catch (error) { appLog('cv', 'review pages not drawn', {code, error: error.message}); }
      const scoring = scoreAfterTailoring(storage, job.url, {anew: wish.anew});   // beside the letter, so the person waits for neither twice
      // The job's cover letter with it (kit's or drafted from this CV); a failure leaves the CV standing and is said in the notification.
      const letter = await makeJobLetter({...job, code}, applied.cv);
      cost += letter.usd || 0;
      // Notion too, on the job's Applications row (the PDF isn't only on this Mac); no row yet -> said below.
      // With the data on this Mac (lib/store) the PDF is kept here only, and nothing is said about Notion.
      const notionStore = notionGate.notionInUse(storage);
      const fileName = `CV · ${job.company} · ${job.title}.pdf`.replace(/[/\\:]/g, '-');
      let inNotion = false, kept = false;
      if (notionStore) try {
        inNotion = await files.tailoredToApplication(storage.secret('NOTION_TOKEN'), storage.settings().notionIds?.NOTION_APPLICATIONS_DB,
          job.url, cvlib.pdfPath(storage, code), fileName);
      } catch (error) { console.error(`Tailored CV not saved to Notion: ${error.message}`); }
      // Any other store keeps it on the job itself (lib/store/files.js attachToJob), so the job page lists it and a move to Notion carries it.
      else try {
        kept = await storeFiles.attachToJob(storage, job.url, cvlib.pdfPath(storage, code), {name: fileName});
        appLog('cv', kept ? 'tailored CV kept on the job' : 'tailored CV not on a job yet', {code});
      } catch (error) { appLog('cv', 'tailored CV not kept on the job', {code, error: error.message}); }
      if (!quiet) notify(t('kitNotice.cvReadyTitle'), t('kitNotice.cvReadyBody',{name,
        changes:t('kitNotice.changesCount',{count:result.changes.length}),warnings:applied.warnings.length ? t('kitNotice.warningsSuffix',{count:applied.warnings.length}) : '',
        letter:letter.ok ? t('kitNotice.letterMade') : t('kitNotice.letterFailed',{reason:String(letter.error || '').slice(0,80)}),
        location:!notionStore ? '' : inNotion ? t('kitNotice.savedNotion') : localCvNote()}), {view: 'jobs', job: code}, 'good');   // about Notion
      if (show) openTailoredCv(code);   // from the form's panel the window stays behind: the person is on the form, the notification says it is ready
      return {ok: true, usd: Math.round(cost * 100) / 100, letter: letter.ok, ...await scoring};
    } catch (error) {
      flow.why(error);
      if (!quiet) notify(t('kitNotice.cvFailedTitle'), t('kitNotice.nameReason',{name,reason:error.message}), {view: 'jobs', job: code}, 'bad');
      return {ok: false, error: error.message, ...(error?.final === true ? {final: true} : {})};   // final: the AI cannot go on (no credit, a refused key): an Apply batch stops on it (lib/apply-batch-state.js)
    }
  };
  // The window's 'tailorCv' is answered in cv-handlers.js: it also marks the job as being tailored for the form's panel and restarts the job's open form when done.
  // Tailor CVs for top matches (Actions): the best N open jobs without a tailored CV, one after another (about 1-2 minutes each),
  // so the form needs no wait for it. One notification at the end; each CV is listed on its job as 📄 Tailored CV to check.
  // codes: the jobs ticked in the Jobs list (Tailor for selected, 4 Dec 2026): exactly those, not the top N.
  ipcMain.handle('tailorTop', async (_, count, codes) => {
    const chosen = Array.isArray(codes) && codes.length ? codes.map(String) : null;
    const n = Math.max(1, Math.min(10, Number(count) || 5));
    const gate = needsNotion('tailor');
    if (gate) return gate;
    const blocked = await allowanceBlock();
    if (blocked) return blocked;
    appLog('cv', 'tailor top matches', {asked: chosen ? chosen.length : n, by: 'you', picked: !!chosen});
    // Which jobs: the ones ticked (Tailor for selected) or the top N without a tailored CV; the words each case says.
    const which = chosen
      ? {reading: `Reading the ${chosen.length} job${chosen.length === 1 ? '' : 's'} you picked…`, pick: jobs => apply.pickChosen(jobs, chosen), none: () => 'The jobs you picked are no longer in your list.', whose: 'the jobs you picked'}
      : {reading: `Finding your ${n} best matches without a tailored CV…`, pick: jobs => apply.pickUntailored(jobs, n), none: jobs => apply.nothingToTailor(jobs), whose: 'your best matches'};
    // A tracked task like a Jobs check: the banner, a live log, a row in Recent activity and the result line. Started, not awaited: the window follows it.
    pipeline.work(storage, 'tailor', log, async (tee, signal) => {
      let done = 0, failed = 0, usd = 0;
      const tailored = [];
      tee(which.reading);   // reading the job list takes a few seconds: the banner is already up
      const jobs = (await (chosen ? apply.onlyThese(pipeline.jobs, chosen) : pipeline.jobs)(storage)).jobs;   // the ticked jobs, past the first 200 rows too (Gitar on #4517)
      const picked = which.pick(jobs);
      appLog('cv', 'tailor top matches picked', {asked: n, jobs: picked.length});
      if (!picked.length) {
        const none = which.none(jobs);
        tee(none); tee('<<<message'); tee(none); tee('message>>>');
        return {ok: true, made: 0};   // nothing to do is not a failure, and it made no CV: its row links to none (#3639)
      }
      tee(`Tailoring ${picked.length} CV${picked.length === 1 ? '' : 's'} for ${which.whose} (1-2 minutes each)`);
      for (const [index, job] of picked.entries()) {
        if (signal?.aborted) break;   // Stop: the CV being written is finished (its AI call is paid for), no next one starts
        tee(`Tailoring ${index + 1} of ${picked.length}: ${job.title} · ${job.company}`);
        const result = await tailorCv(job.code, `${job.title} · ${job.company}`, {show: false, quiet: true});
        if (result.ok) { done++; usd += result.usd || 0; tailored.push(job); tee(`  ✓ ${job.title} · ${job.company}`); } else {
          failed++;
          tee(`  ✗ ${job.title} · ${job.company}: ${String(result.error || 'something went wrong').slice(0, 120)}`);
          appLog('cv', 'tailor top matches: one failed', {job: job.code, reason: String(result.error || '').slice(0, 80)});
        }
      }
      if (done) featureUsed('tailor');   // the person's own press; a CV tailored on the way to an application does not come here
      appLog('cv', 'tailor top matches done', {done, failed, usd: Math.round(usd * 100) / 100});
      const text = `Tailored ${done} of ${picked.length} CV${picked.length === 1 ? '' : 's'}${failed ? `, ${failed} failed` : ''}. Open each job's 📄 Tailored CV and cover letter to check them before you apply.`;
      tee(text);
      // The card (renderer/kits-ready.js reads this shape): the count, then each tailored job's title with its link, and its company.
      tee('<<<message');
      if (tailored.length) {
        tee('✂️ Tailored CVs + cover letters ready');
        tee(`${done} of ${picked.length} tailored${failed ? ` · ${failed} failed` : ''} · check each before you apply`);
        for (const job of tailored) { tee(''); tee(`${job.title} (${job.url})`); tee(job.company); }
      } else tee(text);
      tee('message>>>');
      return {ok: done > 0, made: done};
    }).catch(error => log(`Tailor CVs failed: ${error.message}`));
    return {ok: true, started: true, text: 'Tailoring started.'};
  });
  return {prepareKitFor, tailorCv, finishJob: finish};   // the groups that draft a kit or tailor a CV on the way (apply, the CV handlers) use these
}
