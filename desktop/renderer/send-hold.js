// The notice that nothing is sent automatically yet after a move, why, and the "I checked …" buttons: under the Applying and Ready to send headers and under Apply for me (lib/notion-sent-look.js sendHold).
import {t} from '../i18n/index.js';
import {addCommand} from './palette.js';

const HOSTS = ['send-hold-applying', 'send-hold-ready', 'send-hold-schedule', 'send-hold-drawer'], EVERY_MS = 5000;
let there = [];   // the waits the notice shows now: ⌘K offers "I checked …" for those alone
const drawn = new WeakMap();   // what each place shows: drawn again only on a change, so a focused button stays and the alert is said once
const SAID = {presses: 'helperFlow.heldPresses', notion: 'helperFlow.heldNotion', notion_access: 'helperFlow.heldNotionAccess'};   // 'moving': the move's own window says it
const BUTTON = {presses: 'helperFlow.heldCheckedPhone', notion: 'helperFlow.heldChecked', notion_access: 'helperFlow.heldChecked'};

/** Draws one notice into each place from what the app says now, a line and its button for each thing open; hidden when nothing is held. */
export async function drawSendHold(pilot = window.pilot, find = id => document.getElementById(id)) {
  const {reasons = []} = await pilot.sendHold?.().catch(() => ({})) || {}, open = reasons.filter(reason => SAID[reason]);
  there = open;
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

let inDrawer;
/** The same notice inside a held job's drawer, over its card ("The note above says why"): one node, kept while the drawer redraws. null for any other job. */
export function holdNote(background, draw = drawSendHold) {
  if (!background?.sendHold || background.sendHold === 'moving') return null;
  inDrawer ||= Object.assign(document.createElement('div'), {id: 'send-hold-drawer', className: 'callout tone-warn', role: 'alert', hidden: true});
  void draw(window.pilot, id => (id === inDrawer.id ? inDrawer : document.getElementById(id)));
  return inDrawer;
}

/** The two ⌘K commands, each listed only while the notice shows its wait. */
export function offerCommands(add = addCommand, pilot = () => window.pilot) {
  add({group: 'Go to', name: () => t('helperFlow.heldChecked'), hint: '', keywords: 'notion move checked send held automatic', when: () => there.some(reason => reason.startsWith('notion')), run: () => void sayChecked(pilot(), 'notion')});
  add({group: 'Go to', name: () => t('helperFlow.heldCheckedPhone'), hint: '', keywords: 'iphone phone move checked send held automatic', when: () => there.includes('presses'), run: () => void sayChecked(pilot(), 'presses')});
}

/** Starts the notice and its ⌘K commands (app.js, once). Never at import: the drawer imports this file, and a repeating timer there kept every drawer test's process alive. */
export function startSendHold() {
  if (!window.pilot?.sendHold) return;
  offerCommands();
  void drawSendHold();
  setInterval(() => void drawSendHold(), EVERY_MS);
}
