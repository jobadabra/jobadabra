// Interview prep, built ahead (owner, 4 Dec 2026: "we should always prepare the interview ... and this should be able to be disabled from settings").
// Each interview coming up gets its prep kit (src/ai/prep.py) without a click, as soon as Focus lists it (Next interview within 14 days). The
// rule for "needs a kit" is Focus's own (src/focus_state.py prep_state: no kit yet, or a call reviewed / the interview booked or moved since),
// so the Prepare card and this loop never disagree. Each one is tried once per reason (a kit that needs the job's description waits for you).
// Settings → Focus & reminders → "Prepare interviews automatically" turns it off (settings.autoPrep, on by default). Guard: test/unit/main/auto-prep.test.js.

export const EVERY_MS = 30 * 60 * 1000;   // a fresh Focus read (Notion, no AI) every half hour; the first a minute after start
export const FIRST_MS = 60 * 1000;
const KEEP = 200;   // tried keys kept in settings

/** Whether the app builds prep kits on its own: settings.autoPrep, on unless turned off. */
export const on = storage => storage.settings().autoPrep !== false;

/** The key one attempt is remembered by: the application and what made its kit due (a new booking or review gives a new key). */
export const keyOf = item => `${item.page_id}|${item.prep_since || 'none'}`;

/** The Focus "prepare" items whose kit is missing or stale and not tried yet for that reason, soonest interview first. */
export function due(items = [], tried = {}) {
  return items.filter(item => item?.kind === 'prepare' && item.page_id && (!item.prep_at || item.prep_stale) && !tried[keyOf(item)])
    .sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')));
}

const building = new Map();   // page id → the build's promise
/** One build per application at a time: a click while the loop builds the same kit joins it (one AI call), and the other way round. */
export function buildOnce(pageId, build) {
  if (!building.has(pageId)) building.set(pageId, Promise.resolve().then(build).finally(() => building.delete(pageId)));
  return building.get(pageId);
}

/** One pass: read Focus, build each kit that is due, one after another; remembers each attempt and tells the window. Returns the page ids tried. */
export async function pass({storage, readFocus, build, ready, toWindow = () => {}, log = () => {}}) {
  if (!on(storage) || !ready()) return [];
  const focus = await readFocus();
  const items = focus?.ok ? focus.focus?.items || [] : [];
  const todo = due(items, storage.settings().autoPrepTried || {});
  const done = [];
  for (const item of todo) {
    if (!on(storage)) break;   // turned off while a kit was building
    const result = await buildOnce(item.page_id, () => build(item.page_id)).catch(error => ({ok: false, text: error.message}));
    const tried = {...(storage.settings().autoPrepTried || {}), [keyOf(item)]: new Date().toISOString()};
    storage.saveSettings({autoPrepTried: Object.fromEntries(Object.entries(tried).slice(-KEEP))});
    log('prep', `built ahead: ${item.page_id}: ${result?.ok ? 'ready' : result?.needs_description ? 'needs the description' : 'failed'}`, {text: result?.text});
    toWindow('prepBuilt', {pageId: item.page_id, ok: !!result?.ok});
    done.push(item.page_id);
  }
  return done;
}

/** Starts the half-hourly pass (main process). `deps` as `pass` takes them; `skip()` true pauses it (setup, Notion not connected, demo). */
export function startAutoPrep(deps, {skip = () => false, set = setTimeout, every = setInterval} = {}) {
  let busy = false;
  const tick = async () => {
    if (busy || skip()) return;
    busy = true;
    try { await pass(deps); } catch (error) { deps.log?.('prep', `built ahead: pass failed: ${error.message}`); } finally { busy = false; }
  };
  for (const timer of [set(tick, FIRST_MS), every(tick, EVERY_MS)]) timer?.unref?.();   // never what keeps a process (or a test) alive
  return tick;
}
