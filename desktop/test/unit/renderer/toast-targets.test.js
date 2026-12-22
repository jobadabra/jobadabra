// Every pop-up and notification says where a click on it leads (owner, 27 Oct 2026: "on clicking on any notification, it should forward/redirect us
// and highlight a specific section/screen/card"): a target (renderer/targets.js), or NO_PLACE.<reason> when there is none. A new toast without one fails here.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {clean, NO_PLACE, plan} from '../../../renderer/targets.js';
import {DESKTOP, jsFiles, missing, sites, topLevel} from '../../toast-scan.js';

test('the scanner finds the toast calls (a positive control: the count only grows by new toasts)', () => {
  const all = sites();
  assert.ok(all.length >= 130, `found only ${all.length} toast calls: the scanner broke`);
  assert.ok(all.some(site => site.where.startsWith('renderer/pages/jobs-render.js')));
  assert.ok(all.some(site => site.where.startsWith('lib/kit-handlers.js')));
});

test('every toast and notification names where a click leads, or NO_PLACE with its reason', () => {
  // sayRefused(title, result, {place}): its options object names the place (or NO_PLACE.<reason> as place).
  const why = site => site.place ? (/\bplace\s*:/.test(topLevel(site.args)[2] || '') ? null : 'sayRefused needs {place: …} as its 3rd argument') : missing(site.args);
  const bad = sites().map(site => ({...site, why: why(site)})).filter(site => site.why);
  assert.deepEqual(bad.map(site => `${site.where}: ${site.why}`), [], 'give each a target ({view, section, job, session, run, card}) or NO_PLACE.<reason>, and a tone (bad | warn | good | info)');
});

test('the checker tells a target from none', () => {
  assert.equal(missing("'Saved', 'It is saved.'"), 'no target and no NO_PLACE reason');
  assert.equal(missing("'Saved', 'It is saved.', {view: 'jobs', job: code}"), 'no tone (bad | warn | good | info)');
  assert.equal(missing("'Saved', 'It is saved.', {view: 'jobs', job: code}, 'good'"), null);
  assert.match(missing("'Saved', 'x', {view: 'jobs'}, 'green'"), /not one of/);
  assert.equal(missing("'Saved', 'x', {view: 'jobs'}, result.ok ? 'good' : 'bad'"), null);
  assert.equal(missing("'Log copied', 'On the clipboard.', NO_PLACE.done, 'good'"), null);
  assert.match(missing("'x', 'y', NO_PLACE.nowhere"), /not one of/);
  assert.equal(missing("{title: 'Moved', body: `${a, b}`, target: {view: 'jobs'}, tone: 'good'}"), null);
  assert.equal(missing("{title: 'Moved', body: 'x', target: {view: 'jobs'}}"), 'no tone (bad | warn | good | info)');
  assert.equal(missing("{title: 'Moved', body: 'x', hint}"), 'no target and no NO_PLACE reason');
  assert.equal(missing("{title: 'Saved', body: 'x', action: refreshAction, tone: 'good'}"), null);   // the click runs it
  assert.equal(missing('body'), null);
  assert.deepEqual(topLevel("'a, b', `c ${d, e}`, {f: 1, g: 2}"), ["'a, b'", '`c ${d, e}`', '{f: 1, g: 2}']);
});

test('an item of the daily message is shown by its opaque id, never by an address', () => {
  assert.deepEqual(plan({view: 'jobs', item: '0123456789abcdef'}), ['view:jobs', 'item:0123456789abcdef']);
  assert.deepEqual(plan({view: 'jobs', item: 'https://evil.example'}), ['view:jobs']);
  // The panel's "Use the Built-in AI" (owner, 16 Dec 2026): the AI card opens, then switches; nothing else may ride on it.
  assert.deepEqual(plan({card: 'ai', ai: 'builtin'}), ['card:ai', 'ai:builtin']);
  assert.deepEqual(plan({card: 'letter', ai: 'builtin'}), ['card:letter']);
  assert.deepEqual(plan({card: 'ai', ai: 'gemini'}), ['card:ai']);
});

