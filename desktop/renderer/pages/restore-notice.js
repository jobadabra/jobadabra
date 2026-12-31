// Focus: "Your profile was restored on another computer", until the person says it was them or takes that computer off (owner, 30 Dec 2026: the other computers are told in the app, with a way to remove the new one).
// The site keeps a restore for 30 days and tells them by e-mail too (jobadabra-web api/hosted-restore.js); this asks it when Focus opens, at most once an hour. Guard: test/unit/renderer/restore.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {shortDay} from '../date.js';
import {icon} from '../icons.js';
import {settingDone} from '../setting-save.js';

const word = (key, values) => t(`pagesRestore.${key}`, values), HOUR = 3600_000;
let askedAt = 0;

/** The card for one restore {id, computer, at}. */
export function noticeCard({id, computer, at}) {
  const card = el('section', 'card restore-notice'), title = el('h2', 'with-glyph'), actions = el('div', 'actions');
  title.append(icon('shield'), el('span', '', word('noticeTitle')));
  const answer = (label, kind, remove) => {
    const made = Object.assign(el('button', kind, label), {type: 'button'});
    made.addEventListener('click', async () => {
      for (const one of actions.children) one.disabled = true;
      const done = await window.pilot.restoreNoticeAnswer(id, remove).catch(() => ({ok: false}));
      if (done.ok) card.remove(); else for (const one of actions.children) one.disabled = false;
      if (remove || !done.ok) settingDone({...done, error: word('offline')}, {done: word('noticeRemoved'), target: {card: 'hosted'}});
    });
    return made;
  };
  actions.append(answer(word('noticeMine'), 'secondary', false), answer(word('noticeRemove'), 'danger-outline', true));
  card.append(title, el('p', 'muted', word('noticeText', {computer: computer || word('noticeUnknown'), date: shortDay(at)})), actions);
  return card;
}

async function look() {
  if (Date.now() - askedAt < HOUR) return;
  askedAt = Date.now();
  const found = await window.pilot.restoreNotices();
  if (!Array.isArray(found)) return;
  document.querySelectorAll('.restore-notice').forEach(card => card.remove());
  document.querySelector('.view[data-view="focus"] .focus-grid').before(...found.map(noticeCard));
}
/** Binds the look once at start: now, and when Focus opens. A failed look is logged and shows nothing. */
export function init() {
  const now = () => look().catch(error => console.error('restores on other computers not read', error));
  document.addEventListener('page-opened', event => { if (event.detail === 'focus') now(); });
  now();
}
