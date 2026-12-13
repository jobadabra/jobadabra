// The Profile's older "Work mode" goal, moved once into the Locations card's first question ("Remote or on-site?", Search settings' Remote jobs), the one place it is asked since
// 14 Dec 2026 (owner: "Yes, all 3", one of them: remove "Work mode" from Main goals, "migrate any saved Work mode into it when the card has no answer yet").
// The Profile row stays as text; with an answer on the card the score reads a plain mode from there only (src/ai/locations.py); one that says more is a rule on the Job preferences card. Guarded by test/unit/main/work-mode-move.test.js.
import {remoteChoiceOf, remoteWordsOf, workModeText} from '../renderer/remote-word.js';

/** The card's words for a saved Work mode: ["No"] (on-site, hybrid) or ["Remote only", "Anywhere"]; null for both (the card's own default) and for text that says more than modes
 *  ("Hybrid, 2 days", "no remote"), which stays the person's own rule on the Job preferences card: never a guess. */
export function wordsOfWorkMode(text) {
  const {modes, plain} = workModeText(text);
  return plain && modes.length === 1 ? remoteWordsOf({mode: modes[0]}) : null;
}

const answer = storage => { try { return remoteChoiceOf(JSON.parse(storage.readText('config/search.json') || '{}').remote_jobs); } catch { return {}; } };   // unreadable settings: nothing is written

/** Saves the older Work mode as the card's answer when it has none. The settings are read from their page first: an answer given on another computer wins. -> the choice saved, or null. */
export async function moveWorkMode(storage, said, {editLists, deps}) {
  const words = wordsOfWorkMode(said);
  if (!words || answer(storage)) return null;
  await deps.run(storage, ['src.notion.search_settings', 'sync']);
  if (answer(storage)) return null;
  await editLists(storage, {remote: {set: words}}, deps);
  return remoteChoiceOf(words);
}
