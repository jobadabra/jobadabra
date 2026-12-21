// The drawer of an application the person is ending (Cancel application, Dismiss job, Cancel all): it says "Cancelling…" from the yes until it is gone, with nothing in it to press.
// Why (owner, 21 Dec 2026: "Cancelling an application, doesn't show any loading/progress state. Let's fix this"): the store write takes 6-9 s; the app told the window at once, but only a small pill
// and the Cancel all entry in ⋯ read it, while the title and every button stayed as before. Its close stays usable. Guard: integration/app/screen-cancelling.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {$} from './core.js';
import {actionButton, drawActions} from './action-row.js';

/** Draws the ending over what the drawer shows for `item`, or takes it back once it is refused (the draw before this one is the item's own state again). */
export function paintEnding(item) {
  const ending = !!item.cancelling, words = t('pagesSessionStates.cancelling');
  $('ss-drawer')?.classList.toggle('is-ending', ending);
  for (const part of document.querySelectorAll('#ss-drawer .ss-drawer-body, #ss-drawer .ss-drawer-foot')) part.inert = ending;
  if (!ending) return;
  $('ss-next-title').textContent = words;
  const state = $('ss-next-state');
  delete state.dataset.since; delete state.dataset.prefix;
  state.textContent = '';
  $('ss-stage').replaceChildren();
  $('ss-question').replaceChildren(el('p', 'rich-p muted small', t('pagesSessionStates.cancellingNote')));
  const busy = actionButton(words, 'secondary', () => {});
  busy.disabled = true;
  busy.setAttribute('aria-busy', 'true');
  drawActions($('ss-actions'), [busy]);
}
