// Application → Submitted: what was actually sent, from the application's frozen record (renderer/job-page-view.js submittedOf): when it was
// recorded and how the answers were captured, the answers and cover letter as sent (an edit from the draft is marked), the CV version and the
// files. It never changes when the kit or CV are edited afterwards. No record: "Not submitted yet", or, for a job marked applied, "No
// application snapshot captured". Opening the employer's page is not proof of submission: only a recorded submission shows here.
import '../../i18n/screens-helpers.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {answerRow, columns, copyButton, detailList, section, signCard} from './parts.js';
import {documentsView} from './documents-files.js';

export function submittedView({parts, page}) {
  const sent = parts.submitted;
  if (!sent) {
    return [page?.app?.applied_on
      ? signCard({icon: 'info', title: t('helpers.noSnapshot'), text: t('helpers.noSnapshotText')})
      : signCard({icon: 'file', title: t('helpers.notSubmitted'), text: t('helpers.notSubmittedText')})];
  }
  const drafts = sent.captured === 'Kit draft';   // a record from before the form itself was kept (A211): its answers and letter were drafted, and nobody knows what was sent
  const title = sent.when ? t('helpers.submittedWhen', {when: sent.when}) : t('helpers.submitted');
  const status = signCard({sign: drafts ? 'warn' : 'good', title, text: drafts ? t('helpers.draftsOnly') : t('helpers.snapshotImmutable')});
  const main = [];
  // Why (owner, 23 Dec 2026, "All, never ask"): what the Consent boxes setting accepted for the person is listed apart, in its full words.
  const accepted = how => sent.answers.filter(item => item.accepted === how), answers = sent.answers.filter(item => !item.accepted);
  if (answers.length) main.push(section(t(drafts ? 'helpers.draftedAnswers' : 'helpers.answersSent'), answers.map(item => answerRow({...item, note: item.edited ? t('helpers.editedDraft') : ''}))));
  else if (!sent.answers.length) main.push(section(t('helpers.answersSent'), [el('p', 'muted', sent.note || t('helpers.noCapturedAnswers'))]));
  // 'filling': the form could not be read at Send (an earlier step), so it is only said to be ticked while filling.
  for (const [how, title, text] of [['sent', 'helpers.acceptedForYou', 'helpers.acceptedForYouText'], ['filling', 'helpers.tickedFilling', 'helpers.tickedFillingText']]) {
    if (accepted(how).length) main.push(section(t(title), [el('p', 'muted', t(text)), ...accepted(how).map(item => el('article', 'jd-answer', item.question))]));
  }
  if (sent.letter) {
    const box = el('div', 'jd-box is-letter');
    box.append(...sent.letter.split(/\n\s*\n/).map(text => el('p', '', text)));
    main.push(section(t(drafts ? 'helpers.draftedLetter' : 'helpers.letterSent'), [box], copyButton(sent.letter)));
  }
  const facts = sent.facts.map(([label, value]) => [label, String(value).replace(/ · [0-9a-f]{10}$/, '')]);   // a CV's name, without the engine's own version mark
  return [status, columns(main, [...documentsView(parts.documents || [], t('helpers.documents')), ...(facts.length ? [section(t('helpers.details'), [detailList(facts)])] : [])])];
}
