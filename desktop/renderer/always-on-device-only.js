// The Always on card's rows for what stays on this computer: your LinkedIn sign-in, Gmail & Calendar. Guard: test/unit/renderer/always-on-device-only.test.js.
// Why (owner, 13 Nov 2026: "lets' keep Linkedin and Google sessions/credentials windows/mac only", shown "as disabled on the Always-on... for security/protection reasons"): no Always on way holds a sign-in.
import '../i18n/screens-helpers.js';
import {t} from '../i18n/index.js';
import {el, pill, tile} from './components.js';
import {ROWS} from './always-on-device-only-words.js';
import {gmailRow} from './always-on-gmail.js';

/** One disabled row like the card's Notion / API key rows: a neutral tile, the name, a "This computer only" pill and why. */
function row([id, glyph, title, line]) {
  const node = el('div', 'aon-row aon-stack is-device-only');
  node.dataset.deviceOnly = id;
  const text = el('div', 'aon-text'), head = el('div', 'aon-title');
  head.append(el('b', '', t(`helperMore.${title}`)), pill(t('helperMore.deviceOnlyPill'), 'neutral'));
  text.append(head, el('p', 'muted small', t(`helperMore.${line}`)));
  node.append(tile(glyph, 'neutral'), text);
  return node;
}

// Why (owner, 15 Dec 2026: "Yes, ON by default", Gmail through Truto only): on our servers Gmail is read (its own switch, renderer/always-on-gmail.js), so that card's
// "stays on this computer" rows leave Gmail out; the "your own accounts" card keeps both rows as they were.
const ON_SERVERS = new Set(['google']);
/** The block: a lead line, then the rows. A new node each call (one per way card). `servers`: the "our servers" card. */
export function deviceOnlyBlock({servers = false} = {}) {
  const block = el('div', 'aon-device-only');
  block.append(el('p', 'muted small aon-device-only-lead', t('helperMore.deviceOnlyLead')), ...ROWS.filter(([id]) => !(servers && ON_SERVERS.has(id))).map(row));
  return servers ? [gmailRow(), block] : [block];
}

/** Adds the block to each Always on way card present (ids: setting-cloud, setting-hosted), once. */
export function mountDeviceOnly(doc = document) {
  for (const id of ['setting-cloud', 'setting-hosted']) {
    const card = doc.getElementById(id);
    const servers = id === 'setting-hosted', home = (servers && doc.getElementById('aon-more-ours')) || card;   // our servers' part keeps it under "More" (pages/always-on-choice.js)
    if (!card || home.querySelector('.aon-device-only')) continue;
    const parts = deviceOnlyBlock({servers}), block = parts.pop();
    card.append(...parts);
    home.append(block);
  }
}
