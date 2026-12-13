// The notification card in Suggestions (Focus and the Jobs bar): "Get a message when something needs you" while no channel works (owner, 2 Nov 2026, the Always on card's pattern: always
// present, Not now hides it 14 days). Words and states: renderer/notify-words.js offerCard. Spec docs/superpowers/specs/2026-11-02-notify-moments-design.md. Guard: test/unit/renderer/notify-suggestion.test.js.
import '../i18n/screens-helpers.js';
import {t} from '../i18n/index.js';
import {offerCard} from './notify-words.js';

export const KEY = 'notify:channel';
const WAITS = ['pending', 'stopped', 'code'];   // an address waits for the person: no Not now, gone once confirmed (owner, 13 Dec 2026: "adding this as an item in Focus or Jobs... on the pending actions")

/** The card from notifyState's answer (null = not read yet, nothing is drawn). One entry or none; `held` = answered just now, `hidden` = answered within 14 days. */
export function notifyEntries({state, hidden = new Set(), held = new Set()} = {}) {
  const card = offerCard(state);
  const waits = WAITS.includes(card?.state);
  if (!card || (!waits && (hidden.has(KEY) || held.has(KEY)))) return [];
  const actions = card.state === 'none' ? [{label: t('helperState.sendLink'), do: 'add_email'}, {label: t('helperState.useTelegram'), do: 'open_notifications'}]
    : waits ? [{label: t('helperState.confirmOpen'), do: 'confirm_email'}] : [{label: t('helperState.openNotifications'), do: 'open_notifications'}];
  return [{kind: 'notify', home: 'focus', topic: 'profile', key: KEY, title: card.title, source: '', detail: card.detail, email: '', state: card.state, evidence: [card.evidence],
    answers: waits ? [] : ['Not now'], alsoJobs: true, ...(waits ? {problem: true, short: card.title} : {}), actions}];   // problem: its own line in the Jobs bar, never inside "N search suggestions" (jobs-notices.js barEntries)
}

/** What Save sends for an address typed on the card: the channels the person already chose, plus e-mail. */
export function saveChoice(state, email) {
  const kept = state?.chosen || state?.by || ['app'];
  return {by: kept.includes('email') ? [...kept] : [...kept, 'email'], email};
}
