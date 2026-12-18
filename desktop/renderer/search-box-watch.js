// Watches the Jobs search box for letters that do not arrive, and writes one app-log line with counts only (never the typed text).
// Why (owner, 18 Dec 2026: the box "drops the first 1-3 letters typed right after it is focused"; asked how it happens: "Not sure"): the demo window
// keeps every letter, so the next time it happens the app log says which way they were lost: short in the box, or pressed while focus was elsewhere.

const EARLY_MS = 2000;   // a key pressed elsewhere this soon after the box took focus is counted as meant for the box
const typing = event => event.key?.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey;

/**
 * The watch's state machine, without the DOM. deps: {now() -> ms, log(what, fields)}.
 * -> {focus(value), boxKey(event, selected), otherKey(event, where), input(value)}: focus starts a count; a key that edits (Backspace, a shortcut, a paste, typing over a selection) stops it.
 */
export function searchBoxWatch({now, log}) {
  let state = null;
  return {
    focus(value) { state = {at: now(), start: value.length, pressed: 0, missed: 0, missedOn: '', done: false}; },
    boxKey(event, selected = false) {   // selected: text is selected, so this key replaces it and the length can shrink with nothing lost
      if (!state || state.done) return;
      if (selected) { state.done = true; return; }   // a key over selected text ends the count: nothing it removes was lost
      if (typing(event)) state.pressed++; else if (event.key !== 'Shift') state.done = true;
    },
    otherKey(event, where) {
      if (!state || state.done || !typing(event) || now() - state.at > EARLY_MS) return;
      state.missed++; state.missedOn ||= where;
    },
    input(value) {
      if (!state || state.done) return;
      const kept = value.length - state.start;
      if (kept >= state.pressed && !state.missed) return;
      state.done = true;
      log('jobs search: letters lost', {pressed: state.pressed, kept: Math.max(0, kept), missed: state.missed, missedOn: state.missedOn, msSinceFocus: Math.round(now() - state.at)});
    },
  };
}

/** Wires the watch to the box (#filter-text): its focus, keys and input, and keys pressed elsewhere soon after. Logs through the app log (uiLog). */
export function watchSearchBox(box, uiLog) {
  if (!box) return;
  const watch = searchBoxWatch({now: () => performance.now(), log: (what, fields) => uiLog(what, fields)?.catch?.(() => {})});
  const where = node => node ? `${node.tagName}${node.id ? `#${node.id}` : ''}${typeof node.className === 'string' && node.className ? `.${node.className.split(/\s+/)[0]}` : ''}` : '';
  box.addEventListener('focus', () => watch.focus(box.value));
  box.addEventListener('keydown', event => watch.boxKey(event, box.selectionStart !== box.selectionEnd));
  box.addEventListener('input', () => watch.input(box.value));
  document.addEventListener('keydown', event => { if (event.target !== box) watch.otherKey(event, where(event.target)); }, true);
}
