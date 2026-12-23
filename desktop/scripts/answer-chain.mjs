#!/usr/bin/env node
// Prints how one answer of a form came about, from the record this computer keeps (desktop/lib/answer-chain.js): node desktop/scripts/answer-chain.mjs [<words of the job's address>] [<words of the question>] [--data <folder>]
// With no question it lists the job's questions, with no job the jobs. Read-only. It prints the person's answers in this terminal and nowhere else: never paste its output into an issue, a PR or Notion.
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {countsOf, createAnswerChains} from '../lib/answer-chain.js';

const day = at => new Date(at).toISOString().slice(0, 16).replace('T', ' ');
const has = (text, words) => String(text).toLowerCase().includes(String(words).toLowerCase());
const step = each => [each.place, each.fact && each.fact !== 'none' && `fact ${each.fact}`, each.value && `"${each.value}"`, each.reason, each.confidence && `${each.confidence} confidence`, each.quote && `line: "${each.quote}"`, each.note,
  each.model && `${each.model}${each.prompt ? `, prompt ${each.prompt}` : ''}`].filter(Boolean).join(' · ');

/** Pure: one field's record in lines. */
export function linesOf(field) {
  const mark = {found: '+', nothing: '-', rejected: 'x'};
  return [`${field.question}${field.required ? ' (required)' : ''} [${field.type || '?'}]`, `  ${field.outcome}${field.reason ? `: ${field.reason}` : ''} · ${day(field.at)}`,
    '  looked at, in order (+ found, - nothing, x refused):', ...field.looked.map(each => `    ${mark[each.result]} ${step(each)}`),
    `  won: ${field.won ? step(field.won) : 'nothing'}`, ...(field.wrote || field.kept ? [`  wrote "${field.wrote}", the page kept "${field.kept}"`] : []),
    ...(field.refilled ? [`  filled again ${field.refilled.times} time(s) with the same source, last ${day(field.refilled.at)}`] : []), ...(field.past || []).map(each => `  before (${day(each.at)}): ${step(each)}`),
    ...(field.corrected ? [`  you ${field.corrected.value ? `changed it to "${field.corrected.value}"` : 'cleared it'} · ${day(field.corrected.at)}`] : [])];
}

/** The app's own data folder, or the one named. */
const folderOf = named => named || process.env.JOBADABRA_USER_DATA || (process.platform === 'win32' ? path.join(process.env.APPDATA || os.homedir(), 'Job Pilotto') : process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support', 'Job Pilotto') : path.join(os.homedir(), '.config', 'Job Pilotto'));

function main(args) {
  const at = args.indexOf('--data'), named = at >= 0 ? args.splice(at, 2)[1] : '', [job, ...words] = args, question = words.join(' ');
  const jobs = createAnswerChains(path.join(folderOf(named), 'answer-chains')).list().filter(each => !job || has(each.jobUrl, job));
  if (!jobs.length) return [`No record${job ? ` for "${job}"` : ''}. It starts with the first fill after this version, and is kept 30 days.`];
  if (!job || jobs.length > 1) return jobs.map(each => { const counts = countsOf(each); return `${day(each.at)} · ${each.jobUrl} · filled ${counts.filled}, changed by you ${counts.corrected}`; });
  const fields = Object.values(jobs[0].fields).filter(each => !question || has(each.question, question));
  if (!fields.length) return [`No question with "${question}" on this job.`];
  return question ? fields.flatMap(linesOf) : fields.map(each => `${each.won ? '+' : '-'} ${each.question} · ${each.won?.place || 'nothing'}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) process.stdout.write(`${main(process.argv.slice(2)).join('\n')}\n`);
