// The mark of a question the employer can reject on by itself: a small amber circled icon after its answer, its words in the shared tooltip.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {icon} from '../icons.js';

// A button, so the keyboard reaches it and tooltip.js (icon-only buttons) shows its words; pressing it does nothing.
export function knockoutIcon() {
  const mark = Object.assign(el('button', 'ss-knock-mark'), {type: 'button'});
  mark.setAttribute('aria-label', t('pagesDetails.knockout'));
  mark.append(icon('bang-circle'));
  return mark;
}
