import {preferenceField} from '../final-pages-copy.js';
// Settings → Profile → Preferences, the "Review your preferences" card (owner, 17 Oct 2026): where the AI read a field's text differently from how it
// is stored (lib/preferences-parse.js), each field shows what you have now → what it proposes, with Accept / Keep mine and Accept all. Accepting only
// drafts the change into the tab's one save bar (the phrases the clean values lose are kept in ONE collapsed "Original wording" note under Other preferences); nothing is written until Save.
// "Keep mine" is remembered per text in this window. Guarded by test/preferences-review-render.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {plainError} from '../run-warnings.js';
import {el} from '../components.js';
import {FIELDS} from '../preferences-model.js';
import {reviewOf} from '../preferences-review-model.js';

const UNREADABLE = 'unreadable';   // lib/preferences-parse.js UNREADABLE (a test holds the two equal): the read failed and the engine's words stay in app.log
const KEEP = 'preferences-review-kept';
const memory = new Set();   // also kept here for the window's life when localStorage is unavailable
const kept = () => { try { return new Set([...JSON.parse(localStorage.getItem(KEEP) || '[]'), ...memory]); } catch { return new Set(memory); } };
const remember = set => { set.forEach(each => memory.add(each)); try { localStorage.setItem(KEEP, JSON.stringify([...set].slice(-200))); } catch {} };
const ORDER = ['countries', 'cities', 'mode', 'relocation', 'languages', 'roles', 'employment', 'seniority'];

// The text the AI reads for each field: what the page holds (a not-answered row's hint is still what was typed), and the Home base for context.
export const textsOf = fields => Object.fromEntries([...ORDER, 'home'].map(key => [key, fields[key]?.value || fields[key]?.hint || '']));

// state: {key, parse, error, busy}; handled: keys accepted into the draft; apply(field, item, text); note() re-drafts the one Original wording line from the accepted fields.
export function reviewCard({fields, state, handled, apply, note, redraw}) {
  const skipped = kept();
  // Only the fields the card draws (Strategy's Job preferences leaves seniority, remote or on-site and languages to Goals, Locations and Your details).
  const rows = reviewOf(fields, state.parse, ORDER).filter(row => row.key in fields && !handled.has(row.key) && !skipped.has(`${state.key}:${row.key}`));
  const box = el('section', 'answer-item qa-section pref-section pref-review');
  box.id = 'preferences-review-card';
  const head = el('div', 'qa-section-head pref-head'), words = el('div', 'pref-words');
  words.append(el('h4', '', t('pagesJobs.reviewPreferences')), el('span', 'muted small', state.busy ? t('pagesCommon.readingProfile')
    : state.error === UNREADABLE ? t('pagesProfileMore.preferencesUnreadable', {button: t('pagesJobs.reviewPreferences')})   // the AI's answer could not be used: our sentence, never the engine's (#3666)
    : state.error ? t('pagesDynamicProfileReady.m294', {"plainError": plainError(state.error)}) : t('pagesProfileMore.plainAnswers')));
  head.append(words);
  box.append(head);
  if (!rows.length) return state.busy || state.error ? box : null;
  const accept = row => { const field = FIELDS.find(each => each.key === row.key), item = fields[row.key]; apply(field, item, row.proposed); handled.add(row.key); note(); };
  const bar = el('div', 'pref-review-actions');
  const all = Object.assign(el('button', 'primary', t('pagesProfileMore.acceptAll')), {type: 'button', id: 'preferences-review-accept-all'});
  all.addEventListener('click', () => { rows.forEach(accept); redraw(); });
  const none = Object.assign(el('button', 'secondary', t('pagesProfileMore.keepMine')), {type: 'button', id: 'preferences-review-keep-all'});
  none.addEventListener('click', () => { rows.forEach(row => skipped.add(`${state.key}:${row.key}`)); remember(skipped); redraw(); });
  bar.append(all, none);
  const list = el('div', 'form-grid pref-body');
  for (const row of rows) {
    const field = FIELDS.find(each => each.key === row.key), line = el('div', 'pref-review-row span-all');
    line.dataset.field = row.key;
    const yes = Object.assign(el('button', 'secondary small', t('pagesProfileMore.accept')), {type: 'button', ariaLabel: t('pagesShortReady.m264', {"label": preferenceField(field).label})});
    yes.addEventListener('click', () => { accept(row); redraw(); });
    const no = Object.assign(el('button', 'secondary small', t('pagesProfileMore.keepMine')), {type: 'button', ariaLabel: t('pagesDynamicProfileReady.m295', {"label": preferenceField(field).label})});
    no.addEventListener('click', () => { skipped.add(`${state.key}:${row.key}`); remember(skipped); redraw(); });
    const was = el('div', 'pref-review-was muted');
    was.append(el('b', '', t('pagesProfileMore.now')), row.old || t('pagesCommon.notSet'));
    const will = el('div', 'pref-review-will');
    will.append(el('b', '', t('pagesProfileMore.proposed')), row.proposed);
    const text = el('div', 'pref-review-text');
    text.append(el('h5', '', preferenceField(field).label), was, will);
    const buttons = el('div', 'pref-review-buttons');
    buttons.append(yes, no);
    line.append(text, buttons);
    list.append(line);
  }
  box.append(list, bar);
  return box;
}

