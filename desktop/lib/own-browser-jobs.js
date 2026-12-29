// A job held at a site's robot check, moved to the app's own browser (lib/page-browser/) as its one copy, at most 3 at once (spec 2026-12-23-check-from-the-phone-design.md, 3/4).
// Order (owner, 24 Dec 2026, the Safety line's new last sentence: "Before it is shown, the job is marked as open in Jobadabra's browser and its hidden Chrome copy is closed, so only one
// copy can ever be sent; if the new browser's copy is less filled, nothing moves and you see why"): the own copy fills unseen from the hidden tab's answers; only when it holds at least
// as much is the job handed over as `opened_in_window` (the store's existing mark: refill, continue and every automatic send refuse it) and the hidden copy closed; then it is shown.
// The own browser's extension has no backgroundOwner, so it never claims a job from the store. Guard: test/unit/main/own-browser-jobs.test.js.
import {answersFromSnapshot} from './ready-handoff.js';
import {sessionTabUrl} from './session-tab.js';

export const MAX_OPEN = 3;   // owner, 24 Dec 2026: "New, at most 3 at once (Recommended)"
export const MOVED = 'opened_in_window';
const CARD = new Set(['moving', 'shown', 'waiting', 'less', 'refused']);   // the states the drawer words (renderer/own-browser-card.js); a move that did not start or that the store refused shows today's card   // words-ok: our own hand-off reason id (background-apply-words.js HELD)

/** Pure: how many fields of a hand-off (live.mjs handoffOf) hold an answer, counted as a hand-over keeps them (ready-handoff.js answersFromSnapshot). */
export const filledCount = handoff => answersFromSnapshot(handoff?.snapshot?.fields || []).length;

/**
 * makeBrowser(id) -> a page browser (page-browser/index.js createPageBrowser) of its own; readHidden(id) -> the hidden tab's hand-off; keep(handoff, url) keeps its answers for the job (ready-handoff.js keepForJob);
 * waitFilled(cdp, want) -> the own copy's hand-off once it holds `want` fields or its fill stood still; handOver(id, reason) -> the controller's hand-over ({ok} or {ok: false, why}), which closes the hidden copy.
 * atCheck(id): whether the job is still the one that was asked for. `item.moved`: it was moved before (a restart), so there is no hidden copy to read.
 * -> {start(item), end(id), refused(id), shown(id), stateOf(id), cdpOf(id), waiting(), openCount(), openIds()}. start answers {state}: shown | waiting | less | no-page | left-check | refused-move | not-opened.
 */
export function createOwnBrowserJobs({makeBrowser, readHidden, keep, waitFilled, handOver, atCheck = () => true, port, token, log = () => {}, told = () => {}}) {   // told(id, state, raw): the card's state ('' when the job is not moving) and the move's own
  const open = new Map(), queue = [], states = new Map();   // open: id -> {browser, shown}; states: id -> the last answer, for the card
  const said = (id, state, facts = {}) => { states.set(id, state); told(id, CARD.has(state) ? state : '', state); log('apply', 'a job at a check in Jobadabra\'s browser', {session: id, state, ...facts}); return {state}; };
  const free = async id => { const held = open.get(id); open.delete(id); await held?.browser.close().catch(() => false); };

  async function move(item) {
    const id = item.id, browser = makeBrowser(id);
    open.set(id, {browser, shown: false});
    const hidden = await readHidden(id).catch(() => null), want = filledCount(hidden);
    // Why (CI run 52506752240, 29 Dec 2026): with no hidden copy there is nothing to move and nothing to compare with. After a restart the drawer alone opened the employer's site, before any press.
    if (!hidden && !item.moved) { await free(id); return said(id, 'no-page'); }
    said(id, 'moving');
    if (hidden) keep(hidden, item.url);
    try { await browser.open({url: sessionTabUrl(item.url, id), port, token: token(), live: true, site: true}); } catch (error) {
      await free(id);
      return said(id, 'not-opened', {error: String(error?.message || error).slice(0, 200)});
    }
    const own = await waitFilled(browser.cdp, want).catch(() => null), got = filledCount(own);
    if (got < want || !own) { await free(id); return said(id, 'less', {want, got}); }
    if (!atCheck(id)) { await free(id); return said(id, 'left-check'); }   // the person pressed Continue meanwhile: that fill is the copy now, never closed by this older move
    const handed = await handOver(id, MOVED).catch(error => ({ok: false, why: String(error?.message || error).slice(0, 80)}));
    if (!handed?.ok) { await free(id); return said(id, 'refused-move', {why: handed?.why || ''}); }
    open.get(id).shown = true;
    return said(id, 'shown', {want, got});
  }
  async function next() {
    while (queue.length && open.size < MAX_OPEN) await move(queue.shift());
  }
  /** A job held at a check: moved now, or waiting for a free place. */
  async function start(item) {
    if (open.has(item.id)) return {state: states.get(item.id) || 'moving'};
    if (queue.some(each => each.id === item.id)) return {state: 'waiting'};
    if (open.size >= MAX_OPEN) { queue.push(item); return said(item.id, 'waiting'); }
    return move(item);
  }
  /** The job was sent or cancelled there, or the app lets it go: its copy closes and a waiting job takes the place. */
  async function end(id) { await free(id); states.delete(id); told(id, ''); await next(); }
  /** The site's check refused this browser too: its copy closes before the person is pointed at Chrome (only one copy at a time). */
  async function refused(id) { await free(id); said(id, 'refused'); await next(); }
  return {start, end, refused, shown: id => !!open.get(id)?.shown, stateOf: id => states.get(id) || '', cdpOf: id => (open.get(id)?.shown ? open.get(id).browser.cdp : null),
    waiting: () => queue.map(each => each.id), openCount: () => open.size, openIds: () => [...open.keys()]};
}
