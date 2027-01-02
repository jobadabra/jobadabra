// Automatically organize legacy unplaced and newly saved lines through the existing AI seam, preserving exact sources until their destinations read back.
import {createHash} from 'node:crypto';
import {openStore} from './store/index.js';
import {itemsOf, judge, saveCopy, unsureKey} from './profile-move.js';
import {contexts, destinations, headingIn} from './profile-destinations.js';
import * as clarity from './answer-clarity.js';
import {log} from './log.js';

const running = new Map(), retried = new Map(), DAY = 24 * 3600 * 1000;
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const contentKey = line => unsureKey({...line, page: ''});
const sourceKey = line => JSON.stringify([line.page, line.context, contentKey(line)]);
const lineText = line => line.label ? `${line.label}: ${line.value}` : line.value;
const placeKey = (line, destination) => JSON.stringify([line.page, contentKey(line), destination]);
const ownLines = (outline, page) => {
  const paths = contexts(outline);
  return itemsOf(outline, page, {includeOwned: true}).map(line => ({...line, context: paths.get(line.id.slice(page.length + 1)) || []}));
};
const read = async opened => Object.fromEntries(await Promise.all(['profile', 'answers'].map(async page => [page, await opened.page(page).outline()])));
const linesOf = outlines => Object.entries(outlines).flatMap(([page, outline]) => ownLines(outline, page));

// Why (2 Jan 2027): a line that did not read back where it was put waits until it or that heading changes, else every Jobs load copied it and paid for the AI again.
function stuckLines(saved, outlines, lines) {
  const places = new Set(Object.values(outlines).flatMap(outline => outline.filter(each => each.type?.startsWith('heading_')).map(each => JSON.stringify(contexts(outline).get(each.id)))));
  const entries = saved.filter(entry => places.has(entry.path) && lines.some(line => placeKey(line, entry.path) === entry.key));
  return {
    entries,
    holds: line => entries.some(entry => placeKey(line, entry.path) === entry.key),
    add: (lines, sources, to) => {
      const path = JSON.stringify(to);
      entries.push(...lines.filter(line => sources.has(sourceKey(line))).map(line => ({key: placeKey(line, path), path})));
      log('profile', 'a saved line did not read back where it was put; it stays where it was', {lines: sources.size});
    },
  };
}
/** Removes the line we just added under the heading (never one that was there), only when it is the one new block of the page. */
async function takeBack(page, headingId, before, existed) {
  if (existed) return;
  const after = await page.outline(), at = after.findIndex(each => each.id === headingId);
  if (after.length === before.length + 1 && at >= 0) await page.remove(after[at + 1], {ifUnchanged: true});
}

