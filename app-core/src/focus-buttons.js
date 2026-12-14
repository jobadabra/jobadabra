// The buttons under Telegram's "Your focus" message (src/focus_cards.py buttons writes them): Done and Dismiss, one row per person who waits for an answer.
//   fdone:<page>   you answered: a "Replied" event, as Done in the app; the stage stays
//   fdrop:<page>   not wanted any more: the application ends as Withdrawn, as Dismiss in the app
//   fask:<page>    Dismiss on an offer: the first tap only asks, the second one is fdrop (owner, 12 Dec 2026)
//   freq:<page>    you asked them for feedback; fskip:<page> you will not; frev:<page> you read the feedback they sent. The job's stage (Rejected) stays (owner, 13 Dec 2026)
//   fnot:<id>      Not a job: what the mail check made from that e-mail goes away, and it learns from it; fhide:<id> Dismiss on an e-mail: only not shown again. <id> is the e-mail's event or the job (owner, 14 Dec 2026)
// Pure: no network here. index.js does the writes. Guarded by app-core/test/index.test.js.
import {botText} from './bot-copy.js';

const PRESS = /^f(done|drop|ask|req|skip|rev|not|hide):([0-9a-f]{32})$/;
const ABOUT_FEEDBACK = new Set(['req', 'skip', 'rev']);

/** What each feedback press writes: the engine's own action, event and status (src/feedback.py act, the app's buttons). */
export const FEEDBACK = {
  req: {action: 'request', kind: 'Feedback requested', status: 'Asked for feedback', note: 'You asked for feedback (marked done in Telegram)'},
  skip: {action: 'skip', kind: 'Feedback skipped', status: 'Skipped', note: 'You chose not to request feedback.'},
  rev: {action: 'review', kind: 'Feedback reviewed', status: 'Received feedback', note: 'You reviewed the employer feedback.'},
};

/** A press on a Focus button -> {what: 'done' | 'drop' | 'ask' | 'req' | 'skip' | 'rev' | 'not' | 'hide', page}, null for any other button. */
export function focusPress(data) {
  const found = PRESS.exec(data || '');
  return found && {what: found[1], page: found[2]};
}

// The pressed button's own row: one job can have two (an answer to give, and feedback to read).
const changeRow = (markup, page, what, change) => ({inline_keyboard: (markup?.inline_keyboard || []).map(row => (
  row.some(button => { const press = focusPress(button.callback_data); return press?.page === page && press.what === what; }) ? change(row) : row))});

/** The keyboard after a saved press: that person's row becomes one mark ("✅ Done · Birch Bank"); the other rows keep their buttons. */
export function focusPressed(markup, {what, page}, context = {}) {
  // An item with four buttons has two rows: the mark replaces the pressed one, the other goes. Feedback on the same job is another question and stays.
  const other = row => row.some(button => { const press = focusPress(button.callback_data); return press?.page === page && press.what !== what && ABOUT_FEEDBACK.has(press.what) === ABOUT_FEEDBACK.has(what); })
    && !row.some(button => focusPress(button.callback_data)?.what === what);
  const rows = {inline_keyboard: (markup?.inline_keyboard || []).filter(row => !other(row))};
  return changeRow(rows, page, what, row => {
    const label = row.find(button => focusPress(button.callback_data)?.what === what)?.text || '';   // "Done · <who>", already in the person's language
    const named = label.includes(' · ') ? label : row.find(button => focusPress(button.callback_data) && button.text.includes(' · '))?.text || '';   // "Tap again to dismiss" names nobody: its neighbour does
    const who = named.split(' · ').slice(1).join(' · ');
    return [{text: !['drop', 'skip', 'hide'].includes(what) ? `✅ ${label}` : `❌ ${botText(context, 'focusDismissed')}${who ? ` · ${who}` : ''}`, callback_data: 'noop'}];
  });
}

/** The keyboard after the first tap on an offer's Dismiss: the same button now says "Tap again to dismiss" and means it. */
export function focusAsked(markup, page, context = {}) {
  return changeRow(markup, page, 'ask', row => row.map(button => (
    focusPress(button.callback_data)?.what === 'ask' ? {text: botText(context, 'focusTapAgain'), callback_data: `fdrop:${page}`} : button)));
}
