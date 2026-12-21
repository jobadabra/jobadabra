// Read-only details from the Needs you row's saved readiness check or application record.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {MODES} from '../apply-settings-model.js';
import {el, pill} from '../components.js';
import {icon} from '../icons.js';

const word = key => t(`pagesApplying.${key}`);

/** A readiness-only row has its saved check and no application mode or form progress. */
export function checkedJobDetails() {
  return {status: word('detailsNotStarted'), tone: 'neutral', mode: word('detailsCheckOnly'), step: word('detailsCheckSaved')};
}

/** Show the application's recorded mode and last saved note, even when its original form is unavailable. */
export function applicationDetails(item, [status, tone]) {
  const mode = item.background ? item.background.mode : item.kind === 'form' || item.inChrome ? 'check' : '';
  return {status, tone, mode: MODES.find(entry => entry.id === mode)?.title || word('detailsUnknown'), step: item.note?.trim() || word('detailsNoStep')};
}

/** Open a read-only summary of the selected row and return focus to its title on close. */
export function openNeedsDetails({title, company, status, tone, mode, step}, restoreFocus) {
  if (document.getElementById('needs-title-details')) return;
  const box = el('dialog', 'save-dialog panel-dialog');
  box.id = 'needs-title-details';
  const head = el('div', 'dialog-head'), heading = el('h2', '', title), close = el('button', 'secondary icon-btn');
  heading.id = 'needs-title-details-heading';
  box.setAttribute('aria-labelledby', heading.id);
  close.type = 'button';
  close.title = t('pagesCommon.close');
  close.setAttribute('aria-label', close.title);
  close.append(icon('close'));
  close.addEventListener('click', () => box.close());
  head.append(heading, close);
  const rows = el('dl', 'summary-rows');
  rows.append(el('dt', '', word('detailsStatus')), el('dd', '', pill(status, tone)),
    el('dt', '', word('detailsMode')), el('dd', '', mode),
    el('dt', '', word('detailsLastStep')), el('dd', '', step));
  box.append(head);
  if (company) box.append(el('p', 'dialog-lead', company));
  box.append(rows);
  box.addEventListener('close', () => {
    box.remove();
    restoreFocus();
  }, {once: true});
  document.body.append(box);
  box.showModal();
}
