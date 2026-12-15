// The window's questions about feature hints and the day's one unasked thing (lib/feature-hints.js has the rules): one channel, fixed shapes. In the demo and in picture runs nothing is hinted, and the window's own slot decides alone (null).
// Guard: test/unit/main/feature-hints.test.js.
import {factsOf} from './base-facts.js';
import {createFeatureHints} from './feature-hints.js';
import {createDiscovery} from './discovery-popups.js';
import {lookup as packLookup} from './aliases.js';
import {ownBoards} from './job-boards-handlers.js';
import {featureUsedEver, featureUses, setDayFree, setHinted} from './feature-steps.js';
import {takeUpdate} from './just-updated.js';
import {setWeekly} from './weekly-line.js';

/** Registers the channel `discovery` on ipcMain (its asks are listed above its handler). -> {used(secs)}: takes the window's active seconds, for the "turn on a feature" pop-ups' hour of use (lib/jobs-handlers.js usage). */
export function registerDiscoveryHandlers({DEMO, ipcMain, storage, track, env = process.env, facts = () => factsOf(storage)}) {
  const asked = DEMO && env.JOBADABRA_DEMO_HINTS === '1';   // integration/app/screen-feature-hints.test.js: the real picker on the demo's data, where no feature was used and nothing is sent
  const steps = asked ? {isUsed: () => false, uses: () => 0} : {isUsed: featureUsedEver, uses: featureUses};
  const hints = !asked && (DEMO || env.JOBADABRA_SMOKE) ? null : createFeatureHints({storage, steps, ...(asked ? {} : {track})});
  if (hints) { setHinted(hints.hinted); setDayFree(hints.free); }
  // Your details are read only when a fact hint could show, so a page change costs no store read; a failed read hints at no fact.
  const heldNow = async place => (place === 'jobs' && hints.asksFact() ? (asked ? [] : await facts().catch(() => null)) : null);
  setWeekly(hints && !asked ? {pick: () => hints.weekly(() => facts().catch(() => null)), sent: hints.weeklySent} : null);
  // The pop-ups that invite the person to turn a feature on (lib/discovery-popups.js), on the same day as the hints; the pack refreshes their settings (cached 6 h).
  const discovery = hints && !asked ? createDiscovery({storage, day: hints, track}) : null;
  const offeredHere = {job_boards: async () => !(await ownBoards(storage)).length};   // known here, not in the window: no board of the person's own yet
  // The pop-up's pick: none until one could go (the hour of use, the day, the cap), so the pack is read only then (review of #4790); `offered` is the window's list of what is off.
  async function pop({offered}) {
    if (!await discovery.due()) return null;
    await packLookup(storage).catch(() => null);
    const theirs = new Set(Array.isArray(offered) ? offered.map(String) : []);
    return discovery.next(name => (offeredHere[name] ? offeredHere[name]() : theirs.has(name)));
  }
  // The pop-ups' three asks, each null-safe when there is no discovery (the demo, a picture run).
  const POPS = {pop, popped: ({feature}) => discovery.shown(String(feature)), 'pop-answer': ({feature, answer}) => discovery.answer(String(feature), answer)};
  // The channel's asks: {ask: 'hint', place, url?, from?, to?} -> a hint or null (any other page's name only notes the day of use); {ask: 'answer', feature, answer}; {ask: 'free'} -> boolean or null; {ask: 'take'};
  // {ask: 'tour', place} -> whether the place's mini-tour goes now; {ask: 'toured', place, answer}; {ask: 'news'} -> the ids to show; {ask: 'news-done'}; {ask: 'updated'} -> {version, url, card: whether the card on Focus has the link} once after an update, else null;
  // the "turn on a feature" pop-ups (lib/discovery-popups.js): {ask: 'pop', offered: [feature]} -> {feature, cfg} or null; {ask: 'popped', feature}; {ask: 'pop-answer', feature, answer: 'accepted' | 'not_now'}.
  ipcMain.handle('discovery', async (_, {ask, place, url, from, to, feature, answer, offered} = {}) => {
    if (Object.hasOwn(POPS, ask)) return discovery ? (await POPS[ask]({offered, feature, answer})) ?? null : null;
    if (ask === 'updated') { const update = takeUpdate(); return update && {...update, card: !!hints?.newsToday()}; }
    if (ask === 'free') return hints ? hints.free() : null;
    if (!hints) return null;
    if (ask === 'hint') return hints.at(String(place), {url: String(url || ''), from, to, held: await heldNow(place)});
    if (ask === 'answer') hints.answer(String(feature), answer);
    if (ask === 'take') hints.take();
    if (ask === 'tour') return hints.tour(String(place));
    if (ask === 'toured') hints.toured(String(place), answer);
    if (ask === 'news') return hints.news();
    if (ask === 'news-done') hints.newsDone();
    return null;
  });
  return {used: secs => discovery?.used(secs)};
}
