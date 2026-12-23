// One field filled in a page with an answer the app gave (the panel's "Use", a held form's Continue filling), by the extension's own fill (page/propose.js). Moved from fill-flow.js onFillOne, 19 Dec 2026.
import {PAGE_FILES, clickCombos, settings, withFillSettings} from './flow.js';
import {decide} from './log.js';
import {isStopped} from './stop-state.js';

/** One log line for how it ended: a fixed `why` and `kind`, never the answer (A164, A216). */
function note(result, label) {
  decide('fill', result.picked ? (result.matched === false ? 'a menu click selected another choice than asked, asked from the app' : 'a menu picked for you, asked from the app') : result.ok ? 'filled one field asked from the app' : result.armed ? 'a menu armed for your click, asked from the app' : 'could not fill one field asked from the app',
    {field: label.slice(0, 60), translated: !!result.translated, ...(result.picked ? {matched: result.matched !== false} : {}), ...(!result.ok && result.why ? {why: result.why} : {}), ...(!result.ok && result.kind ? {kind: result.kind} : {})}); 
}

/**
 * Fill the field named `label` with `value` in `target` (a chrome.scripting target: {tabId, frameIds} or {tabId, documentIds}), the page scripts loaded first if a reload took them.
 * `top`: the target is the tab's top frame (a menu armed with the choice is then picked at once, as the fill does). `busy()`: this tab's own fill is still running. Logged without the value.
 * -> {ok, armed, picked?, matched?, translated?}; {ok: false} once `expires` passed or after a Stop.
 */
export async function fillOne({tabId, target, top = true, label, value, person = false, expires = Infinity, busy = () => false}) {
  const run = () => Date.now() >= expires || isStopped() ? Promise.resolve({ok: false}) : chrome.scripting.executeScript({target, world: 'MAIN', args: [label, value, person],   // person: their own press, which alone ends a draft's mark (A205)
    func: (l, v, p) => (window.__jobadabraFillOne ? window.__jobadabraFillOne(l, v, p) : {ok: false, missing: true})}).then(([frame]) => frame?.result || {ok: false});
  // Never while this tab's fill is still running: its last pass arms and clicks the menus again and overrode the app's pick (8 Oct 2026, the
  // live twin: "Suisse" picked at 20:13:35, "Allemagne" after the fill's last pass at 20:13:42). Waits for it, at most 90 s.
  for (let waited = 0; busy() && waited < 90000 && Date.now() < expires; waited += 300) await new Promise(resolve => setTimeout(resolve, 300));
  let result = await run() || {ok: false};
  if (result.missing && Date.now() < expires) {
    await chrome.scripting.executeScript({target, world: 'MAIN', func: () => { window.__jobadabraNoGuard = true; }});
    await chrome.scripting.executeScript({target, world: 'MAIN', files: PAGE_FILES});
    result = await run() || {ok: false};
  }
  // A menu armed with the app's choice (the one that means the same: "Suisse" for "+41") is picked at once when "Fill drop-down menus too" is
  // on, as during the fill; it used to wait for your click every time (owner, 8 Oct 2026: "why are we always stopped at this field?").
  if (!result.ok && result.armed && top && Date.now() < expires && (await withFillSettings(await settings(), tabId)).clickDropdowns !== false) {
    const combos = await clickCombos(tabId).catch(() => []);
    const same = text => String(text || '').replace(/^[\s*]+|[\s*:]+$/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
    const own = result.label || label;   // the field's own words: a label saved before may be cut (A114)
    const mine = combos.find(combo => combo.picked && same(combo.label) === same(own));
    if (mine) {
      const [read] = await chrome.scripting.executeScript({target, world: 'MAIN', args: [own, value],
        func: (l, v) => window.__jobadabraOneKept?.(l, v)});
      result = {...result, ok: mine.matched === true && read?.result === true, armed: false, picked: true, matched: mine.matched};
    }
  }
  note(result, label);
  return result;
}
