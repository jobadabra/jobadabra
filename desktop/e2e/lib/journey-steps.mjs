// The application journey's reads and its report (suites/journey.mjs): the hidden form's values, the Applying row of a job, and journey-report.json with a Summary table of
// each step's times, clicks and outcome. Reads the app and its hidden browser only; writes only the run's artifacts folder and the job's Summary.
// Job: wait on state
/* global window, document */
import fs from 'node:fs';
import path from 'node:path';
import {evaluateOn, hiddenTargets} from './background-proof.mjs';
import {pollUntil} from './wait-on-state.mjs';
import {stepTimeLeft} from './wait-on-state.mjs';

/** Waits until `accepts(read())`, for as long as the running step has left; -> {value, ms}, or throws `what` with the last value read. */
export async function until(what, read, accepts = Boolean) {
  const {value, ms} = await pollUntil(read, accepts, {capMs: stepTimeLeft(), log: () => {}, what});
  if (!accepts(value)) throw new Error(`${what} | last seen: ${JSON.stringify(value)?.slice(0, 400)}`);
  return {value, ms};
}

/** The values of the hidden browser's form at `url` (its path), keyed by field name: a file input reads '(file)' when it holds one. {} when that page is not open. */
export async function hiddenForm(profile, url) {
  const wanted = new URL(url).pathname;
  const target = (await hiddenTargets(profile)).find(item => item.type === 'page' && String(item.url).includes(wanted));
  if (!target) return {};
  const expression = `Object.fromEntries([...document.querySelectorAll('#application_form [name]')].map(node => [node.name, node.type === 'file' ? (node.files?.length ? '(file)' : '') : node.value]))`;
  return await evaluateOn(target.webSocketDebuggerUrl, expression, {strict: true}) || {};
}

/** The fields of `values` other than `except` that differ between two reads: [name]. */
export const changedBesides = (before, after, except) => Object.keys({...before, ...after}).filter(name => name !== except && before[name] !== after[name]);

/** The Applying row of `form` (the sessions list's "Needs you" or "Filling" row with its role), as text, its short mark ("1 question") with the tooltip that names the question, the names of its action buttons, and how many ⋯ menus it has (its own ⋯ is no action: owner, 21 Dec 2026, "let's add this action menu in the main list."); null when not listed. */
export const applyingRow = (page, form) => page.evaluate(title => {
  const row = [...document.querySelectorAll('#ap-needs-sections li, #ss-list li')].find(li => li.querySelector('.ss-row-role')?.textContent.trim() === title);
  const named = button => button.getAttribute('aria-label') || button.textContent.trim(), buttons = row ? [...row.querySelectorAll('button')] : [], isMenu = button => button.classList.contains('ss-row-more');
  return row ? {list: row.closest('#ap-needs-sections') ? 'needs' : 'filling', text: row.textContent.replace(/\s+/g, ' ').trim(), mark: row.querySelector('.step-mark')?.textContent.trim() || '', tip: row.querySelector('.step-mark')?.dataset.tipWhole || '', buttons: buttons.filter(button => !isMenu(button)).map(named), menus: buttons.filter(isMenu).length} : null;
}, form.title);

/** The Applying counts the window shows (the stage tabs), as {needs, filling, sent}; numbers read from the app's own pipeline-counts event. */
export const applyingCounts = page => page.evaluate(() => window.__jpJourneyCounts || null);
/** Keeps the last pipeline-counts the Applying page sent (renderer/pages/applying-page.js), so a step can read the counts without a reload. */
export const watchCounts = page => page.evaluate(() => { if (window.__jpJourneyWatch) return; window.__jpJourneyWatch = true; document.addEventListener('pipeline-counts', event => { window.__jpJourneyCounts = event.detail; }); });

/** The journey's report: one row a step ({mode, step, outcome, ms: {name: ms}, clicks}); write() puts journey-report.json in `dir` and a table in the job's Summary. */
export function journeyReport() {
  const rows = [], started = Date.now();
  const add = row => rows.push({clicks: 0, ms: {}, ...row});
  const table = () => ['| Mode | Step | Outcome | Times | Clicks |', '|---|---|---|---|---|',
    ...rows.map(row => `| ${row.mode} | ${row.step} | ${row.outcome}${row.finding ? ` (${row.finding}, ${row.pr})` : ''} | ${Object.entries(row.ms).map(([name, ms]) => `${name} ${(ms / 1000).toFixed(1)} s`).join(', ') || '—'} | ${row.clicks || '—'} |`)].join('\n');
  const write = dir => {
    const wall = Math.round((Date.now() - started) / 1000);
    fs.mkdirSync(dir, {recursive: true});
    fs.writeFileSync(path.join(dir, 'journey-report.json'), JSON.stringify({wallSeconds: wall, runner: process.env.RUNNER_OS || process.platform, steps: rows}, null, 2));
    const summary = `### The application journey, start to Sent\n\nWall time ${Math.floor(wall / 60)} min ${wall % 60} s on ${process.env.RUNNER_OS || process.platform}${wall > 1200 ? ' (over 20 min)' : ''}.\n\n${table()}\n`;
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
    console.log(summary);
  };
  return {rows, add, write};
}
