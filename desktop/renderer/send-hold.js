// The notice that nothing is sent automatically yet after a move, why, and the "I checked …" buttons: over Applying and under Apply for me (lib/notion-sent-look.js sendHold).
import {t} from '../i18n/index.js';
import {addCommand} from './palette.js';

const HOSTS = ['send-hold-applying', 'send-hold-schedule'], EVERY_MS = 5000;
const drawn = new WeakMap();   // what each place shows: drawn again only on a change, so a focused button stays and the alert is said once
const SAID = {presses: 'helperFlow.heldPresses', notion: 'helperFlow.heldNotion', notion_access: 'helperFlow.heldNotionAccess'};   // 'moving': the move's own window says it
const BUTTON = {presses: 'helperFlow.heldCheckedPhone', notion: 'helperFlow.heldChecked', notion_access: 'helperFlow.heldChecked'};

/** Draws one notice into both places from what the app says now, a line and its button for each thing open; hidden when nothing is held. */
export async function drawSendHold(pilot = window.pilot, find = id => document.getElementById(id)) {
  const {reasons = []} = await pilot.sendHold?.().catch(() => ({})) || {}, open = reasons.filter(reason => SAID[reason]);
  for (const id of HOSTS) {
    const host = find(id);
    if (!host || drawn.get(host) === open.join()) continue;
    drawn.set(host, open.join());
    host.hidden = !open.length;
    const parts = open.flatMap(reason => {
      const words = Object.assign(host.ownerDocument.createElement('p'), {textContent: t(SAID[reason])});
      const button = Object.assign(host.ownerDocument.createElement('button'), {className: 'secondary', textContent: t(BUTTON[reason])});
      button.addEventListener('click', () => void sayChecked(pilot, reason, find));
      return [words, button];
    });
    host.replaceChildren(...parts);
  }
  return open;
}

async function sayChecked(pilot, what, find) { await pilot.sendHoldChecked(what); await drawSendHold(pilot, find); }

if (typeof window !== 'undefined' && window.pilot?.sendHold) {
  addCommand({group: 'Go to', name: () => t('helperFlow.heldChecked'), hint: '', keywords: 'notion move checked send held automatic', run: () => void sayChecked(window.pilot, 'notion')});
  addCommand({group: 'Go to', name: () => t('helperFlow.heldCheckedPhone'), hint: '', keywords: 'iphone phone move checked send held automatic', run: () => void sayChecked(window.pilot, 'presses')});
  void drawSendHold();
  setInterval(() => void drawSendHold(), EVERY_MS);
}
