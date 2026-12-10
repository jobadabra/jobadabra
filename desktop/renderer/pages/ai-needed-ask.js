// The AI switch's question where an AI task starts (owner, 8 Dec 2026, point 5): Apply or any AI task whose AI cannot run answers {needsAi} (lib/ai-needed.js),
// preload.cjs holds that press and raises pilot-needs-ai; this asks "Your AI isn't working yet: <reason>. [Stay and add key] [Switch back to <previous>]".
// Switch back switches (useAiEngine: Built-in AI's kept token, or a key tested once) and the held press runs again (pilot-ai-back); Stay opens Settings → Connections → AI (pilot-ai-stay).
import {t} from '../../i18n/index.js';
import {askAiGuard} from '../ai-switch-guard.js';
import {NO_PLACE} from '../targets.js';
import {aiSwitchedElsewhere, engineName} from './ai-engine.js';

const answer = back => window.dispatchEvent(new Event(back ? 'pilot-ai-back' : 'pilot-ai-stay'));
let asking = false;
/** Starts listening. toast: the window's pop-up (pages/startup.js toastMessage); openAi: opens Settings → Connections → AI (settings.js openSetting('ai')). Returns nothing. */
export function listenForAiNeed({toast, openAi}) {
  window.addEventListener('pilot-needs-ai', event => {
    if (asking) return;   // one question at a time: every press waiting goes on with the same answer
    asking = true;
    const {reason, previous} = event.detail || {};
    const stay = () => { asking = false; answer(false); openAi(); };
    askAiGuard({reason: reason || t('aiSwitch.reasonNone'), fix: 'key', previous: previous ? engineName(previous) : '', onStay: stay, onBack: async () => {
      const result = await window.pilot.useAiEngine(previous).catch(error => ({ok: false, error: error.message}));
      if (!result?.ok) { toast({title: result?.error || t('aiSwitch.reasonNone'), body: '', tone: 'bad', target: NO_PLACE.itself}); stay(); return; }
      await aiSwitchedElsewhere();
      toast({title: t('aiSwitch.switchedBack', {name: engineName(previous)}), body: '', tone: 'good', target: NO_PLACE.itself});
      asking = false;
      answer(true);
    }});
  });
}
