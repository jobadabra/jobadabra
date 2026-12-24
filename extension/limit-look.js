// The new look at a form whose job a captcha once limited (desktop/lib/lift-limit.js): does a check stand on it for the person to solve? It reads the page and asks the form judge once; it presses, types and solves nothing.
// Owner, 24 Dec 2026: only "the page's own reader finds no check to solve and the AI says there is none" lifts the limit. So 'none' needs both; a page that cannot be read or an AI that does not answer is 'unsure'.
// Guard: desktop/test/unit/extension/limit-look.test.js; in a real browser desktop/integration/extension/limit-look.test.mjs.
import {apiFor} from './flow.js';
import {checkFactsIn} from './background-submit.js';
import {sketchOf} from './judge-sketch.js';
import {decide} from './log.js';

// What the panel's form reader needs, for a tab that has no panel (extension/panel-files.js holds the panel's whole list).
export const LOOK_FILES = ['page/deep-dom.js', 'page/required-mark.js', 'page/typed-check.js', 'page/read-back.js', 'page/label-before.js', 'page/coverage.js', 'page/option-groups.js', 'i18n-format.js', 'panel-i18n.js', 'required-count.js', 'panel-form.js'];

const inTab = (tabId, what) => chrome.scripting.executeScript({target: {tabId, allFrames: true}, ...what}).then(rows => rows || [], () => []);
/** What the page's reader says of a check, over all its frames: {check, badge}, or null when a frame could not be read. */
async function factsOf(tabId) {
  const read = async () => (await inTab(tabId, {func: checkFactsIn})).map(row => row?.result ?? null);
  let rows = await read();
  if (!rows.length || rows.includes(null)) { await inTab(tabId, {files: LOOK_FILES}); rows = await read(); }
  if (rows.some(row => row?.check)) return {check: true, badge: false};
  return rows.length && !rows.includes(null) ? {check: false, badge: rows.some(row => row.badge)} : null;
}

/** -> 'none' | 'check' | 'unsure'. `config`: the app's address and key (flow.js settings). */
export async function checkLookAt(tab, config, {facts = factsOf, sketch = sketchOf, ask = body => apiFor(tab.id, config, '/extension/account-judge', {method: 'POST', body: JSON.stringify(body)})} = {}) {
  const said = (answer, more = {}) => { decide('apply', 'check: a new look at a limited form', {answer, ...more}); return answer; };
  const seen = await facts(tab.id).catch(() => null);
  if (!seen) return said('unsure', {page: 'unread'});
  if (seen.check) return said('check', {page: 'check'});
  const page = await sketch(tab.id, 0, 'MAIN').catch(() => null);
  const judged = page ? await ask({phase: 'form', sketch: {...page, ...(seen.badge ? {cornerBadge: true} : {})}, background: null}).catch(() => null) : null;
  if (judged?.botCheck === true) return said('check', {page: 'none', badge: seen.badge, judge: 'check'});
  const none = !!judged?.answer && judged.botCheck === false && judged.loginWall === false && judged.answer !== 'blocked';
  return said(none ? 'none' : 'unsure', {page: 'none', badge: seen.badge, judge: judged?.answer || 'no_answer'});
}
