// What still waits to be sent to the account and what it refused, in the card that says where the data is (Settings → Data & backup, #account-sync; account-devices.js puts them there): the sentences, Show, and per change Try again and Drop.
import '../i18n/account-devices.js';
import {el} from './components.js';
import {t} from '../i18n/index.js';

const WHAT = {events: 'history', interviews: 'interview', texts: 'profileText', settings: 'settingsText'};

/** One refused change in plain words: the job, what was changed, why. */
export function refusedLine(row) {
  const fields = row.fields || [];
  const what = row.table === 'files' ? t('accountDevices.file', {name: row.name})
    : row.table === 'sections' ? t('accountDevices.section', {name: row.name})
      : t(`accountDevices.${WHAT[row.table] || (fields.includes('status') ? 'statusChange' : fields.includes('stage') ? 'stageChange' : 'details')}`);
  const why = row.why === 'sent' ? t('accountDevices.whySent') : row.why === 'too large' ? t('accountDevices.whyBig', {n: row.limit}) : t('accountDevices.whyUnread');
  return {title: [row.job, what].filter(Boolean).join(': '), why};
}

/** The nodes for `sync` ({waiting, refused, notHere}); `list()` -> the refused rows, `act(id, what, button)` does one. */
export function syncLines(sync, {list, act} = {}) {
  const {waiting, refused, notHere} = sync || {}, nodes = [];
  const boxed = () => { if (!nodes.length) return []; const box = el('div', 'aon-sync'); box.append(...nodes); return [box]; };
  if (notHere) nodes.push(el('p', 'small', t('accountDevices.notHere')));
  else if (waiting) nodes.push(el('p', 'muted small', t('accountDevices.waiting', {count: waiting})));
  if (!refused) return boxed();
  const line = el('div', 'aon-refused'), show = el('button', 'secondary', t('accountDevices.show')), rows = el('div', 'aon-refused-list');
  show.type = 'button';
  rows.hidden = true;
  show.addEventListener('click', async () => {
    rows.hidden = !rows.hidden;
    if (rows.hidden) return;
    rows.replaceChildren(...(await list()).map(row => {
      const said = refusedLine(row), item = el('div', 'aon-row'), words = el('div', 'aon-words');
      const button = (label, what) => {
        const node = el('button', 'secondary', label);
        node.type = 'button';
        node.addEventListener('click', () => act(row.id, what, node));
        return node;
      };
      words.append(el('b', '', said.title), el('p', 'muted small', said.why));
      const ways = row.why === 'sent' ? [el('span'), button(t('accountDevices.ok'), 'ok')] : [button(t('accountDevices.again'), 'retry'), button(t('accountDevices.drop'), 'drop')];
      item.append(words, ...ways);
      return item;
    }));
  });
  line.append(el('p', 'small', t('accountDevices.refused', {count: refused})), show);
  nodes.push(line, rows);
  return boxed();
}
