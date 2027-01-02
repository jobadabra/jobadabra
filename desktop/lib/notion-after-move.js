// After a move to our servers: once a day, whether Notion still changes, so the person hears of a computer left on it (an older version there cannot be stopped from here).
// Invariants: Notion is only read. `notionChanged`: a number, null when a look failed and there was no warning before, absent before the first. A warning stays until a later look succeeds and finds
// nothing: a computer still writing to Notion does not vanish because one look failed (2 Jan 2027). After the one read for what was sent, a refusal means the access was removed: nothing is said of it. Guard: test/unit/main/notion-after-move.test.js.
import fs from 'node:fs';
import path from 'node:path';
import {writePrivate} from './private-file.js';
import * as pipelineRun from './pipeline-run.js';

const FILE = path.join('data', 'notion-at-the-move.json'), HOUR_MS = 3600 * 1000, DAY_MS = 24 * HOUR_MS, OPENED_MS = 10 * 60 * 1000;
export const STAMPS = 'moving-home-stamps.json';   // src/stores/move_since.py

/** Keeps what the move's last reading saw of Notion, before its folder goes. */
export function rememberNotion(storage, folder) {
  try { writePrivate(storage.path(FILE), fs.readFileSync(path.join(folder, STAMPS), 'utf8')); } catch {}
}

/** A move from this computer's own files: no reading of Notion to compare with, an older move's included. */
export const forgetNotion = storage => fs.rmSync(storage.path(FILE), {force: true});

const refused = stdout => { try { return !!JSON.parse(String(stdout).trim().split('\n').pop()).refused; } catch { return false; } };

/** -> how many Notion pages changed since the move (0: none, or not known). Asks Notion at most once a day (`opened`: Data & backup is open and says "You can now remove", so once in 10 minutes); without an answer again after an hour (the person may have taken Jobadabra's access to Notion away for good). */
export async function notionChanges(storage, {run = pipelineRun.run, now = Date.now(), opened = false} = {}) {
  const move = storage.settings().serverMove;
  if (move?.state !== 'done' || move.to !== 'server' || move.from === 'sqlite') return 0;
  const read = move.sentLookedAt || move.sentCheckedAt, offers = move.notionChanged === 0 && read;   // offers: the window says "You can now remove"
  if (now - (move.lookedAt || 0) < (opened && offers ? OPENED_MS : DAY_MS)) return move.notionChanged || 0;
  const looked = (at, more = {}) => storage.saveSettings({serverMove: {...storage.settings().serverMove, lookedAt: at, ...more}});
  const warned = move.notionChanged > 0 ? move.notionChanged : 0;
  const failed = at => { looked(at, {notionChanged: warned || null}); return warned; };
  if (!fs.existsSync(storage.path(FILE))) return failed(now);   // the move kept nothing to compare with
  const {code, stdout} = await run(storage, ['src.stores.move_since', storage.path(FILE)], undefined, {...storage.settings().notionIds, JOBADABRA_STORE: 'notion', NOTION_TOKEN: storage.keptNotionKey()}).catch(() => ({code: 1}));
  // Why (3 Jan 2027): the one read is done, or the person said they checked Notion, and Notion refuses us: they removed the access, as told to. No "couldn't check"; an earlier warning stays.
  if (code !== 0 && read && refused(stdout)) { looked(now, {notionChanged: warned || undefined}); return warned; }
  if (code !== 0) return failed(now - DAY_MS + HOUR_MS);
  const {changed} = JSON.parse(String(stdout).trim().split('\n').pop());
  if (changed === null) return failed(now);   // nothing seen, but not all could be: never worded as "nothing changed", and an earlier warning stays
  looked(now, {notionChanged: changed});
  return changed;
}
