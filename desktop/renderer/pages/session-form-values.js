// The values beside an application's recorded answers (A68: the list named the fields and never said what went in). They come from the same record as Reports → Form fills: the newest fill of this
// job that has a field table, read once per count of filled fields, and only for the application on screen. Drawn by session-form-card.js.
import {fieldsOf} from '../form-fills-jobs.js';
import {withTimeout} from '../form-fills-view.js';
import {sameJob} from '../same-job.js';

const READ_TIMEOUT_MS = 20000, AGAIN_MS = 15000;   // a record posted after the first read is found on a later draw
const reads = new Map();   // job url → {stamp, at, rows (null while reading)}
const startOf = run => Date.parse(run?.fields?.started || run?.created_at || '') || 0;

async function rowsOf(url) {
  const runs = (await withTimeout(window.pilot.formFills(), READ_TIMEOUT_MS))?.runs || [];
  const mine = runs.filter(run => run.url && sameJob(run.url, url)).sort((a, b) => startOf(b) - startOf(a));
  let run = mine.find(one => fieldsOf(one).length);
  if (!run && mine[0]) run = (await withTimeout(window.pilot.formFill(mine[0].id), READ_TIMEOUT_MS))?.run;   // Notion keeps an older table in the page body
  return fieldsOf(run);
}

/**
 * The rows of this application's record, or null while they are read; [] when it has none. `stamp` changes when the form changed (so it is read again);
 * `redraw` is called once a read ends. A failed read is [] (the values then read "Not recorded") and is tried again later.
 */
export function recordOf(item, stamp, redraw) {
  const known = reads.get(item.url);
  if (known && known.stamp === stamp && (!known.rows || known.rows.length || Date.now() - known.at < AGAIN_MS)) return known.rows;
  const read = {stamp, at: Date.now(), rows: null};
  reads.set(item.url, read);
  rowsOf(item.url).catch(() => []).then(rows => { read.rows = rows; read.at = Date.now(); if (reads.get(item.url) === read) redraw(); });
  return null;
}

/** label → the value the record holds for it, the n-th field of one label taking the n-th row; -> (label) => {filled, value}. */
export function valueFinder(rows) {
  const left = new Map();
  const keyOf = label => String(label).slice(0, 200);   // both sides: a long screening question is found by its first 200 characters
  for (const row of rows) left.set(keyOf(row.label), [...(left.get(keyOf(row.label)) || []), row]);
  return label => ({filled: true, value: left.get(keyOf(label))?.shift()?.value ?? null});
}
