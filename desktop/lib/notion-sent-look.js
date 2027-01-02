// After a move to our servers: nothing is sent automatically until Notion has been read once for what was sent there (src/stores/move_sent.py).
// Why (2 Jan 2027): an application marked in Notion after the move's one check stayed behind, and Full automation could send it a second time.
// Invariants: Notion is only read. Held only after a move, with the Notion key still kept (no key: nothing to read, so no hold); the look is repeated until it works.
// Guard: test/unit/main/notion-sent-look.test.js.
import * as pipelineRun from './pipeline-run.js';
import {log as appLog} from './log.js';

/** Whether Notion still has to be read for what was sent. */
export function sentUnchecked(storage) {
  const move = storage.settings?.().serverMove;   // a screen test hands a storage of paths only
  return move?.state === 'done' && move.to === 'server' && !move.sentLookedAt && !!storage.keptNotionKey?.();
}

const AGAIN_MS = 10 * 60 * 1000;   // how often the look is tried (lib/move-data-handlers.js)
/** -> when an automatic press may be asked again: held for the look, else `otherwise` (the LinkedIn turn's own time, if it waits). */
export const heldUntil = (storage, now, otherwise = 0) => (sentUnchecked(storage) ? now + AGAIN_MS : otherwise);

/** The one look; does nothing once it worked. -> true when nothing is held afterwards. */
export async function lookForSent(storage, {run = pipelineRun.run, now = Date.now, log = appLog} = {}) {
  if (!sentUnchecked(storage)) return true;
  const {code, stdout} = await run(storage, ['src.stores.move_sent'], undefined, {...storage.settings().notionIds, NOTION_TOKEN: storage.keptNotionKey()}).catch(() => ({code: 1}));
  if (code !== 0) { log('store', 'Notion could not be read for what was sent; automatic sending waits', {}); return false; }
  const {brought} = JSON.parse(String(stdout).trim().split('\n').pop());
  storage.saveSettings({serverMove: {...storage.settings().serverMove, sentLookedAt: now()}});
  log('store', 'Notion read for what was sent', {brought});
  return true;
}
