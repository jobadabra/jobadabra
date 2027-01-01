// A phone not heard from for over a day never reads as a green "Connected" (renderer/phone-view.js), and the old entry of a phone connected again is offered for disconnecting.
// Why (1 Jan 2027, seen in real use): after the app was reinstalled on the phone, Connections still said "Connected · iPhone …" for the old entry, and nothing showed that a new code was needed.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {phoneStanding, replacedPhone, stalePhone} from '../../../renderer/phone-view.js';

const NOW = Date.parse('2027-01-01T12:00:00Z');
const phone = (id, allowed, seen = null, name = 'iPhone') => ({id, name, allowed, seen});
const old = phone('old', '2026-12-24T10:00:00Z', '2026-12-30T10:00:00Z'), fresh = phone('new', '2027-01-01T11:00:00Z');
const say = one => `line ${one.id}`;

test('over a day unheard is stale; a phone just connected is not', () => {
  assert.deepEqual([old, fresh, phone('x', '2026-12-24T10:00:00Z', '2026-12-31T13:00:00Z')].map(one => stalePhone(one, NOW)), [true, false, false]);
});

test('the Connections row: only heard-from phones read as connected; else the last one seen, quietly', () => {
  assert.deepEqual(phoneStanding([old, fresh], say, NOW), {detail: 'iPhone', words: '', tone: ''});
  const older = phone('older', '2026-12-01T10:00:00Z', '2026-12-02T10:00:00Z', 'Other');
  assert.deepEqual(phoneStanding([older, old], say, NOW), {detail: '', words: 'iPhone · line old', tone: 'quiet'});
  assert.deepEqual(phoneStanding([], say, NOW), {detail: '', words: '', tone: ''});
});

test('the old entry of a phone connected again is the one to disconnect', () => {
  assert.equal(replacedPhone(old, [old, fresh], NOW), true);
  assert.equal(replacedPhone(fresh, [old, fresh], NOW), false);
  assert.equal(replacedPhone(old, [old, phone('other', fresh.allowed, null, 'Other')], NOW), false, 'another name is another phone');
});

test('a quiet state is drawn with its own words, never as "Connected"', async t => {
  class Node {}
  const element = tag => Object.assign(new Node(), {tag, className: '', textContent: '', children: [], dataset: {}, style: {}, classList: {add() {}, remove() {}, toggle() {}}, append(...nodes) { this.children.push(...nodes); },
    addEventListener() {}, setAttribute() {}, replaceChildren() {}, querySelector: () => null, querySelectorAll: () => []});
  const stubs = {Node, document: {getElementById: () => element(), querySelector: () => null, querySelectorAll: () => [], createElement: element, createElementNS: (_, tag) => element(tag), addEventListener() {}, dispatchEvent() {}, documentElement: element(), body: element()}};
  const before = Object.keys(stubs).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  for (const [name, value] of Object.entries(stubs)) Object.defineProperty(globalThis, name, {value, configurable: true, writable: true});
  t.after(() => { for (const [name, old] of before) { if (old) Object.defineProperty(globalThis, name, old); else delete globalThis[name]; } });
  const {stateLine} = await import('../../../renderer/state-line.js');
  const quiet = stateLine(true, '', false, 'iPhone · line old', 'quiet'), on = stateLine(true, '', false, 'iPhone · line old', '');
  assert.equal(quiet.title, 'iPhone · line old');
  assert.equal(quiet.className, 'service-state');
  assert.match(on.title, /^Connected/, 'a heard-from phone reads Connected');
  assert.doesNotMatch(quiet.title, /Connected/, 'one not heard from never does');
});

test('the dialog and the rows draw a quiet state neutral', () => {
  const source = name => readFileSync(new URL(`../../../renderer/${name}`, import.meta.url), 'utf8');
  assert.equal(source('pages/settings.js').match(/=== 'quiet' \? 'neutral'/g)?.length, 2);
  assert.match(source('pages/phone-connect.js'), /replacedPhone\(phone, view\.phones\) \? 'primary' : 'secondary'/);
});
