// Drawer → Documents: the job's tailored CV and its cover letter, each a card of label → value rows (Status, File, Actions). They used to sit
// inside Application → Preparation (owner, 18 Oct 2026: "New 'Documents' tab"). The CV opens in its window and saves as a file; the letter is
// the job's own (job-letter.js: copy, edit, write again) or, before one is made, the kit's. Nothing drafted: the state card with the action.
// "Tailor again" makes both again from the CV the person has now; the old CV stays, and opens, until the new one is ready. Guarded by test/unit/renderer/tailor-again.test.js.
import '../../i18n/screens-helpers.js';
import {t} from '../../i18n/index.js';
import {el, pill} from '../components.js';
import {wand} from '../magic.js';
import {tailoredNow} from '../score-gain.js';
import {stateCard} from './parts.js';
import {jobLetterView} from './job-letter.js';
import {docButton, docCard, docCopy, letterPanel, rows} from './documents-rows.js';

const POLL = 2000;   // how often a reopened tab asks whether the run ended

const tailor = (job, redraw) => async () => {
  const result = await window.pilot.tailorCv(job.code, `${job.title} · ${job.company}`, job.url).catch(error => ({ok: false, error: error.message}));
  if (result.ok) {
    tailoredNow(job, result);
    redraw();
    if (result.score) document.dispatchEvent(new CustomEvent('jobs-rerender'));   // the list's ring too (pages/jobs.js listens)
    return null;
  }
  return result.error || t('helpers.tryAgainPeriod');
};

// Tailor CV + cover letter: the primary button of a card with nothing made yet, or of a failed one (the failure shows in the Status row).
function tailorButton(job, redraw, status, label = t('helpers.tailor')) {
  const run = docButton(label, async () => {
    run.disabled = true; run.textContent = t('helpers.tailoring');
    const error = await tailor(job, redraw)();
    if (error) { run.disabled = false; run.textContent = t('helpers.tryAgain'); status.replaceChildren(pill(t('helpers.failed'), 'bad'), ` ${error}`); }
  }, true);
  return wand(run);
}

const readyStatus = () => [pill(t('helpers.ready'), 'good'), t('helpers.changesHighlighted')];

// Why (12 Dec 2026, a tester): after replacing their CV there was no way to make a tailored one again.
// The Status cell says what runs; a run still going when the tab is opened again is shown the same way (cvOf.working), so a second one cannot be started.
function againButton(job, redraw, status) {
  const busy = () => { run.disabled = true; run.setAttribute('aria-busy', 'true'); run.textContent = t('helpers.tailoring'); status.replaceChildren(pill(t('helpers.writing'), 'info'), t('helpers.cvKept')); };
  const run = docButton(t('helpers.tailorAgain'), async () => {
    busy();
    const error = await tailor(job, redraw)();
    if (error) failed(error);
  });
  const failed = error => {
    run.disabled = false; run.removeAttribute('aria-busy'); run.textContent = t('helpers.tailorAgain');
    status.replaceChildren(...readyStatus(), pill(t('helpers.failed'), 'bad'), error);   // the CV they have is still the good one
  };
  const follow = async (seen = false) => {
    const {working = false, tailorError = ''} = await window.pilot.cvOf(job.url).catch(() => null) || {};
    if (working) { if (!seen) busy(); setTimeout(() => { if (status.isConnected !== false) follow(true); }, POLL); } else if (seen) { if (tailorError) failed(tailorError); else redraw(); }
  };
  follow();
  return run;
}

/** "Tailor CV" ("Tailor again" for a tailored job) for another tab (Match): the same run as the Documents button; a failure is said in its tooltip and on the button. */
export function tailorAction(job, redraw) {
  const said = el('span', 'muted small'), box = el('span', 'score-tailor');
  box.append(tailorButton(job, redraw, said, job.tailored ? t('helpers.tailorAgain') : undefined), said);
  return box;
}

function cvCard(job, files, redraw) {
  const pairs = [];
  if (!job.tailored) {
    if (!job.code) return docCard(t('helpers.tailoredCv'), 'file', 'violet', rows([[t('helpers.status'), [pill(t('helpers.notMade'), 'warn'), t('helpers.noCode')]]]));
    const status = el('dd', 'doc-value');
    status.append(pill(t('helpers.notMade'), 'warn'), t('helpers.withLetter'));
    return docCard(t('helpers.tailoredCv'), 'file', 'violet', rowsWithStatus(status, tailorButton(job, redraw, status)));
  }
  const file = files[0];
  pairs.push([t('helpers.status'), readyStatus()]);
  if (file) pairs.push([t('helpers.file'), [el('span', 'attachment-name', file.name)]]);
  const actions = [];
  if (job.code) actions.push(docButton(t('helpers.open'), () => window.pilot.openTailoredCv(job.code), true));
  if (file?.url) {
    const save = docButton(t('helpers.saveAs'), async () => { const done = await window.pilot.jobFileSave(file.name, file.url).catch(() => null); if (done?.ok) save.textContent = t('helpers.saved'); });
    actions.push(save);
  } else if (file) actions.push(el('span', 'muted small', t('helpers.largeSave')));
  pairs.push([t('helpers.actions'), actions]);
  const list = rows(pairs);
  if (job.code) [...list.querySelectorAll('dd')].at(-1).append(againButton(job, redraw, list.querySelector('dd')));
  return docCard(t('helpers.tailoredCv'), 'file', 'violet', list);
}

// The status row and the button of a CV not made yet, in one grid: the status cell is rewritten when the tailoring fails.
function rowsWithStatus(status, action) {
  const list = rows([[t('helpers.status'), []], [t('helpers.actions'), [action]]]);
  list.querySelector('dd').replaceWith(status);
  return list;
}

// The kit's own letter, when no tailored letter exists: read-only text with Copy.
function kitLetterCard(letter) {
  return docCard(t('helpers.coverLetter'), 'mail', 'signal', rows([
    [t('helpers.status'), [pill(t('helpers.draft'), 'neutral'), t('helpers.preparedApplication')]],
    [t('helpers.text'), [letterPanel(letter)]],
    [t('helpers.actions'), [docCopy(letter, t('helpers.copy'), true)]],
  ]));
}

export function documentsTab({job, parts}, redraw) {
  const kitLetter = parts.kit?.letter || '';
  const files = parts.documents || [];
  if (!job.tailored && !kitLetter && !files.length) {
    const status = el('span');
    const run = job.code ? tailorButton(job, redraw, status) : null;
    return [stateCard({icon: 'file', title: t('helpers.notDrafted'), text: t('helpers.documentsEmpty'), actions: run ? [run] : []})];
  }
  return [cvCard(job, files, redraw), job.tailored ? jobLetterView(job) : kitLetter ? kitLetterCard(kitLetter) : docCard(t('helpers.coverLetter'), 'mail', 'signal', rows([[t('helpers.status'), [pill(t('helpers.notWritten'), 'warn'), t('helpers.letterWithCv')]]]))];
}
