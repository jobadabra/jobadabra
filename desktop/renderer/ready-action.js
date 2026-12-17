// Applying → Ready to send: every row button shows it works while its action runs and says why when it fails (owner, 17 Dec 2026: "all the buttons I press… no loading state").
import {keepPress, pressWhile} from './press-state.js';

/**
 * One row button's action for reviewList: `key` names the press across the tab's redraws (press-state.js), so the button on screen stays disabled with the shared
 * spinner while `work` runs. A {ok: false} answer or a throw calls `failed(reason)` once. -> {made(node), run()}; run() -> work's answer, or {ok: false, error}.
 */
export function readyPress(key, work, failed = () => {}, fallbackReason = 'The action failed') {
  const guarded = async () => {
    try {
      const result = await work();
      if (result?.ok === false) throw new Error(result.error || fallbackReason);
      return result;
    } catch (error) {
      const reason = String(error?.message || error || fallbackReason);
      failed(reason);
      return {ok: false, error: reason};
    }
  };
  return {made: node => keepPress(key, node), run: () => pressWhile(key, '', guarded)};
}
