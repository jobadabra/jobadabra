// Drawer → Documents: the job's tailored CV and its cover letter, each a card of label → value rows (Status, File, Actions). They used to sit
// inside Application → Preparation (owner, 18 Oct 2026: "New 'Documents' tab"). The CV opens in its window and saves as a file; the letter is
// the job's own (job-letter.js: copy, edit, write again) or, before one is made, the kit's. Nothing drafted: the state card with the action.
// "Tailor again" makes both again from the CV the person has now; the old CV stays, and opens, until the new one is ready. Guarded by test/unit/renderer/tailor-again.test.js.
import '../../i18n/screens-helpers.js';
import {t} from '../../i18n/index.js';
import {el, pill} from '../components.js';
import {wand} from '../magic.js';
import {tailoringNow, tailorRun} from '../tailor-run.js';
import {stateCard} from './parts.js';
import {jobLetterView} from './job-letter.js';
import {docButton, docCard, docCopy, letterPanel, rows} from './documents-rows.js';
import {addTailorAgain} from './tailor-again.js';
import {documentsView, isCvFile} from './documents-files.js';

const tailor = (job, redraw) => async (request = {}) => {
  const result = await tailorRun(job, {request});   // 'tailor-state' draws the list's ring and the panel's header too
  if (result.ok) { redraw(); return null; }
  return result.error || t('helpers.tryAgainPeriod');
};

// Tailor CV + cover letter: the primary button of a card with nothing made yet, or of a failed one (the failure shows in the Status row).
function tailorButton(job, redraw, status, label = t('helpers.tailor')) {
  const run = docButton(label, async () => {
    run.disabled = true; run.textContent = t('helpers.tailoring');
    const error = await tailor(job, redraw)();
    if (error) { run.disabled = false; run.textContent = t('helpers.tryAgain'); status.replaceChildren(pill(t('helpers.failed'), 'bad'), ` ${error}`); }
  }, true);
  if (tailoringNow(job)) { run.disabled = true; run.textContent = t('helpers.tailoring'); }   // started by the panel's own button or the row's pill
  run.dataset.feature = 'tailor';   // feature-signals.js
  return wand(run);
}

const readyStatus = () => [pill(t('helpers.ready'), 'good'), t('helpers.changesHighlighted')];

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
  const file = files.filter(isCvFile).at(-1);   // never another file of the job: a letter is not offered as the CV
  pairs.push([t('helpers.status'), readyStatus()]);
  if (file) pairs.push([t('helpers.file'), [el('span', 'attachment-name', file.name)]]);
  const actions = [];
  if (job.code) actions.push(docButton(t('helpers.open'), () => window.pilot.openTailoredCv(job.code), true));
  // The CV on this computer, the one "Open" shows; the job's own file only when there is no job code to find it by.
  if (job.code || file?.url) {
    const save = docButton(t('helpers.saveAs'), async () => {
      const done = await (job.code ? window.pilot.tailoredCvSave(job.code) : window.pilot.jobFileSave(file.name, file.url)).catch(() => null);
      if (done?.ok) save.textContent = t('helpers.saved');
    });
    actions.push(save);
  } else if (file) actions.push(el('span', 'muted small', t('helpers.largeSave')));
  pairs.push([t('helpers.actions'), actions]);
  const list = rows(pairs);
  if (job.code) addTailorAgain({list, actions: [...list.querySelectorAll('dd')].at(-1), job, run: tailor(job, redraw), redraw});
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
  return [cvCard(job, files, redraw), job.tailored ? jobLetterView(job) : kitLetter ? kitLetterCard(kitLetter) : docCard(t('helpers.coverLetter'), 'mail', 'signal', rows([[t('helpers.status'), [pill(t('helpers.notWritten'), 'warn'), t('helpers.letterWithCv')]]])), ...documentsView(files.filter(file => !(job.tailored && isCvFile(file))))];
}
