// A quiet "Report" beside a connection that did not connect, opening the report window already set for it (pages/report.js).
import {addCommand} from '../palette.js';
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {reportable, whyKey} from '../connect-report-model.js';
import {reportConnection} from './report.js';

const reportButton = (service, found) => {
  const button = Object.assign(el('button', 'secondary connect-report', t('pagesReport.connectButton')), {type: 'button'});
  button.addEventListener('click', event => { event.stopPropagation(); void reportConnection(service, found, t(`pagesReport.${whyKey(found.reason)}`)); });
  return button;
};

// The same connections outside the Connections list (setup, suggestions, pop-ups): under the line that says the try did not work.
const LINES = {'gmail-message': ['gmail', 'Gmail'], 'gmail-imap-message': ['gmail', 'Gmail'], 'google-message': ['google', 'Google Calendar'], 'set-notion-message': ['notion', 'Notion'],
  'notion-connect-message': ['notion', 'Notion'], 'telegram-message': ['telegram', 'Telegram'], 'cloud-message': ['cloud', 'GitHub']};
document.addEventListener('message-said', async ({detail: {id, tone}}) => {
  if (!LINES[id]) return;
  const line = document.getElementById(id);
  line.parentElement.querySelector(':scope > .connect-report')?.remove();
  if (tone === 'ok' || tone === 'waiting') return;
  const [connection, name] = LINES[id], found = reportable((await window.pilot.connectTries().catch(() => ({})))[connection], false);
  if (found && !line.parentElement.querySelector(':scope > .connect-report')) line.after(reportButton({id: connection, name}, found));
});

// ⌘K: the latest try that did not connect; with none, the Connections tab where each one is.
const NAMES = {gmail: 'Gmail', google: 'Google Calendar', ai: 'AI', 'linkedin-jobs': 'LinkedIn jobs', notion: 'Notion', telegram: 'Telegram', cloud: 'GitHub', 'tg-cloud': 'Telegram', extension: 'Chrome extension'};
async function reportLatest() {
  const [id, tried] = Object.entries(await window.pilot.connectTries().catch(() => ({}))).sort((a, b) => b[1].at - a[1].at)[0] || [];
  if (!tried) { document.querySelector('.nav[data-view=settings]')?.click(); document.querySelector('[data-settings-go=connections]')?.click(); return; }
  void reportConnection({id, name: NAMES[id] || id}, tried, t(`pagesReport.${whyKey(tried.reason)}`));
}
addCommand({group: 'Go to', name: () => t('pagesReport.connectCommand'), hint: '', keywords: 'report connection connect gmail linkedin notion telegram extension failed', run: () => void reportLatest()});

/** Puts "Report" beside the main button of each listed connection that was tried and did not connect. `services`: [{id, name}]; `on`: connected, by id; `lost`: on but not working. */
export async function addReportButtons(services, on, lost = {}) {
  const tries = await window.pilot.connectTries().catch(() => ({}));
  for (const service of services) {
    const found = reportable(tries[service.id], on[service.id], {lost: !!lost[service.id]}), actions = document.querySelector(`.service-card[data-service="${service.id}"] .service-actions`);
    if (!found || !actions || actions.querySelector('.connect-report')) continue;
    actions.insertBefore(reportButton(service, found), actions.querySelector('button'));
  }
}
