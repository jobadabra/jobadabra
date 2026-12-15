// LinkedIn messages, read directly (owner, 15 Dec 2026: "let's not rely on gmail. Let's read it directly from linkedin"): what is read from LinkedIn's messaging pages, and the cursor
// that says which conversations changed since the last read. Pure: the two page readers run inside the page (Runtime.evaluate of their source) and only read the DOM; nothing
// here clicks, types or changes a page. Shapes read: a conversation is a link to /messaging/thread/<id>/ in the list (its name, its time label and its last line); a message is an
// element with a data-event-urn in a thread (its sender, its text, whether it is someone else's). Guard: test/unit/main/linkedin-messages-page.test.js and the recorded page in
// desktop/integration/extension/linkedin-messages-read.test.mjs.
/* global document, location -- readList and readThread run inside the page (Runtime.evaluate of their source), never in Node */

export const MAX_CHANGED = 5;     // owner, 15 Dec 2026 (A): "up to 5 changed conversations a read"
export const KEEP_THREADS = 60;   // the cursor keeps this many conversations (the list shows ~20)
export const MAX_NEW = 5;         // messages a conversation gives per read when its last read message is unknown

/** In the page: the messaging list. -> {path, items: [{thread, url, name, time, snippet}]} (list order, newest first). */
export function readList() {
  const text = el => (el?.innerText ?? el?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const items = [], seen = new Set();
  for (const link of document.querySelectorAll('a[href*="/messaging/thread/"]')) {
    const thread = (/\/messaging\/thread\/([^/?#]+)/.exec(link.getAttribute('href') || '') || [])[1];
    if (!thread || seen.has(thread)) continue;
    seen.add(thread);
    const item = link.closest('li') || link;
    items.push({thread, url: new URL(`/messaging/thread/${thread}/`, location.origin).href, name: text(item.querySelector('h3, h2, [class*="participant-names"]')),
      time: text(item.querySelector('time')), snippet: text(item.querySelector('[class*="snippet"]')).slice(0, 200)});
  }
  return {path: location.pathname, items};
}

/** In the page: one conversation. -> {path, messages: [{id, from, text, other}]} in page order; `other` is null when the page does not say whose a message is. */
export function readThread() {
  const text = el => (el?.innerText ?? el?.textContent ?? '').replace(/[ \t]+\n/g, '\n').trim();
  const messages = [];
  let from = '';
  for (const event of document.querySelectorAll('[data-event-urn]')) {
    const group = event.closest('li') || event;
    const name = text(group.querySelector('[class*="group__name"]'));
    if (name) from = name;
    const body = event.querySelector('[class*="event-listitem__body"]') || event.querySelector('p');
    const cls = String(event.className || '');
    messages.push({id: event.getAttribute('data-event-urn'), from, text: text(body).slice(0, 8000), other: /--other\b/.test(cls) ? true : /--me\b|--self\b/.test(cls) ? false : null});
  }
  return {path: location.pathname, messages};
}

/** A list item's signature: what changes when a message arrives (its time label and last line). */
export const signature = item => `${item.time}|${item.snippet}`;

/**
 * The conversations to open, in list order, at most `limit`: the ones from the top down to the first one the cursor has with the same signature, and the ones an earlier read
 * left changed but did not open (`pending`: past the cap). With no cursor yet (the first read), none: the first read only notes what is there.
 */
export function changedSince(items, cursor, limit = MAX_CHANGED) {
  const threads = cursor?.threads;
  if (!threads) return [];
  const pending = new Set(cursor.pending || []), changed = [];
  let top = true;
  for (const item of items) {
    if (top && threads[item.thread]?.sig === signature(item)) top = false;
    if ((top || pending.has(item.thread)) && changed.length < limit) changed.push(item);
  }
  return changed;
}

/** Whose each message is: the page's own mark, else by name (the conversation's name is the other person; a group's names are all others). -> messages with `mine`.
 * The new ones: after the cursor's last read message of this conversation; when it is unknown, the trailing run of others' messages (at most MAX_NEW). */
export function newMessages(messages, conversationName, lastId) {
  const others = String(conversationName || '').toLowerCase().split(/,| and | et | und /).map(part => part.trim()).filter(Boolean);
  const marked = messages.map(m => ({id: m.id, from: m.from, text: m.text, mine: m.other === null ? !others.some(name => String(m.from || '').toLowerCase().includes(name)) : !m.other}));
  const at = lastId ? marked.findIndex(m => m.id === lastId) : -1;
  if (at >= 0) return marked.slice(at + 1);
  let start = marked.length;
  while (start > 0 && !marked[start - 1].mine && marked.length - start < MAX_NEW) start--;
  return marked.slice(start);
}

/** The cursor after a read: every list item read keeps its signature; a changed one that was not opened is `pending` for the next read. */
export function nextCursor(cursor, items, opened, at) {
  const threads = {...(cursor?.threads || {})}, done = new Map(opened.map(o => [o.thread, o.last]));
  const changed = cursor?.threads ? changedSince(items, cursor, Infinity).map(item => item.thread) : [];
  const pending = changed.filter(thread => !done.has(thread));
  for (const item of items) threads[item.thread] = {sig: signature(item), last: done.get(item.thread) || threads[item.thread]?.last || ''};
  const kept = [...new Set([...items.map(item => item.thread), ...Object.keys(threads)])].slice(0, KEEP_THREADS);
  return {at, threads: Object.fromEntries(kept.map(id => [id, threads[id]])), pending};
}
