// After a move to our servers: the one question every automatic send asks (`sendHold`), and the look that ends the hold.
// Why (2 Jan 2027): an application marked in Notion after the move's one check stayed behind, and a Dismiss pressed on the iPhone during it waited for the next look; either job could be sent.
// Invariants: Notion is only read. Held from the switch on (unconfirmed too); ends only when the iPhone's presses were written here once and, while the Notion key is kept, Notion was read for
// what was sent or the person says they checked. Asked by every automatic send: guard test/guards/safety/after-move-send-hold.test.js. Tests: test/unit/main/notion-sent-look.test.js.
import {log as appLog} from './log.js';
import {moving} from './moving-pause.js';
import * as pipelineRun from './pipeline-run.js';
import {collected, noPhones} from './presses-before-move.js';

const AGAIN_MS = 10 * 60 * 1000;   // how often the look is tried (lib/move-data-handlers.js)
const afterSwitch = move => move?.to === 'server' && (move.state === 'commit' || move.state === 'done');
const keep = (storage, more) => storage.saveSettings({serverMove: {...storage.settings().serverMove, ...more}});

/** -> why nothing may be sent automatically now: 'moving', 'presses', 'notion', 'notion_access' (Notion refuses us), or '' to send. */
export function sendHold(storage) {
  if (moving()) return 'moving';
  const record = storage.settings?.().serverMove;   // a screen test hands a storage of paths only
  const move = record?.to === 'mac' && !record.over ? record.before : record;   // a way back not finished: the account is still the home, and what held then holds now
  if (!afterSwitch(move)) return '';
  if (move.state === 'commit') return 'moving';
  if (!move.pressesAt) return 'presses';
  if (move.sentLookedAt || move.sentCheckedAt || !storage.keptNotionKey?.()) return '';
  return move.notionRefused ? 'notion_access' : 'notion';
}

/** -> when an automatic press may be asked again: held, else `otherwise` (the LinkedIn turn's own time, if it waits). */
export const heldUntil = (storage, now, otherwise = 0) => (sendHold(storage) ? now + AGAIN_MS : otherwise);

/** The person's "I checked Notion": the Notion look is no longer waited for (the iPhone's presses still are). */
export const checkedByHand = (storage, now = Date.now) => keep(storage, {sentCheckedAt: now()});

/** Writes the iPhone's presses, then reads Notion once for what was sent; each is done once. -> true when nothing is held afterwards. */
export async function lookForSent(storage, {phones = noPhones, run = pipelineRun.run, now = Date.now, log = appLog} = {}) {
  const move = storage.settings().serverMove;
  if (move?.state !== 'done' || move.to !== 'server') return !sendHold(storage);
  if (!move.pressesAt && await collected(phones)) keep(storage, {pressesAt: now()});
  if (move.sentLookedAt || move.sentCheckedAt || !storage.keptNotionKey?.()) return !sendHold(storage);
  const {code, stdout} = await run(storage, ['src.stores.move_sent'], undefined, {...storage.settings().notionIds, NOTION_TOKEN: storage.keptNotionKey()}).catch(() => ({code: 1}));
  let said = {};
  try { said = JSON.parse(String(stdout).trim().split('\n').pop()); } catch {}
  if (code !== 0) {
    keep(storage, {notionRefused: !!said.refused});
    log('store', 'Notion could not be read for what was sent; automatic sending waits', {refused: !!said.refused, ...(said.failed && {failed: said.failed})});
    return false;
  }
  keep(storage, {sentLookedAt: now(), notionRefused: false});
  log('store', 'Notion read for what was sent', {brought: said.brought});
  return !sendHold(storage);
}
