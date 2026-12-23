// A CV's name in the drawer, opening the file that is in the form (lib/form-file-handlers.js), in "Ready to send" and in "What was sent". Guard: test/unit/renderer/sent-list.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {NO_PLACE} from '../targets.js';

/** The names of `session`'s files that can be opened; [] when none can. */
export const openable = session => Promise.resolve(window.pilot.formFiles?.(session)).then(names => (Array.isArray(names) ? names : []), () => []);

/** `name` as a link that opens the file. `toast(title, text, place, tone)` says it when the file is gone. */
export function fileLink(session, name, toast) {
  const link = Object.assign(el('a', 'link rv-a', name), {href: '#', title: t('pagesReadyReview.openFile', {name})});
  link.addEventListener('click', async event => {
    event.preventDefault();
    const done = await Promise.resolve(window.pilot.formFileOpen(session, name)).catch(() => null);
    if (!done?.ok) toast?.(t('pagesCommon.tryAgain'), name, NO_PLACE.itself, 'warn');
  });
  return link;
}
