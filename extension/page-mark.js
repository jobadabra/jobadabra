// What the page IS, said on the page for the panel AND to the app at once (owner, 15-16 Oct 2026: the panel and the desktop said "Ready to submit" on a posting, and the desktop sat on
// "Reading this page" through the sign-in page, which has no panel to report). The AI's kind decides in fill-flow.js and account-step.js; this only says it, in real time:
// 'reading' (being read) → 'posting' ("Apply button detected. Redirecting…") → 'opening' (Apply pressed) → 'account' / 'sign-up' (a sign-in or sign-up form) → 'signing-in' /
// 'signing-up' (its button pressed) → 'form' (the application form: the panel counts). The panel counts and says Ready only on 'form' or an account page (review.js).
// Guards: desktop/test/unit/extension/extension-panel-notes.test.js, desktop/test/unit/extension/page-steps.test.js.
import {apiFor, settings} from './flow.js';
import {sessionOf} from './tab-identity.js';
import {markOf} from './tab-pages.js';
import {workingMark} from './working-mark.js';
import {displayText} from './display-cache.js';

// The app hears each step from the worker itself, so a page with no panel (a small sign-in page) still moves the desktop's card.
async function tellApp(tabId, page) {
  const session = await sessionOf(tabId).catch(() => '');
  const config = session ? await settings().catch(() => null) : null;
  if (config) apiFor(tabId, config, '/extension/event', {method: 'POST', body: JSON.stringify({type: 'page', page, session, tab: tabId})}).catch(() => {});
}

export async function markPage(tabId, role, pressed = false, kind = null, {working = false} = {}) {   // kind: the AI's page answer, for a sign-up page's own words; working: the read goes on, so no verdict (working-mark.js)
  const mark = markOf(role, pressed, kind?.accountStep || '', kind?.kind || ''), value = working ? workingMark(mark) : mark;
  await chrome.scripting.executeScript({target: {tabId}, func: mark => {
    if (mark) document.documentElement.setAttribute('data-jobadabra-page', mark); else document.documentElement.removeAttribute('data-jobadabra-page');
  }, args: [value]}).catch(() => {});
  if (value) await tellApp(tabId, value);
}

/**
 * A site's check is the person's turn: our "reading" or "redirecting" words leave the page, and the panel says that the check waits for them.
 * Why (A111, met live 21 Dec 2026): the card kept saying "Apply button detected. Redirecting…" on a check that timed out, so nothing told the person to act. A page that refuses the script is left alone.
 */
export async function markCheck(tabId) {
  await chrome.scripting.executeScript({target: {tabId}, args: [displayText('panel.checkNeeds')], func: words => {
    document.documentElement.removeAttribute('data-jobadabra-page');
    document.documentElement.setAttribute('data-jobadabra-needs', words);
  }}).catch(() => {});
}

/** The check is behind them on the same page: takes back the line markCheck wrote, and no other need. */
export async function clearCheckNeed(tabId) {
  await chrome.scripting.executeScript({target: {tabId}, args: [displayText('panel.checkNeeds')], func: words => {
    if (document.documentElement.getAttribute('data-jobadabra-needs') === words) document.documentElement.removeAttribute('data-jobadabra-needs');
  }}).catch(() => {});
}

/**
 * The person's answer went into the page from the app: "Needs you: …" words that name that question are stale, and go. Other words stay; nothing is judged or pressed here.
 * Why (A180, 22 Dec 2026, live on 0.9.94): with other questions still open nothing judges the page again, so the bubble went on naming the answered one.
 */
export async function clearAnsweredNeed(tabId, labels) {
  if (!labels.length) return;
  await chrome.scripting.executeScript({target: {tabId, allFrames: true}, args: [labels], func: answered => {
    const plain = text => String(text || '').replace(/\s+/g, ' ').replace(/[…*.:\s]+$/u, '').trim().toLowerCase();
    const said = plain(document.documentElement.getAttribute('data-jobadabra-needs'));
    const names = label => !!label && (said === label || label.length >= 12 && said.includes(label) || said.length >= 12 && label.startsWith(said));
    if (said && answered.map(plain).some(names)) document.documentElement.removeAttribute('data-jobadabra-needs');
  }}).catch(() => {});
}
