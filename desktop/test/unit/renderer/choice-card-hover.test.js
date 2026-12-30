// The choice cards (components.js choiceCards: the AI engine, Settings → Apply) under the mouse: a card not picked shows it, the picked one keeps its border.
// Why (owner, 30 Dec 2026, Settings → AI): "if card is not selected and hovering on it, nothing happens. if it's selected and I hover, it removes the outline/border."
// The hover rule outranked .is-selected (three classes against two), and its border was one step from the resting one.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

const read = name => readFileSync(new URL(`../../../renderer/${name}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...read('components.css').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({selector: selector.trim(), body}));
const hover = rules.filter(rule => /\.ui-choice[^\s,]*:hover/.test(rule.selector));

test('the hover of a choice card leaves the picked card and a disabled one as they are', () => {
  assert.ok(hover.length, 'a choice card has a hover');
  for (const {selector} of hover) {
    assert.match(selector, /:not\(\.is-selected\)/, `${selector} would take the picked card's border`);
    assert.match(selector, /:not\(:disabled\)/);
  }
});

test('the hover of a card not picked can be seen: another background, and a border of 3:1 on the card in light and dark', () => {
  const body = hover.map(rule => rule.body).join(';'), token = body.match(/border-color: var\((--[\w-]+)\)/)?.[1];
  assert.match(body, /background: var\(--surface-2\)/);
  const tokens = read('tokens.css'), values = name => [...tokens.matchAll(new RegExp(`${name}: (#[0-9a-f]{6})`, 'g'))].map(found => found[1]);
  const light = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16) / 255).map(c => (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [.2126, .7152, .0722][i], 0);
  const contrast = (a, b) => { const [low, high] = [light(a), light(b)].sort((x, y) => x - y); return (high + .05) / (low + .05); };
  const borders = values(token), cards = values('--surface-2');
  assert.ok(borders.length >= 2 && borders.length === cards.length, 'one value for each theme');
  borders.forEach((border, at) => assert.ok(contrast(border, cards[at]) >= 3, `${token} ${border} on ${cards[at]}`));
});
