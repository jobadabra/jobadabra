// The buttons of a list's row: the main action keeps its words and gets the orange outline; every other action is a grey icon with its words as the tooltip and the accessible name.
// Why (owner, 23 Dec 2026): "use orange outlines. And actually, when we have more than 2+ buttons, let's use icons. Only one button can have text, which is the most important/used/standard one".
// Two equal answers to one question (Yes / No) keep their words, both grey: neither is the standard one. Rule: docs/rules/desktop-ui.md "Equal rows". Guard: test/unit/renderer/row-actions.test.js.
import {icon} from './icons.js';

/** The class of a row's main button. */
export const MAIN = 'secondary is-signal';

/** Turns a worded button into its icon: `name` of icons.js; the words become the tooltip and the accessible name. Returns the button. */
export function asIcon(button, name) {
  const words = button.textContent.trim();
  button.replaceChildren(icon(name));
  button.classList.add('icon-btn', 'row-icon');
  button.classList.remove('is-signal');
  button.title = [words, button.title].filter(Boolean).join(': ');
  button.setAttribute('aria-label', words);
  return button;
}

/** Marks what a button becomes when it is not the row's main one; returns the button. */
export function withGlyph(button, name) { button.dataset.glyph = name; return button; }

/** One button of `actions` keeps its words: the one marked data-main, else the first. `equal`: the row is a question with two equal answers, so all keep theirs. */
export function oneWorded(actions, {equal = false} = {}) {
  const buttons = [...actions.children].filter(node => node.tagName === 'BUTTON');
  if (equal || !buttons.length) return;
  const main = buttons.find(button => button.dataset.main) || buttons[0];
  main.classList.add('is-signal');
  if (main !== buttons[0]) { main.remove(); actions.prepend(main); }
  for (const button of buttons) if (button !== main) asIcon(button, button.dataset.glyph || 'external');
}
