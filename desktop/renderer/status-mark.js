// A state's icon in its tinted circle (renderer/drawer-status.js), for the drawer's band and the Applying rows.
import {el} from './components.js';
import {icon} from './icons.js';

/** A state's icon in its tinted circle, for the band and the list row. */
export function statusMark(status, small = false) {
  const mark = el('span', `status-icon tone-${status.tone}${status.moving && !status.busy ? ' is-moving' : ''}${small ? ' is-small' : ''}`);
  mark.append(status.busy ? el('span', 'spinner') : icon(status.icon));
  if (small) Object.assign(mark, {title: status.title, ariaLabel: status.title});
  return mark;
}
