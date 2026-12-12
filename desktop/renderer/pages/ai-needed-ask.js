// The AI switch's question where an AI task starts (owner, 8 Dec 2026, point 5): Apply or any AI task whose AI cannot run answers {needsAi} (lib/ai-needed.js),
// preload.cjs holds that press and raises pilot-needs-ai; this asks "Your AI isn't working yet: <reason>" with one button, Fix in Settings (owner, 11 Dec 2026: "just
// redirect the user to Settings and let him test there the connections"): it opens Settings → Connections → AI and lets the press go (pilot-ai-stay).
import {t} from '../../i18n/index.js';
import {askAiGuard} from '../ai-switch-guard.js';

let asking = false;

/** Starts listening. openAi: opens Settings → Connections → AI (settings.js openSetting('ai')). Returns nothing. */
export function listenForAiNeed({openAi}) {
  window.addEventListener('pilot-needs-ai', event => {
    if (asking) return;   // one question at a time: every press waiting goes on with the same answer
    asking = true;
    askAiGuard({reason: event.detail?.reason || t('aiSwitch.reasonNone'), where: 'task', onFix: () => {
      asking = false;
      window.dispatchEvent(new Event('pilot-ai-stay'));
      openAi();
    }});
  });
}
