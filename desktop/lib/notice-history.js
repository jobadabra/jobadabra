// The notifications history behind the menu's bell (owner, 14 Dec 2026: "in-app/system notifications history … without cluttering the UI"): what the app said by itself, and every failure, kept as data.
// Fed at two places only: lib/app-notify.js notify() and the window's toastMessage (renderer/pages/startup.js). Shown by renderer/pages/notices.js.
// Invariants: one file on this computer (notices.json), never sent anywhere; a target is cleaned before it is kept, so a line can only open a place. Guard: test/unit/main/notice-history.test.js.
import {clean, forTone} from '../renderer/targets.js';
import {toneOf} from '../renderer/toast-tone.js';
import {isOver, onePerApplication, settled, worldOf} from './notice-rules.js';

const FILE = 'notices.json', SAME_MS = 10000;
export const KEEP_DAYS = 30, KEEP_ITEMS = 500;

function read(storage) {
  try { const book = JSON.parse(storage.readText(FILE)); return {items: Array.isArray(book.items) ? book.items : []}; } catch { return {items: []}; }
}
const write = (storage, book) => storage.writeText(FILE, JSON.stringify(book));
const fresh = (items, now) => items.filter(item => now - item.at < KEEP_DAYS * 86400000).slice(0, KEEP_ITEMS);
const words = text => String(text ?? '').trim().slice(0, 600);

/** Keeps one notice; the same words again within ten seconds are the same event. `kind`: a run's kind, for its icon. -> the kept item, or null. */
export function keep(storage, {title, body, target = null, tone = 'info', kind = ''}, now = Date.now(), sessions = undefined) {
  const said = {title: words(title), body: words(body)};
  if (!said.title && !said.body) return null;
  const book = read(storage);
  if (book.items.some(item => item.title === said.title && item.body === said.body && Math.abs(now - item.at) < SAME_MS)) return null;
  const item = {id: `${now}-${Math.random().toString(36).slice(2, 8)}`, at: now, ...said, target: clean(target), tone: toneOf(tone), kind: /^\w{1,40}$/.test(kind) ? kind : '', read: false};
  const world = worldOf(storage, sessions);
  if (isOver(item, world)) item.over = true;   // Why (A197): said about a finished one, so finishing is no news that would make it read
  write(storage, {items: fresh(onePerApplication([item, ...book.items], world), now)});
  return item;
}

/** The kept notices, newest first, and how many are unread: the bell's number. Opening the list marks nothing (owner, 14 Dec 2026: "Mark as read" is the person's press). */
export function list(storage, now = Date.now(), sessions = undefined) {
  const before = read(storage).items, kept = settled(fresh(before, now), worldOf(storage, sessions));
  // Why (A197, the owner's 210 kept lines): the list already on disk is brought under the rules at its first read, and stays so.
  if (before.length && JSON.stringify(kept) !== JSON.stringify(before)) write(storage, {items: kept});
  return {items: kept.map(item => (item.target ? {...item, target: forTone(item.target, item.tone)} : item)), unread: kept.filter(item => !item.read).length};
}

/** One line (its id) or 'all' is read. */
export function markRead(storage, id) {
  const book = read(storage);
  write(storage, {items: book.items.map(item => (id === 'all' || item.id === id ? {...item, read: true} : item))});
}
