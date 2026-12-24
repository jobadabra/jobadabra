// "What was sent" under a confirmed application in the drawer (owner, 23 Dec 2026): the answers of the form's own record (Reports → Form fills), to read only, the CV and the cover letter among them.
// Invariant: it draws what the record holds and nothing else; a password or a code is never in that record (app-core/src/fill-values.js, extension/page/code-boxes.js). Guard: test/unit/renderer/sent-list.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {valueCell} from '../form-fill-value.js';
import {fileLink, openable} from './form-file.js';
import {recordOf} from './session-form-values.js';

const w = (key, values) => t(`pagesReadyReview.${key}`, values);

let seen = null;   // the application on screen: {id, files, key, node}; one place for both cards that show it (just confirmed: session-live.js; saved as Sent: session-next-step.js)

/** The list for `item`, or null while there is nothing to show. `on`: {redraw(), toast()}. */
export function sentList(item, on) {
  if (!item.url) return null;
  if (seen?.id !== item.id) { const mine = seen = {id: item.id, files: []}; openable(item.id).then(names => { mine.files = names; if (names.length && seen === mine) on.redraw(); }); }
  const rows = (recordOf(item, 'sent', on.redraw) || []).filter(row => row.filled);
  if (!rows.length) return null;
  const key = JSON.stringify([rows, seen.files]);
  if (seen.key === key) return seen.node;   // the same list stays the same node: a redraw keeps the place read
  const node = el('section', 'rv sent-list'), head = el('div', 'rv-head'), list = el('ul', 'rv-list');
  head.append(el('h4', '', w('sentList')), el('span', 'muted small', w('sentCount', {count: rows.length})));
  list.append(...rows.map(row => {
    const line = el('li', 'rv-row'), isFile = seen.files.includes(row.value), value = isFile ? fileLink(item.id, row.value, on.toast) : valueCell(row), long = String(row.value || '').length > 200;
    if (!isFile) value.className = `rv-a${long ? ' is-long' : ''}${row.value ? '' : ' is-none'}`;
    line.append(el('span', 'rv-q', isFile ? w('cv') : row.label), value);
    return line;
  }));
  node.append(head, list);
  Object.assign(seen, {key, node});
  return node;
}