/** Join concurrent reads. The in-memory retry timer holds only a digest/deadline, never a second source of applicant data. */
export function organize(storage, options = {}) {
  const key = storage.dir;
  if (running.has(key)) return running.get(key);
  const task = route(storage, options).finally(() => { if (running.get(key) === task) running.delete(key); });
  running.set(key, task);
  return task;
}
async function route(storage, {fetcher, ai = {}, now = new Date(), copy = saveCopy, fresh = []} = {}) {
  const pending = storage.settings().profileUnsure || [], empty = {judged: 0, moved: 0, unclear: 0};
  if (!(ai.client || ai.apiKey) || (!pending.length && !fresh.length)) return empty;
  const stamp = digest(pending), retry = retried.get(storage.dir);
  if (!fresh.length && retry?.stamp === stamp && now.getTime() < retry.after) return empty;
  const opened = openStore(storage, {fetcher, cache: false}), outlines = await read(opened);
  const wanted = new Set(pending.map(unsureKey)), freshIds = new Set(fresh.map(line => line.id));
  const catalogue = destinations(outlines), byId = new Map(catalogue.map(each => [each.id, each]));
  const lines = linesOf(outlines), stuck = stuckLines(storage.settings().profileStuck || [], outlines, lines);
  const candidates = lines.filter(line => (wanted.has(unsureKey(line)) || freshIds.has(line.id)) && !stuck.holds(line));
  if (!candidates.length) return empty;
  const judged = await judge(candidates, ai, {destinations: catalogue});
  // The person may have edited a line while the model answered. A stale decision must never recreate that previous value.
  const current = linesOf(await read(opened)), live = new Set(current.map(sourceKey));
  const chosen = new Map(), incompatible = new Set(), handled = new Set();
  for (const line of candidates) {
    const said = judged.get(line.id), identity = sourceKey(line);
    if (!live.has(identity)) continue;
    if (said?.home === 'stay' || said?.clarity === 'prose' || line.home) { handled.add(identity); continue; }   // prose stays put and is never retried (3 Nov 2026)
    if (!byId.has(said?.home)) continue;
    if (chosen.has(identity) && chosen.get(identity).home !== said.home) incompatible.add(identity);
    chosen.set(identity, {line, home: said.home});
  }
  for (const identity of incompatible) chosen.delete(identity);
  const groups = new Map();
  for (const [identity, {line, home}] of chosen) {
    const destination = byId.get(home);
    if (destination.page === line.page && JSON.stringify(destination.path) === JSON.stringify(line.context)) { handled.add(identity); continue; }
    const key = `${home}\n${contentKey(line)}`;
    if (!groups.has(key)) groups.set(key, {destination, line, sources: new Set()});
    groups.get(key).sources.add(identity);
  }
  if (groups.size) await copy(storage, {fetcher, now});
  let moved = 0;
  const removeExact = async (page, identity) => {
    const outline = await opened.page(page).outline();
    const line = ownLines(outline, page).find(each => sourceKey(each) === identity);
    if (!line) return false;
    const id = line.id.slice(page.length + 1), block = outline.flatMap(each => each.rows || [each]).find(each => each.id === id);
    return opened.page(page).remove(block, {ifUnchanged: true});
  };
  // Each move reads its source again after backup/heading IO, verifies the destination, then conditionally removes only unchanged originals.
  for (const {destination, line, sources} of groups.values()) {
    const page = opened.page(destination.page);
    const liveSources = async () => linesOf(await read(opened)).filter(each => sources.has(sourceKey(each)));
    if (!(await liveSources()).length) continue;
    let outline = await page.outline(), heading = headingIn(outline, destination);
    if (!heading && !destination.canonical) throw Error('The saved-line destination changed; originals were kept');
    if (!heading) {
      const id = await page.appendHeading(destination.heading);
      outline = await page.outline();
      heading = outline.find(each => each.id === id);
      // Why (#2313): groups share this catalogue object, so later lines must use the persisted nested path too.
      if (heading) destination.path = contexts(outline).get(heading.id);
    }
    if (!heading) throw Error('The saved-line heading did not save; originals were kept');
    if (!(await liveSources()).length) continue;
    const target = {...line, page: destination.page, context: destination.path}, targetKey = sourceKey(target);
    const existed = ownLines(outline, destination.page).some(each => sourceKey(each) === targetKey);
    const before = await page.outline();
    if (!existed) await page.insertAfter(heading.id, [lineText(line)]);
    const targetExists = async () => ownLines(await page.outline(), destination.page).some(each => sourceKey(each) === targetKey);
    if (!await targetExists()) {   // our copy goes again, the originals stay, and the other lines go on
      await takeBack(page, heading.id, before, existed);
      stuck.add(candidates, sources, destination.path);
      continue;
    }
    let removed = 0;
    // Re-read after every removal: Markdown IDs are line numbers and a person can edit Notion between requests.
    for (const identity of sources) {
      if (identity === targetKey) continue;
      let original;
      while ((original = (await liveSources()).find(each => sourceKey(each) === identity))) {
        if (!await targetExists()) throw Error('The saved-line destination changed; remaining originals were kept');
        if (!await removeExact(original.page, identity)) break;
        removed++;
      }
    }
    if (!removed && !existed) await removeExact(destination.page, targetKey);   // discard only our unchanged stale copy, never a person's edit
    if (removed || existed) {
      moved++;
      for (const identity of sources) if (!(await liveSources()).some(each => sourceKey(each) === identity)) handled.add(identity);
    }
  }
  const tracked = new Map(pending.map(entry => [unsureKey(entry), entry]));
  for (const line of candidates) if (!tracked.has(unsureKey(line))) tracked.set(unsureKey(line), {page: line.page, label: line.label, value: line.value});
  const remaining = [...tracked.values()].filter(entry => {
    const matches = candidates.filter(line => unsureKey(line) === unsureKey(entry));
    return !matches.length || matches.some(line => !handled.has(sourceKey(line)));
  });
  storage.saveSettings({profileUnsure: remaining, profileStuck: stuck.entries});
  clarity.record(storage, candidates, judged, {now, present: linesOf(await read(opened)), rubric: true});
  retried.set(storage.dir, {stamp: digest(remaining), after: now.getTime() + DAY});
  log('profile', 'unplaced lines organized from validated AI destinations', {requestedBy: 'saved questions read', sources: candidates.length, moved, remaining: remaining.length, stale: candidates.filter(line => !live.has(sourceKey(line))).length});
  return {judged: candidates.length, moved, unclear: candidates.filter(line => clarity.UNCLEAR[judged.get(line.id)?.clarity]).length};
}
