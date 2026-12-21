// What an application's row, its drawer and its menu must agree on: whether its form's page is gone, and which of its questions the person can still answer in the app.
// Why (22 Dec 2026, A136/A140, via coordinator 27): each surface worked these out for itself, so for one closed form the row said Answer and the drawer Continue.
// Pure: no window, no I/O. Guard: test/unit/renderer/next-step.test.js (A136, A140), test/unit/renderer/session-live.test.js.
import {askedItems} from './asked-items.js';
import {formGone} from './handed-words.js';

/** Whether no page of `item` is open: its hand-over says so, or the page check found none (`closed`, pages/held-pages.js). */
export const pageGone = (item, closed = false) => !!item?.background && (closed === true || formGone(item.background));

// What a closed form's drawer has a box for (pages/asked-list.js controls, with no page to write into); a file, several answers or an agreement wait for the page.
const HERE = new Set(['text', 'choice']);
/**
 * The questions of a closed form still to be answered in the drawer, in its order. `state`: the form's report, `drafts`: {question: what was typed or picked there}.
 * A suggested answer stands in its box already, so it is not open; one the person cleared is.
 */
export const openHere = (state, drafts = {}) => leftClosed(state, drafts).filter(one => HERE.has(one.kind));
/** All a closed form still asks, what only its page can take included: the number its row and its drawer say. An answered box is no longer counted ("2 left" once stood beside Continue). */
export const leftClosed = (state, drafts = {}) => askedItems(state).filter(one => !(HERE.has(one.kind) && String(drafts[one.label] ?? one.suggested ?? '').trim()));
