// Settings → "Consent boxes": whether a fill ticks consent and data-notice boxes for the person (owner, 17 Oct 2026: on by default, a formality; the AI reads which
// box is one, extension/page/fill-checks.js). The app is the source: the extension asks it on every fill (/extension/me). Guarded by test/consent-setting.test.js.
import {t} from '../../i18n/index.js';
import {bindSwitch} from '../setting-save.js';
import {currentReadiness} from '../apply-readiness-read.js';
import {consentSettings} from '../apply-triage-mode.js';

export const consentOn = settings => settings?.acceptConsents !== false;
/** Explain the actual consent preference in the question drawer. */
export function consentHelp(settings) {
  return t(settings && consentOn(settings) ? 'pagesProfileMore.consentHelp' : 'pagesProfileMore.consentManual');
}
/** After a saved setting a consent depends on (Consent boxes, Click drop-downs): the window keeps it and every held check follows it. */
export async function readinessFollows(settings) {
  // Why (#5072 Linux CI): the extension guard imports consentOn without a renderer window, so only the screen code loads the window state.
  const {shared} = await import('./shared.js');
  shared.state.settings = {...shared.state.settings, ...consentSettings(settings)};
  for (const job of shared.allJobs) job.check = currentReadiness(job.check, shared.state.settings);
  document.dispatchEvent(new Event('readiness-changed'));
  document.dispatchEvent(new Event('jobs-rerender'));
}
export async function init() {
  const box = document.getElementById('consent-tick');
  if (!box) return;
  box.checked = consentOn((await window.pilot.state().catch(() => null))?.settings);
  bindSwitch(box, on => window.pilot.saveSettings({acceptConsents: on}), {target: {card: 'consent'}, done: readinessFollows});
}
