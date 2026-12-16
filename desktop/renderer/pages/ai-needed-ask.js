// The AI switch's question where an AI task starts (owner, 8 Dec 2026, point 5): Apply or any AI task whose AI cannot run answers {needsAi} (lib/ai-needed.js),
// preload.cjs holds that press and raises pilot-needs-ai; this asks "Your AI isn't working yet: <reason>" with one button, Fix in Settings (owner, 11 Dec 2026: "just
// redirect the user to Settings and let him test there the connections"): it opens Settings → Connections → AI and lets the press go (pilot-ai-stay). An AI held by the stop its
// last call kept (lib/ai-paused.js) also gets Try again (owner, 17 Dec 2026: "Add Try again"): the same press runs again (pilot-ai-retry).
import {t} from '../../i18n/index.js';
import {askAiGuard} from '../ai-switch-guard.js';
import {stopReason} from '../../i18n/ai-stop-words.js';
import {getLocale} from '../../i18n/index.js';

let asking = false;

/** Starts listening. openAi: opens Settings → Connections → AI (settings.js openSetting('ai')). Returns nothing. */
export function listenForAiNeed({openAi}) {
  window.addEventListener('pilot-needs-ai', event => {
    if (asking) return;   // one question at a time: every press waiting goes on with the same answer
    asking = true;
    askAiGuard({reason: event.detail?.reason || t('aiSwitch.reasonNone'), where: 'task', retry: !!event.detail?.held, onFix: () => {
      asking = false;
      window.dispatchEvent(new Event('pilot-ai-stay'));
      openAi();
    }, onRetry: () => {   // Try again (owner, 17 Dec 2026): the press runs again with one real AI call (preload.cjs pilot-ai-retry)
      asking = false;
      window.dispatchEvent(new Event('pilot-ai-retry'));
    }});
  });
}

// Why (17 Dec 2026, owner: "always, no matter where we are in the app/process, as long as we detected this, to pop up this problem to the user, as it's a real blocker"; "Build it"):
// any AI call that stopped for good (lib/app-allowance.js tellStop) opens "The AI isn't working" on whatever screen is open, once per stop; a stop kept while the window was
// closed is said when it opens. Try again tests the AI with one call (useAiEngine) and says again if it still fails; Use Built-in AI switches; Fix in Settings opens AI.
let said = '';
/** Starts listening for AI stops (window.pilot.onAiStopped: {engine, reason} in the person's words) and says a stop kept before the window opened.
 * openAi: opens Settings → Connections → AI; builtIn(): the Built-in AI's name for its button; settings(): the window's settings (aiEngine, aiPaused). Returns nothing;
 * a failed Try again or switch says the stop again with its error. */
export function listenForAiStops({openAi, builtIn = () => '', settings = () => ({})}) {
  const show = stop => {
    if (!stop?.reason || said === stop.engine + stop.reason) return;
    said = stop.engine + stop.reason;
    const again = answer => { if (!answer?.ok) show({engine: stop.engine, reason: answer?.error || stop.reason}); };
    // Closed in any way, the same stop may come back later (credit topped up, then spent again): main tells each new stop once (lib/ai-paused.js), so it is said again then.
    const closed = then => (...args) => { said = ''; return then(...args); };
    askAiGuard({reason: stop.reason, where: 'stopped', builtIn: stop.engine === 'free' ? '' : builtIn(), onFix: closed(openAi),
      onRetry: closed(() => window.pilot.useAiEngine(stop.engine).then(again, again)), onBuiltIn: closed(() => window.pilot.useAiEngine('free').then(again, again))});
  };
  window.pilot.onAiStopped?.(show);
  const kept = settings()?.aiPaused;   // a stop the app kept before this window opened
  if (kept?.engine && kept.engine === settings()?.aiEngine) show({engine: kept.engine, reason: stopReason(kept, getLocale())});
}
