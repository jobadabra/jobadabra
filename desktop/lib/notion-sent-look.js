// After a move to our servers: the one question every automatic send asks (`sendHold`), and the look that ends the hold.
// Why (2 Jan 2027): an application marked in Notion after the move's one check stayed behind, and a Dismiss pressed on the iPhone during it waited for the next look; either job could be sent.
// Invariants: Notion is only read. Held from the switch on (unconfirmed too); ends only when the iPhone's presses were written here once and, while the Notion key is kept, Notion was read for
// what was sent; for each, the person saying they checked it ends the wait too. Asked by every automatic send: guard test/guards/safety/after-move-send-hold.test.js. Tests: test/unit/main/notion-sent-look.test.js.
import {log as appLog} from './log.js';
import {moving} from './moving-pause.js';
import {collected, noPhones} from './presses-before-move.js';

const AGAIN_MS = 10 * 60 * 1000;   // how often the look is tried (lib/move-data-handlers.js)
const afterSwitch = move => move?.to === 'server' && (move.state === 'commit' || move.state === 'done');
// The record of the move there: under `before` while a way back is not finished (server-move-back.js), so what is read and what is written are the same one.
const unfinishedBack = record => record?.to === 'mac' && !record.over;
const theMove = record => (unfinishedBack(record) ? record.before : record);
const keep = (storage, more) => {
  const record = storage.settings().serverMove;
  storage.saveSettings({serverMove: unfinishedBack(record) ? {...record, before: {...record.before, ...more}} : {...record, ...more}});
};

/** -> everything that holds automatic sending now: 'moving' alone, else 'presses' and/or 'notion' or 'notion_access' (Notion refuses us); [] to send. */
export function holds(storage) {
  if (moving()) return ['moving'];
  const move = theMove(storage.settings?.().serverMove);   // a screen test hands a storage of paths only
  if (!afterSwitch(move)) return [];
  if (move.state === 'commit') return ['moving'];
  const presses = !move.pressesAt && !move.pressesCheckedAt ? ['presses'] : [];
  const notion = move.from === 'sqlite' || move.sentLookedAt || move.sentCheckedAt || !storage.keptNotionKey?.() ? [] : [move.notionRefused ? 'notion_access' : 'notion'];
  return [...presses, ...notion];
}

/** The one question every automatic send asks -> why not now (the first of `holds`), or '' to send. */
export const sendHold = storage => holds(storage)[0] || '';

/** -> when an automatic press may be asked again: held, else `otherwise` (the LinkedIn turn's own time, if it waits). */
export const heldUntil = (storage, now, otherwise = 0) => (sendHold(storage) ? now + AGAIN_MS : otherwise);

/** The person's "I checked …" for `what` ('presses', else Notion): that one is no longer waited for. */
// Why (2 Jan 2027): ⌘K can be run at any time; said while nothing waits (an unconfirmed move, or no move at all) it would end a hold that had not begun.
export function checkedByHand(storage, what, now = Date.now) {
  const open = shownHolds(storage);   // only what the window offers: not while the first look still runs
  if (what === 'presses' ? !open.includes('presses') : !open.some(reason => reason.startsWith('notion'))) return false;
  keep(storage, {[what === 'presses' ? 'pressesCheckedAt' : 'sentCheckedAt']: now()});
  return true;
}

/** What the window says: nothing to press before the first look has been tried. */
export const shownHolds = storage => (theMove(storage.settings().serverMove)?.lookTriedAt ? holds(storage) : []);

// `run` is the engine (lib/pipeline-run.js), handed in: every automatic send imports this file, and importing the engine here closed an import cycle.
/** Writes the iPhone's presses, then reads Notion once for what was sent; each is done once. -> true when nothing is held afterwards. */
export async function lookForSent(storage, {phones = noPhones, run, now = Date.now, log = appLog} = {}) {
  const move = storage.settings().serverMove;
  if (move?.state !== 'done' || move.to !== 'server') return !sendHold(storage);
  if (!move.pressesAt && await collected(phones)) keep(storage, {pressesAt: now()});
  const tried = held => { keep(storage, {lookTriedAt: now()}); return held; };
  if (move.sentLookedAt || move.sentCheckedAt || !storage.keptNotionKey?.()) return tried(!sendHold(storage));
  const {code, stdout, error} = await run(storage, ['src.stores.move_sent'], undefined, {...storage.settings().notionIds, NOTION_TOKEN: storage.keptNotionKey()}).catch(error => ({code: 1, error}));
  let said = {};
  try { said = JSON.parse(String(stdout).trim().split('\n').pop()); } catch {}
  if (code !== 0) {
    keep(storage, {notionRefused: !!said.refused});
    log('store', 'Notion could not be read for what was sent; automatic sending waits', {refused: !!said.refused, ...(said.failed && {failed: said.failed}), ...(error && {cause: String(error.message || error).slice(0, 200)})});
    return tried(false);
  }
  keep(storage, {sentLookedAt: now(), notionRefused: false});
  log('store', 'Notion read for what was sent', {brought: said.brought});
  return tried(!sendHold(storage));
}
