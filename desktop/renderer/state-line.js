// One service's state as a pill: "Connected · v0.9.795 · up to date", Checking…, Not connected. Drawn by Settings → Connections, Overview, Diagnostics and the extension's own card.
// Guard: desktop/test/unit/extension/extension-state-pill.test.js.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {el} from './components.js';
import {icon} from './icons.js';
import {TONES} from './toast-tone.js';

/** One state pill. tone: '' the state's own look (green when on), 'warn' or 'info' for one that is on and still not fine (extension-update-view.js standingTone). */
export function stateLine(on, detail = '', checking = false, words = '', tone = '') {
  if (checking) {
    const line = el('span', 'service-state is-checking');
    line.append(el('span', 'spinner'), t('pagesCommon.checking'));
    return line;
  }
  const line = el('span', `service-state${on ? ` is-${tone || 'on'}` : ''}`);
  const text = on ? `${t('pagesSetup.connected')}${detail ? ` · ${detail}` : ''}` : (words || t('pagesCommon.notConnected'));
  line.append(icon(on ? TONES[tone || 'good'] : 'info'), el('span', 'service-state-text', text));  // long details end in "…"
  line.title = text;
  return line;
}
