// The window's one history of what was opened (pages, Recent activity, a Settings section, a Reports tab, one fill), its moves, and where each step was scrolled. Pure steps: view-history.js; nav.js records pages.
import * as viewHistory from '../view-history.js';

let history = viewHistory.start(null);
let deps = null;
const parts = {};          // view -> show(part): draws a remembered part again
const scrolled = new Map();   // step index -> main's scroll, kept when leaving it
const split = name => { const [view, ...part] = String(name || '').split('~'); return [view, part.join('~')]; };
const scroller = () => document.querySelector('main');
const keepScroll = () => { if (scroller()) scrolled.set(history.at, scroller().scrollTop); };

/** Hands in what a move needs from the window: {openView, openPanel, panelOpen, run, setRun}. */
export const initHistory = given => { deps = given; };
/** `show(part)` draws `view`'s remembered part again when a move lands on it. */
export const registerPart = (view, show) => { parts[view] = show; };
/** The step showing now ('' before the first page). */
export const current = () => history.list[history.at] || '';

/** A page opened by the person: the same page on one of its parts is no new step. */
export function visitView(name) {
  if (split(viewHistory.step(current()).view)[0] === name && !viewHistory.step(current()).panel) return;
  keepScroll();
  history = viewHistory.visit(history, name);
}
/** The person opened `part` of `view`, coming from its part `was`: the step before now says `was`, so back lands there. */
export function visitPart(view, part, was) {
  const step = viewHistory.step(current());
  if (step.panel || split(step.view)[0] !== view || part === was) return;
  keepScroll();
  if (step.view === view) history = {...history, list: history.list.map((name, i) => (i === history.at ? `${view}~${was || part}` : name))};
  history = viewHistory.visit(history, `${view}~${part}`);
}

/** Recent activity opened over the page, showing `run`: a step of its own. */
export const panelOpened = run => { keepScroll(); history = viewHistory.openPanel(history, run); };
/** Recent activity closed: the page under it is the next step. */
export const panelClosed = run => { history = viewHistory.closePanel(history, run); };
/** True when there is a step before this one. */
export const canGoBack = () => history.at > 0;
/** True when the step before this one is `part` of `view`: a "back to the list" link is then the same as Back. */
export const previousIs = (view, part) => history.list[history.at - 1] === `${view}~${part}`;

/** Moves 'back' or 'forward' one step: the page, its part, Recent activity and the scroll it was left at; nothing at an end. */
export function go(way) {
  if (deps.panelOpen()) history = viewHistory.withRun(history, deps.run());   // forward to it again shows the same run
  keepScroll();
  const move = way === 'back' ? viewHistory.back(history) : viewHistory.forward(history);
  if (!move.name) return;
  const [from, to] = [viewHistory.step(current()), viewHistory.step(move.name)];
  history = move.history;
  const [view, part] = split(to.view);
  if (view !== split(from.view)[0]) deps.openView(view);   // the same page's other part is only that part: opening the page again would redraw it
  if (to.view !== from.view && part) parts[view]?.(part);
  if (to.panel) deps.setRun(to.run);
  deps.openPanel(to.panel);
  const top = scrolled.get(history.at);
  if (top !== undefined) requestAnimationFrame(() => { if (scroller()) scroller().scrollTop = top; });
}
