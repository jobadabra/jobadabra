// The store on this Mac, desktop side: the user's texts are Markdown files in the app's folder (profile.md, answers.md, knowledge.md),
// the same files the engine's sqlite adapter reads (lib/pipeline-env.js passes their paths). Tracked records (applications, runs…) live
// in the engine's data/tracker.sqlite and are reached through engine commands, never opened here. Spec:
// docs/superpowers/specs/2026-10-09-store-adapters.md. Guarded by desktop/test/unit/main/store-contract.test.js.
import fs from 'node:fs';
import path from 'node:path';
import {rowInAppLanguage} from '../../renderer/run-skipped.js';
import {osText} from '../../i18n/platform.js';
import * as engine from './engine.js';
import * as md from './markdown-page.js';
import {splitNotes} from '../../renderer/notes-aside.js';
import {fromRecord} from '../run-rows.js';
import {TEXT_FILES} from './text-files.js';

export const NAME = 'sqlite';
export const CAPS = new Set();
export const LABEL = osText('This Mac', process.platform);   // what the window calls this store
export const FILES = TEXT_FILES;
// Recent activity reads two weeks back (the list shows the latest 25).
const RUN_DAYS = 14;
// What run-rows.js fromRecord reads of a run: not its report, log or details.
const RUN_COLUMNS = ['id', 'kind', 'where', 'status', 'started_at', 'finished_at', 'summary', 'result', 'progress', 'trigger', 'mode', 'run_url', 'application', 'stats', 'log_id'];
const REREAD_MS = 5 * 60_000;   // a read at least this often, should a change ever leave the files' times as they were
// The store's database files as they stand: this computer's, and each account's cache. '' when there is none to look at (always read then).
function dataStamp(storage) {
  const at = file => { try { const s = fs.statSync(file); return `${s.mtimeMs}:${s.size}`; } catch { return ''; } };
  let folders; try { folders = [storage.path('data')]; } catch { return ''; }
  try { folders.push(...fs.readdirSync(path.join(folders[0], 'account')).map(id => path.join(folders[0], 'account', id))); } catch { /* no account here */ }
  const marks = folders.flatMap(folder => [at(path.join(folder, 'tracker.sqlite')), at(path.join(folder, 'tracker.sqlite-wal'))]);
  return marks.some(Boolean) ? marks.join('|') : '';
}
// A run's id from its link (store:cron_runs/<id>, run-rows.js recordLink), or the id itself.
const runId = link => String(link || '').replace(/^store:cron_runs\//, '');
const lines = value => (Array.isArray(value) ? value : String(value || '').split('\n')).filter(line => String(line).trim());
// Inline Markdown a report can hold, the marks src/stores/notion_blocks.py INLINE reads: an escape, code, bold, italic, a link.
const INLINE = /\\(.)|`([^`]*)`|\*\*(.+?)\*\*|\*(.+?)\*|\[((?:\\.|[^\]\\])*)\]\(([^)\s]*)\)/gs;
const plainText = text => String(text).replace(INLINE, (_, escaped, code, bold, italic, label) => escaped ?? code ?? plainText(bold ?? italic ?? label));
// Why (5 Nov 2026, owner: "Fix it, then film"): the engine stores a report as Markdown, and every reader expects the lines a Notion run gives (notion-runs.js detail),
// so a Gmail check on this Mac drew 1 card for 7 emails. The same rule as src/stores/notion_cron_runs.py _body: with sections its bullets, plain; else each line.
const reportLines = value => {
  const rows = lines(value);
  return rows.some(row => /^#{1,3} /.test(row))
    ? rows.filter(row => row.startsWith('- ')).map(row => plainText(row.slice(2)))
    : rows.map(row => row.replace(/^- /, ''));
};

// One text page over a Markdown file: `read()` gives it, `save(markdown)` keeps it (the account's store sends it on, too). Where saving takes a while,
// `inTurn(work)` runs one change at a time, so that the next one reads what this one saved.
export function pageOver(read, save, inTurn = work => work()) {
  const edit = change => inTurn(() => save(change(read())));
  return {
    blocks: async () => md.blocks(read()),
    outline: async () => md.outline(read()),
    text: async () => md.readable(read()),
    write: async markdown => inTurn(() => save(String(markdown).replace(/\s*$/, '\n'))),
    setText: async (block, value) => edit(text => md.setText(text, block, value)),
    remove: async (block, {ifUnchanged = false} = {}) => inTurn(async () => {
      const text = read();
      if (ifUnchanged) {
        const outline = md.outline(text), current = outline.flatMap(item => item.rows || [item]).find(item => item.id === block.id);
        if (!current || JSON.stringify(current.cells ?? current.text) !== JSON.stringify(block.cells ?? block.text)) return false;
      }
      await save(md.remove(text, block));
      return true;
    }),
    append: async values => { if (values.length) await edit(text => md.append(text, values)); },
    insertAfter: async (blockId, values) => edit(text => md.insertAfter(text, blockId, values)),
    appendHeading: async value => inTurn(async () => {
      const [text, id] = md.appendHeading(read(), value);
      await save(text);
      return id;
    }),
    setCell: async (row, index, value) => edit(text => md.setCell(text, row, index, value)),
  };
}

/**
 * The Profile's page: pageOver without a move's notes (renderer/notes-aside.js), the one gate for every reader and writer of the app. Reads never show the
 * block; a save works on the rest and puts the block back as it was. The whole file is storage's own (savedText), for copies, backups and the move.
 */
export const profilePage = (read, save, inTurn, {whole = false} = {}) => {
  const gated = pageOver(() => splitNotes(read()).own, next => save(splitNotes(read()).join(next)), inTurn);
  // `whole` is the screen that shows the person their own page, block included, to read and delete (renderer/pages/moved-notes.js); a line it adds at the end still goes above the block.
  return whole ? {...pageOver(read, save, inTurn), append: gated.append} : gated;
};

// The run history (src/stores cron_runs), through the engine.
export function runsThrough(storage, call, {stamp = () => dataStamp(storage), now = Date.now} = {}) {
  let last = null;   // {mark, size, at, rows}: the rows as read, mapped anew on each ask so a run goes quiet on time
  const runs = {
    // Why (3 Jan 2027, the owner's app.log): asked every 15 s, it started the engine and read two weeks of runs with their reports and logs, 925 KB a time
    // (117 MB in 32 minutes). Now: the newest `size`, only the columns drawn, and no engine run while the database's files stand as they were.
    async list({size = 25} = {}) {
      const mark = stamp();
      if (!last || !mark || last.mark !== mark || last.size !== size || now() - last.at > REREAD_MS) {
        const since = new Date(now() - RUN_DAYS * 86400000).toISOString();
        last = {mark, size, at: now(), rows: await call(storage, 'cron_runs', 'list', {since, newest: size, fields: RUN_COLUMNS})};
      }
      return last.rows.map(row => rowInAppLanguage(fromRecord(row, now())));
    },
    async close(link, reason, status = 'Failed') {
      const id = runId(link);
      const row = id && await call(storage, 'cron_runs', 'get', {run_id: id});
      if (row?.status !== 'Running') return false;
      await call(storage, 'cron_runs', 'finish', {run_id: id, status, summary: String(reason).slice(0, 1900)});
      return true;
    },
    async detail(link) {
      const row = await call(storage, 'cron_runs', 'get', {run_id: runId(link)});
      const report = reportLines(row?.report), log = lines(row?.log);
      return {message: row?.result || null, log: log.length ? log : report, report};
    },
  };
  return runs;
}

export function open(storage, {call = engine.call} = {}) {
  const page = (name, view) => {
    const file = FILES[name];
    if (!file) throw new Error(`No text called ${name}`);
    const read = () => storage.readText(file), save = markdown => storage.writeText(file, markdown);
    return name === 'profile' ? profilePage(read, save, undefined, view) : pageOver(read, save);
  };
  return {name: NAME, label: LABEL, caps: CAPS, page, runs: runsThrough(storage, call), link: () => null, textLink: () => null};
}
