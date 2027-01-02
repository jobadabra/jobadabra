// The notice that nothing is sent automatically yet after a move, why, and "I checked Notion": over Applying and under Apply for me (lib/notion-sent-look.js sendHold).
import {t} from '../i18n/index.js';
import {addCommand} from './palette.js';

const HOSTS = ['send-hold-applying', 'send-hold-schedule'], EVERY_MS = 30_000;
const SAID = {presses: 'helperFlow.heldPresses', notion: 'helperFlow.heldNotion', notion_access: 'helperFlow.heldNotionAccess'};   // 'moving': the move's own window says it
const CAN_SAY_CHECKED = new Set(['notion', 'notion_access']);

/** Draws the notice into both places from what the app says now; hidden when nothing is held. */
export async function drawSendHold(pilot = window.pilot, find = id => document.getElementById(id)) {
  const {reason = ''} = await pilot.sendHold?.().catch(() => ({})) || {};
  for (const id of HOSTS) {
    const host = find(id);
    if (!host) continue;
    host.hidden = !SAID[reason];
    if (host.hidden) { host.replaceChildren(); continue; }
    const words = Object.assign(host.ownerDocument.createElement('p'), {textContent: t(SAID[reason])});
    const button = CAN_SAY_CHECKED.has(reason) ? Object.assign(host.ownerDocument.createElement('button'), {className: 'secondary', textContent: t('helperFlow.heldChecked')}) : null;
    button?.addEventListener('click', () => void sayChecked(pilot, find));
    host.replaceChildren(words, ...(button ? [button] : []));
  }
  return reason;
}

async function sayChecked(pilot, find) { await pilot.sendHoldChecked(); await drawSendHold(pilot, find); }

if (typeof window !== 'undefined' && window.pilot?.sendHold) {
  addCommand({group: 'Go to', name: () => t('helperFlow.heldChecked'), hint: '', keywords: 'notion move checked send held automatic', run: () => void sayChecked(window.pilot)});
  void drawSendHold();
  setInterval(() => void drawSendHold(), EVERY_MS);
}