test('a card target opens that card, and a NO_PLACE reason opens nothing', () => {
  assert.deepEqual(clean({card: 'license'}), {card: 'license'});
  assert.deepEqual(plan({card: 'license'}), ['card:license']);
  assert.equal(clean({card: 'x"><img'}), null);
  for (const reason of Object.values(NO_PLACE)) assert.equal(clean(reason), null);
});

// Owner, 14 Dec 2026 (replacing 27 Oct's "just clicking them, should produce an action"): a press on a toast closes it, only its words run the step; what each press does: toast-click.test.js.
// No button LOOK inside a toast (27 Oct 2026). The one exception: the "Why dismiss?" pop-up (dismiss-reason.js), whose chips are the answers it asks for.
test('a toast is built from the shared parts (its words, its ×) and has no button look', () => {
  const read = file => fs.readFileSync(path.join(DESKTOP, file), 'utf8');
  const maker = read('renderer/pages/startup.js').split('export function toastMessage')[1].split('\nexport ')[0];
  assert.doesNotMatch(maker, /createElement\('button'\)|<button/, 'toastMessage draws no button');
  assert.match(maker, /^ {2}toast\.append\(closeToast\(toast\)\);/m, 'every toast has ×');
  assert.match(read('renderer/own-popup.js').split('export function closeToast')[1].split('\n}')[0], /stopPropagation\(\); toast\.remove\(\);/, '× opens nothing');
  const css = read('renderer/style.css');
  assert.doesNotMatch(css, /\.toast \.toast-action|\.toast button/, 'no button style inside a pop-up');
  const withButtons = jsFiles('renderer').filter(file => /className: 'toast[ '`]/.test(read(file)) && /createElement\('button'\)|el\('button'/.test(read(file)));
  assert.deepEqual(withButtons.map(file => file.replaceAll('\\', '/')).filter(file => file !== 'renderer/pages/startup.js'), ['renderer/pages/dismiss-reason.js']);
});

// A192 (owner, 22 Dec 2026: "all the toast notification related to a specific applying session or to a specific job... by clicking on it, open that job drawer or apply session drawer"): a place that
// is a whole list is for news about several jobs or a run. Each such call is counted here by file; a new one must name its job or session, or be added with why it is about several.
const LISTS = {
  'lib/background-continue-notice.js': 1,   // the unfinished applications a start goes on with (a count)
  'lib/server-env.js': 2,           // a form whose job the app does not know
  'lib/server-routes.js': 1,        // tools/notify.sh sends a job's words, not its address
  'renderer/pages/actions.js': 1,   // a task's own message, about no job
  'renderer/pages/activity-visits.js': 1,   // a browser search's result: several jobs
  'renderer/pages/batch-dock.js': 1,   // a batch just begun (a count)
  'renderer/pages/data.js': 1,      // the list was cleared
  'renderer/pages/jobs-apply.js': 1,   // a batch did not start
  'renderer/pages/jobs-export.js': 1,  // the whole list was not saved
  'renderer/pages/jobs-render.js': 1,  // a deleted job: it has no drawer any more
  'renderer/pages/jobs.js': 6,      // added jobs, kept count, load more, and three refused searches: the list
  'renderer/pages/session-cancel-all.js': 1,   // every application
  'renderer/pages/session-stop.js': 1,   // every application
  'renderer/pages/strategy.js': 1,  // the next score of every job
};
test('A192: a pop-up that names a whole list is one about several; everything else names its job or session', () => {
  const found = {};
  for (const site of sites()) {
    if (!/\{\s*view:\s*'(jobs|sessions)'\s*\}/.test(site.args) && !topLevel(site.args).includes('null')) continue;
    const file = site.where.split(':')[0].replaceAll('\\', '/');
    found[file] = (found[file] || 0) + 1;
  }
  assert.deepEqual(found, LISTS);
});

