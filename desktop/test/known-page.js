// Test helper: Profile → About you's fixed parts (renderer/index.html), built for tiny-dom, and what its list shows. The topics and ids are read from the page itself, so a renamed part fails here.
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../renderer/index.html', import.meta.url), 'utf8');
export const TOPICS = [...html.matchAll(/data-known-topic="(\w+)"/g)].map(match => match[1]);
const make = (id, tag = 'div') => Object.assign(globalThis.document.createElement(tag), {id});

/** The card with its boxes, to append to the body: `#answers-body` is `card.querySelector('#answers-body')`. */
export function knownCard() {
  const card = make('setting-answers');
  card.append(...['known-toolbar', 'answers-body', 'known-waiting'].map(id => make(id)));
  for (const topic of TOPICS) {
    const node = globalThis.document.createElement('section');
    node.dataset.knownTopic = topic;
    for (const [tag, part] of [['span', 'knownCount'], ['button', 'knownAll'], ['div', 'knownRows']]) { const child = globalThis.document.createElement(tag); child.dataset[part] = ''; node.append(child); }
    if (topic === 'contact') card.append(make('known-more'));
    card.append(node);
  }
  card.append(make('known-empty'), make('known-notes'));
  return card;
}
/** The lines on screen: {label, under, value, state, action, node}. */
export const lines = card => [...card.querySelectorAll('.known-row')].map(node => ({label: node.querySelector('b').textContent, under: node.querySelector('.known-words .muted')?.textContent || '', value: node.children[1].textContent,
  state: node.querySelector('.ui-pill')?.textContent || '', action: node.children[4].textContent, node}));
/** Without the contact block's own lines (Name, Email…: empty on a bare page). */
export const answered = card => lines(card).filter(line => line.node.closest('[data-known-topic]').dataset.knownTopic !== 'contact');
export const lineOf = (card, words) => lines(card).find(line => words.test(line.label));
export const viewButton = (card, key) => [...card.querySelectorAll('.segmented button')].find(button => button.dataset.view === key);
export const settle = (ms = 20) => new Promise(resolve => setTimeout(resolve, ms));
