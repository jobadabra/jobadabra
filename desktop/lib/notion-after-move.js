// After a move to our servers: once a day, whether Notion still changes, so the person hears of a computer left on it (an older version there cannot be stopped from here).
// Invariant: Notion is only read. No answer changes nothing. Guard: test/unit/main/notion-after-move.test.js.
import fs from 'node:fs';
import path from 'node:path';
import {writePrivate} from './private-file.js';
import * as pipelineRun from './pipeline-run.js';

const FILE = path.join('data', 'notion-at-the-move.json'), DAY_MS = 24 * 3600 * 1000;
export const STAMPS = 'moving-home-stamps.json';   // src/stores/move_since.py

/** Keeps what the move's last reading saw of Notion, before its folder goes. */
export function rememberNotion(storage, folder) {
  try { writePrivate(storage.path(FILE), fs.readFileSync(path.join(folder, STAMPS), 'utf8')); } catch {}
}

/** -> how many Notion pages changed since the move (0: none, or not known). Asks Notion at most once a day. */
export async function notionChanges(storage, {run = pipelineRun.run, now = Date.now()} = {}) {
  const move = storage.settings().serverMove;
  if (move?.state !== 'done' || move.to !== 'server' || !fs.existsSync(storage.path(FILE))) return 0;
  if (now - (move.lookedAt || 0) < DAY_MS) return move.notionChanged || 0;
  const {code, stdout} = await run(storage, ['src.stores.move_since', storage.path(FILE)], undefined, {JOBADABRA_STORE: 'notion'}).catch(() => ({code: 1}));
  if (code !== 0) return move.notionChanged || 0;
  const {changed} = JSON.parse(String(stdout).trim().split('\n').pop());
  storage.saveSettings({serverMove: {...storage.settings().serverMove, lookedAt: now, notionChanged: changed}});
  return changed;
}
