// The buttons under Telegram's "Your focus" message (src/focus_cards.py buttons writes them): Done and Dismiss, one row per person who waits for an answer.
//   fdone:<page>   you answered: a "Replied" event, as Done in the app; the stage stays
//   fdrop:<page>   not wanted any more: the application ends as Withdrawn, as Dismiss in the app
//   fask:<page>    Dismiss on an offer: the first tap only asks, the second one is fdrop (owner, 12 Dec 2026)
// Pure: no network here. index.js does the writes. Guarded by app-core/test/index.test.js.
import {botText} from './bot-copy.js';

const PRESS = /^f(done|drop|ask):([0-9a-f]{32})$/;

/** A press on a Focus button -> {what: 'done' | 'drop' | 'ask', page}, null for any other button. */
export function focusPress(data) {
  const found = PRESS.exec(data || '');
  return found && {what: found[1], page: found[2]};
}

const changeRow = (markup, page, change) => ({inline_keyboard: (markup?.inline_keyboard || []).map(row => (
  row.some(button => focusPress(button.callback_data)?.page === page) ? change(row) : row))});

/** The keyboard after a saved press: that person's row becomes one mark ("✅ Done · Birch Bank"); the other rows keep their buttons. */
export function focusPressed(markup, {what, page}, context = {}) {
  return changeRow(markup, page, row => {
    const label = row.find(button => focusPress(button.callback_data)?.what === 'done')?.text || '';   // "Done · <who>", already in the person's language
    const who = label.split(' · ').slice(1).join(' · ');
    return [{text: what === 'done' ? `✅ ${label}` : `❌ ${botText(context, 'focusDismissed')}${who ? ` · ${who}` : ''}`, callback_data: 'noop'}];
  });
}

/** The keyboard after the first tap on an offer's Dismiss: the same button now says "Tap again to dismiss" and means it. */
export function focusAsked(markup, page, context = {}) {
  return changeRow(markup, page, row => row.map(button => (
    focusPress(button.callback_data)?.what === 'ask' ? {text: botText(context, 'focusTapAgain'), callback_data: `fdrop:${page}`} : button)));
}
