// A quiet "Report" beside a connection that did not connect, opening the report window already set for it (pages/report.js).
import {addCommand} from '../palette.js';
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {reportable, whyKey} from '../connect-report-model.js';
import {reportConnection} from './report.js';
import {SERVICES} from './services-list.js';

const openReportOf = (service, found) => void reportConnection(service, found, t(`pagesReport.${whyKey(found.reason)}`));
const reportButton = (service, found) => {
  const button = Object.assign(el('button', 'secondary connect-report', t('pagesReport.connectButton')), {type: 'button'});
  button.dataset.connection = service.id;
  button.addEventListener('click', event => { event.stopPropagation(); openReportOf(service, found); });
  return button;
};

// The same connections outside the Connections list (setup, suggestions, pop-ups): under the line that says the try did not work.
const nameOf = id => SERVICES.find(service => service.id === id)?.name;   // the connection's own name, as its card says it
const LINES = {'gmail-message': 'gmail', 'gmail-imap-message': 'gmail', 'google-message': 'google', 'set-notion-message': 'notion', NOTION_TOKEN: 'notion',
  'telegram-message': 'telegram', 'tg-cloud-message': 'tg-cloud', 'cloud-message': 'cloud', 'ai-message': 'ai', 'ai-openai-message': 'ai', 'ai-gemini-message': 'ai', 'ai-openrouter-message': 'ai', 'ai-free-message': 'ai',
  ANTHROPIC_API_KEY: 'ai', OPENAI_API_KEY: 'ai', GEMINI_API_KEY: 'ai', OPENROUTER_API_KEY: 'ai', TELEGRAM_BOT_TOKEN: 'telegram'};   // the Settings key rows (connections.js alertLine)
document.addEventListener('message-said', async ({detail: {id, tone, line = document.getElementById(id)}}) => {
  if (!LINES[id] || !line) return;
  line.parentElement.querySelector(':scope > .connect-report')?.remove();
  const said = line.dataset.said = String(Number(line.dataset.said || 0) + 1);
  if (tone === 'ok' || tone === 'waiting' || !line.textContent) return;
  const connection = LINES[id], found = reportable((await window.pilot.connectTries().catch(() => ({})))[connection], false);
  if (found && line.dataset.said === said) line.after(reportButton({id: connection, name: nameOf(connection)}, found));
});

/** The same Report as a pop-up's step: {label, run} for the connection's last try, or null when there is none to report. */
export async function reportStep(id) {
  const found = reportable((await window.pilot.connectTries().catch(() => ({})))[id], false);
  return found && {label: t('pagesReport.connectButton'), run: () => openReportOf({id, name: nameOf(id)}, found)};
}

// What the Connections list last drew, so ⌘K offers only what its rows would.
let drawn = {on: {}, lost: {}, turn: 0};
async function reportLatest() {
  const tries = await window.pilot.connectTries().catch(() => ({}));
  const found = [...new Set([...Object.keys(tries), ...Object.keys(drawn.lost).filter(id => drawn.lost[id])])]
    .map(id => [id, reportable(tries[id], drawn.on[id], {lost: !!drawn.lost[id]})]).filter(([id, tried]) => tried && nameOf(id)).sort((a, b) => b[1].at - a[1].at)[0];
  if (!found) { document.querySelector('.nav[data-view=settings]:not([data-settings])')?.click(); document.querySelector('[data-settings-go=connections]')?.click(); return; }
  const [id, tried] = found;
  void reportConnection({id, name: nameOf(id)}, tried, t(`pagesReport.${whyKey(tried.reason)}`));
}
addCommand({group: 'Go to', name: () => t('pagesReport.connectCommand'), hint: '', keywords: 'report connection connect gmail linkedin notion telegram extension failed', run: () => void reportLatest()});

/** Puts "Report" beside the main button of each listed connection that was tried and did not connect. `services`: [{id, name}]; `on`: connected, by id; `lost`: on but not working. */
export async function addReportButtons(services, on, lost = {}) {
  const turn = drawn.turn + 1;
  drawn = {on, lost, turn};
  const tries = await window.pilot.connectTries().catch(() => ({}));
  if (drawn.turn !== turn) return;   // a newer drawing of the list asks for itself
  for (const old of document.querySelectorAll('.connect-report')) if (!tries[old.dataset.connection] && !lost[old.dataset.connection]) old.remove();   // connected since (a key saved)
  for (const service of services) {
    const found = reportable(tries[service.id], on[service.id], {lost: !!lost[service.id]}), actions = document.querySelector(`.service-card[data-service="${service.id}"] .service-actions`);
    actions?.querySelector('.connect-report')?.remove();
    if (found && actions) actions.insertBefore(reportButton(service, found), actions.querySelector('button'));
  }
}
