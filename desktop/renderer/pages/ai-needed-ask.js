// The AI switch's question where an AI task starts (owner, 8 Dec 2026, point 5): Apply or any AI task whose AI cannot run answers {needsAi} (lib/ai-needed.js),
// preload.cjs holds that press and raises pilot-needs-ai; this asks "Your AI isn't working yet: <reason>" with its buttons by cause (owner, 10 Dec 2026):
// Switch back switches (useAiEngine: Built-in AI's kept token, or a key tested once) and the held press runs again (pilot-ai-back); Try again checks Claude Code / Codex once more
// ("I paid my subscription") and runs the press again; the fix opens Settings → Connections → AI and lets the press go (pilot-ai-stay).
import {t} from '../../i18n/index.js';
import {askAiGuard} from '../ai-switch-guard.js';
import {NO_PLACE} from '../targets.js';
import {aiSwitchedElsewhere, engineName} from './ai-engine.js';

const answer = again => window.dispatchEvent(new Event(again ? 'pilot-ai-back' : 'pilot-ai-stay'));
const VERIFY = {cli: 'verifyClaudeCode', codex: 'verifyCodex'};
let asking = false;
/** Starts listening. toast: the window's pop-up (pages/startup.js toastMessage); openAi: opens Settings → Connections → AI (settings.js openSetting('ai')). Returns nothing. */
export function listenForAiNeed({toast, openAi}) {
  window.addEventListener('pilot-needs-ai', event => {
    if (asking) return;   // one question at a time: every press waiting goes on with the same answer
    asking = true;
    const {reason, fix, engine, retry, previous} = event.detail || {};
    const fixIt = () => { asking = false; answer(false); openAi(); };
    const again = async () => {
      if (VERIFY[engine]) await window.pilot[VERIFY[engine]]().catch(() => null);   // the plan is checked again; main reads that answer when the press runs again
      await aiSwitchedElsewhere();
      asking = false;
      answer(true);
    };
    askAiGuard({reason: reason || t('aiSwitch.reasonNone'), fix: fix || 'choose', engine, retry: !!retry, previous: previous ? engineName(previous) : '', onFix: fixIt, onRetry: again, onBack: async () => {
      const result = await window.pilot.useAiEngine(previous).catch(error => ({ok: false, error: error.message}));
      if (!result?.ok) { toast({title: result?.error || t('aiSwitch.reasonNone'), body: '', tone: 'bad', target: NO_PLACE.itself}); fixIt(); return; }
      await aiSwitchedElsewhere();
      toast({title: t('aiSwitch.switchedBack', {name: engineName(previous)}), body: '', tone: 'good', target: NO_PLACE.itself});
      asking = false;
      answer(true);
    }});
  });
}
