// One field filled in a page with an answer the app gave (the panel's "Use", a held form's Continue filling), by the extension's own fill (page/propose.js). Moved from fill-flow.js onFillOne, 19 Dec 2026.
import {PAGE_FILES, apiFor, clickCombos, settings, withFillSettings} from './flow.js';
import {decide} from './log.js';
import {isStopped} from './stop-state.js';

/** One log line for how it ended: a fixed `why` and `kind`, never the answer (A164, A216). */
function note(result, label) {
  decide('fill', result.picked ? (result.matched === false ? 'a menu click selected another choice than asked, asked from the app' : 'a menu picked for you, asked from the app') : result.ok ? 'filled one field asked from the app' : result.armed ? 'a menu armed for your click, asked from the app' : 'could not fill one field asked from the app',
    {field: label.slice(0, 60), translated: !!result.translated, ...(result.picked ? {matched: result.matched !== false, ...(result.pick ? {pick: result.pick} : {})} : {}), ...(result.details ? {details: result.details.ok} : {}), ...(!result.ok && result.why ? {why: result.why} : {}), ...(!result.ok && result.kind ? {kind: result.kind} : {})});
}

/**
 * The menu took its own catch-all ("Other"), which does not hold the person's words: they go into the box that asks for them, when the app's AI names one of the empty text boxes after the menu.
 * Why (A244, 23 Dec 2026, seen live): the words were lost and that box stayed empty, with nothing said. -> {label, ok}, or null when the form has no such box: no empty text box, or the AI answered that it is none of them.
 * A box that did not take them is an open question of the form from then on (page/propose.js __jobadabraOwe). `label` '': the AI did not say which box it is, twice, so one may be there.
 */
async function sayInOwnBox({tabId, target, label, value, chose, write}) {
  const [read] = await chrome.scripting.executeScript({target, world: 'MAIN', args: [label], func: l => window.__jobadabraBoxesAfter?.(l) || []}).catch(() => []);
  const options = read?.result || [], config = options.length ? await settings().catch(() => null) : null;
  const ask = () => apiFor(tabId, config, '/extension/pick-choice', {method: 'POST', body: JSON.stringify({label, value: `The text box that asks for the details of "${String(chose).slice(0, 24)}"`, options})}).then(said => (typeof said?.choice === 'string' && !said.unanswered ? said : null)).catch(() => null);
  if (!options.length) return null;
  const reply = config ? await ask() || await ask() : null;
  if (reply && !reply.choice) return null;
  const asSent = text => text.replace(/\s+/g, ' ').trim().slice(0, 120);   // the app cuts a choice there (desktop/lib/server-pages.js pickChoice), so a long label comes back cut
  const box = (reply && options.find(each => asSent(each) === reply.choice)) || '', ok = !!box && !!(await write(box, value))?.ok;
  if (!ok) await chrome.scripting.executeScript({target, world: 'MAIN', args: [label, box, chose, options], func: (...given) => window.__jobadabraOwe?.(...given)}).catch(() => {});
  return {label: box, ok};
}

/** What the menu press came to for this field: `mine`, its row of clickCombos, read back from the page; a catch-all's words then go in the box beside it (A244). */
async function menuTook(result, mine, {tabId, target, own, value, person, write}) {
  const [read] = await chrome.scripting.executeScript({target, world: 'MAIN', args: [own, value],
    func: (l, v) => window.__jobadabraOneKept?.(l, v)});
  const other = mine.kind === 'catch-all', ok = (mine.matched === true || other) && read?.result === true;
  const took = {...result, ok, armed: false, picked: true, matched: mine.matched, ...(mine.kind ? {pick: mine.kind} : {}), ...(ok && ['meaning', 'catch-all'].includes(mine.kind) ? {chose: mine.chose} : {})};
  const details = ok && other && person ? await sayInOwnBox({tabId, target, label: own, value, chose: mine.chose, write}) : null;
  return details ? {...took, details, ok: details.ok} : took;   // words missing from the form: the answer is not in yet, so the run does not go on
}
/**
 * Fill the field named `label` with `value` in `target` (a chrome.scripting target: {tabId, frameIds} or {tabId, documentIds}), the page scripts loaded first if a reload took them.
 * `top`: the target is the tab's top frame (a menu armed with the choice is then picked at once, as the fill does). `busy()`: this tab's own fill is still running. Logged without the value.
 * -> {ok, armed, picked?, matched?, pick? ('exact' | 'meaning' | 'catch-all'), chose? (the option the menu holds, when it is not the answer's own words), details? (sayInOwnBox), translated?}; {ok: false} once `expires` passed or after a Stop.
 */
export async function fillOne({tabId, target, top = true, label, value, person = false, expires = Infinity, busy = () => false}) {
  const write = (name, words) => Date.now() >= expires || isStopped() ? Promise.resolve({ok: false}) : chrome.scripting.executeScript({target, world: 'MAIN', args: [name, words, person],   // person: their own press, which alone ends a draft's mark (A205)
    func: (l, v, p) => (window.__jobadabraFillOne ? window.__jobadabraFillOne(l, v, p) : {ok: false, missing: true})}).then(([frame]) => frame?.result || {ok: false});
  const run = () => write(label, value);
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
    if (mine) result = await menuTook(result, mine, {tabId, target, own, value, person, write});
  }
  note(result, label);
  return result;
}
