// The drawer's actions as a row of icon buttons, one press each: the entries its menu had, each name in the tooltip.
// Why (owner, 21 Dec 2026: "instead of putting all the buttons in the actions menu. Let's use icons. and display all the buttons. Tooltips should show what each button do").
// The rows of the list keep their dots menu. Guard: integration/app/screen-row-menu.test.js, test/unit/renderer/icon-actions.test.js.
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {icon} from '../icons.js';
import {drawActions} from './action-row.js';
import {$} from './core.js';
import {applicationMenu} from './session-menu.js';

const GAP = '-';
/** The entries the drawer does not already offer: not the ones named in `shown` (its main buttons, its link on top), and no line left at an end or beside another. */
export function notShown(entries, shown) {
  const left = entries.filter(entry => entry === GAP || !shown.includes(entry.label));
  return left.filter((entry, at) => entry !== GAP || (left.slice(0, at).some(one => one !== GAP) && left[at + 1] && left[at + 1] !== GAP));
}

/**
 * Draws what the drawer's application can do into its footer, beside the main buttons: called after every draw of those, so nothing is offered twice and what only the open page tells (Show it) is there.
 * A button that is the same after a redraw stays the same node (action-row.js).
 */
export function paintIconActions(item) {
  const shown = [t('pagesSessionStates.viewJob').replace(/\s*↗$/, ''), ...[...$('ss-actions').querySelectorAll('button')].map(one => one.textContent.trim())];
  drawActions($('ss-more'), notShown(applicationMenu(item), shown).map(entry => {
    if (entry === GAP) return el('span', 'icon-actions-gap');
    const button = el('button', `secondary icon-btn${entry.danger ? ' is-danger' : ''}`);
    button.type = 'button';
    button.disabled = !!entry.disabled;
    button.title = entry.tip || entry.label;
    button.setAttribute('aria-label', entry.label);
    button.append(icon(entry.icon));
    button.run = entry.run;
    button.addEventListener('click', () => button.run());
    return button;
  }));
}
