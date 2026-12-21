// Settings → Apply → Filling (owner, 8 Dec 2026: "Majority of the settings should be desktop app-based not extension based"): the extension's fill switches, saved in the app's
// settings and asked by the extension on each fill (lib/fill-settings.js, extension/fill-settings.js). Test mode shows in a dev build only (data-dev-only). Guard: test/unit/main/fill-settings.test.js.
import {bindSwitch} from '../setting-save.js';
import {readinessFollows} from './consent-setting.js';

/** settings key -> its switch's id. Defaults as the extension had them: eligibility and drop-downs on, test mode off. */
export const FILL_SWITCHES = Object.freeze({checkEligibility: 'fill-eligibility', clickDropdowns: 'fill-dropdowns', testMode: 'fill-test-mode'});
/** Whether a switch shows on: takes the saved settings (window.pilot.state()) and a FILL_SWITCHES key; test mode on only when saved true, the others on unless saved false. Never throws. */
export const switchOn = (settings, key) => (key === 'testMode' ? settings?.testMode === true : settings?.[key] !== false);

/** Draws the Filling card's switches from the saved settings and saves each toggle (window.pilot.saveSettings); returns nothing. No state (the app not answering): the defaults show. */
export async function init() {
  const settings = (await window.pilot.state().catch(() => null))?.settings;
  for (const [key, id] of Object.entries(FILL_SWITCHES)) {
    const box = document.getElementById(id);
    if (!box) continue;
    box.checked = switchOn(settings, key);
    bindSwitch(box, on => window.pilot.saveSettings({[key]: on}), {target: {card: 'apply-filling'}, ...(key === 'clickDropdowns' ? {done: readinessFollows} : {})});
  }
}
