// What a form fill's run record is made of (moved out of extension.js, 11 Oct 2026, a pure move): who paid for the answer (billedTo), the lessons from a fill's field log,
// the run's Notion page body (runBlocks) and the store-neutral run record and its data (runRecord, runData). No AI; logRun in extension.js writes them, and only heldInNotion calls Notion, through the client it is given.
// Guarded by app-core/test/extension.test.js and desktop/test/unit/extension/local-server.test.js.

import { CONSENT_SETTING, valuesOf, withHeld, withoutPrivate } from './fill-values.js';

// "Billed to" in 🎏 Agent Runs, from the answer's own usage (the desktop app's client may be any engine; the Worker's own is Anthropic's).
// The same words as src/ai/providers/__init__.py PLAN_BILLED and API_BILLED; a provider without a row here is Anthropic's.
const API_BILLED = { anthropic: 'Anthropic API credits', openai: 'OpenAI API credits', google: 'Gemini API credits', openrouter: 'OpenRouter credits' };
const PLAN_BILLED = { anthropic: 'Claude subscription', openai: 'ChatGPT plan', google: 'Google AI plan' };
export const BILLED = [...Object.values(API_BILLED), ...Object.values(PLAN_BILLED)];
export function billedTo(usage = {}) {
  const words = usage.billing === 'subscription' ? PLAN_BILLED : API_BILLED;
  return words[usage.provider] || words.anthropic;
}

const ATS = [['greenhouse', 'Greenhouse'], ['ashbyhq', 'Ashby'], ['lever.co', 'Lever'], ['workable', 'Workable']];

// Lessons from a fill, from its field log (no AI): what kept fields from being filled, grouped.
export function learnings(run) {
  const left = (run.trace || []).filter((f) => f.outcome !== 'filled');
  const groups = {};
  for (const f of left) (groups[f.reason || 'unknown'] ||= []).push(f.label);
  return Object.entries(groups).map(([reason, labels]) => `${labels.length} left: ${reason} (${labels.slice(0, 4).join(', ')}${labels.length > 4 ? ', …' : ''})`);
}

// Which documents went in, by slot and which document ("Cover letter: this job's letter"; a file the page held already: its slot only). Both stores show it.
export const attachedOf = (run) => (run.trace || []).filter((f) => f.type === 'file' && f.outcome === 'filled').slice(0, 10)
  .map((f) => [f.label, f.source].filter(Boolean).join(': ').slice(0, 120));

// The run's page: summary, the field-by-field log as a table, and what's left for the user.
export function runBlocks(run, minutes) {
  const t = (s) => [{ type: 'text', text: { content: String(s ?? '').slice(0, 1900) } }];
  const p = (s) => ({ object: 'block', type: 'paragraph', paragraph: { rich_text: t(s) } });
  const h = (s) => ({ object: 'block', type: 'heading_3', heading_3: { rich_text: t(s) } });
  const li = (s) => ({ object: 'block', type: 'bulleted_list_item', bulleted_list_item: { rich_text: t(s) } });
  const trace = (run.trace || []).slice(0, 90);
  const blocks = [p(`${run.kit ? 'Filled from the kit' : 'Claude answered the form on the page'} in ${minutes} min; ` +
    `${trace.filter((f) => f.outcome === 'filled').length} of ${trace.length} fields filled.`)];   // no AI cost in words (owner, 8 Dec 2026); the usd field keeps it
  if (trace.length) {
    blocks.push(h('Field by field'));
    const cells = (...values) => ({ type: 'table_row', table_row: { cells: values.map(t) } });
    blocks.push({ object: 'block', type: 'table', table: { table_width: 5, has_column_header: true, children: [
      cells('Field', 'Required', 'Answer from', 'Result', 'Why / note'),
      ...trace.map((f) => cells(f.label, f.required ? 'yes' : '', f.source || '—', f.outcome === 'filled' ? '✅ filled' : '⬜ left',
        [f.reason, f.low && `check: ${f.low}`].filter(Boolean).join(' · '))),
    ] } });
  }
  const lessons = learnings(run);
  if (lessons.length) { blocks.push(h('Learnings')); blocks.push(...lessons.map(li)); }
  if ((run.todo || []).length) { blocks.push(h('Left for you')); blocks.push(...run.todo.map(li)); }
  if (attachedOf(run).length) { blocks.push(h('Attached')); blocks.push(...attachedOf(run).map(li)); }
  if (run.debug) {
    // The full record (step timings, the form as read, every answer and its source, dropdown clicks, errors).
    const json = JSON.stringify(withoutPrivate(run).debug, null, 1).slice(0, 190000);
    const chunks = [];
    for (let i = 0; i < json.length; i += 1900) chunks.push({ type: 'text', text: { content: json.slice(i, i + 1900) } });
    blocks.push(h('Debug data'));
    for (let i = 0; i < chunks.length; i += 100) {
      blocks.push({ object: 'block', type: 'code', code: { language: 'json', rich_text: chunks.slice(i, i + 100) } });
    }
  }
  return blocks;
}

// A form fill by the extension, as a row in 🎏 Job Apply — Agent Runs (same columns as the agent runs).
// One fill run's values, whichever store keeps them (src/stores AGENT_RUN_FIELDS + AGENT_RUN_EXTRAS): logRun() writes them as Notion's
// 🤖 Agent Runs columns, the desktop's store on this Mac as an agent_runs record. `job`: the tracked job's summary, if any.
export function runRecord(run, job = {}) {
  const host = (() => { try { return new URL(run.url).hostname; } catch { return ''; } })();
  const minutes = Math.round((Date.parse(run.ended) - Date.parse(run.started)) / 600) / 100;
  const status = run.unfilled ? 'Needs input' : 'Ready';
  return {url: run.url, ats: (ATS.find(([key]) => host.includes(key)) || [null, 'Other'])[1], outcome: status,
    learnings: learnings(run).join(' · ') || (run.todo || []).join(' · '),
    fields: {job: job.title || '', company: job.company || '', agent: 'Extension', status, started: run.started, ended: run.ended, minutes,
      field_count: Number(run.fields) || 0, unfilled_required: Number(run.unfilled) || 0, tokens_total: 0,
      billed_to: BILLED.includes(run.billed_to) ? run.billed_to : run.usd ? 'Anthropic API credits' : 'Unknown',   // an older extension sends no billed_to
      reason: run.kit ? 'Filled from the kit' : 'The AI answered the form',
      data: runData(run)}};
}

/** The record's data as JSON that fits the 100 pieces: cut off there it would no longer parse, so the longest values are halved until it fits. */
function fitted(data) {
  let json = JSON.stringify(data);
  const rows = (data?.fields || []).map(row => ({ ...row }));
  while (json.length > 190000) {
    const longest = rows.reduce((best, row) => ((row.value?.length || 0) > (best?.value?.length || 0) ? row : best), null);
    if (!(longest?.value?.length > 100)) return JSON.stringify({ ...data, fields: rows.map(({ value, ...row }) => row), steps: [] });   // nothing left to halve: the values and timings go, never half a JSON
    longest.value = longest.value.slice(0, Math.floor(longest.value.length / 2));
    json = JSON.stringify({ ...data, fields: rows });
  }
  return json;
}
// The two columns a fill's row also carries in Notion: its company, and the table as `Data` (A186: without it the window showed no fields). 1,900 characters a text part, Notion's limit.
export function notionExtras(f) {
  const json = fitted(f.data), parts = [];
  for (let at = 0; at < json.length && parts.length < 100; at += 1900) parts.push({ type: 'text', text: { content: json.slice(at, at + 1900) } });
  return { Data: { rich_text: parts }, Company: { rich_text: [{ type: 'text', text: { content: String(f.company || '').slice(0, 200) } }] } };
}

/**
 * The form as it stood at Send (`run.held`, extension/held-at-send.js) put into the fill's Notion row `run.update`: its own Data with the new values. `call(path, method, body)`: the Notion client.
 * -> {ok, id}, or {ok: false, skipped: true} for any other update and for a row without Data (a workspace that has no such column).
 */
export async function heldInNotion(call, run) {
  const skipped = { ok: false, skipped: true };
  if (!Array.isArray(run.held) || !/^[\w-]{1,64}$/.test(String(run.update))) return skipped;
  const page = await call(`pages/${run.update}`, 'GET');
  const json = (page?.properties?.Data?.rich_text || []).map((part) => part.plain_text ?? part.text?.content ?? '').join('');
  if (!json) return skipped;
  const data = JSON.parse(json);
  await call(`pages/${run.update}`, 'PATCH', { properties: { Data: notionExtras({ data: { ...data, fields: withHeld(data.fields, run.held, data.private) } }).Data } });
  return { ok: true, id: String(run.update) };
}

// The page body's table, "Left for you" and step timings as the record's `fields.data` (spec "Agent run shapes"), so the store on this Mac
// keeps what Notion's page shows (desktop renderer/pages/form-fills.js). Each filled row's value too (fill-values.js): the record stays in the person's own store, this Mac or their own Notion (the row's Data column, notionExtras).
const cut = (value, n = 200) => String(value ?? '').slice(0, n);
// What the consent setting accepted keeps its full words (2,000 characters): the sent application lists them (owner, 23 Dec 2026).
/** `given` (the extension's run) -> the record's data: rows with their kept values, what is left, attachments and step timings; fields named private keep no value. */
export function runData(given) {
  const run = withoutPrivate(given);
  const values = valuesOf(run);
  return {
    fields: (run.trace || []).slice(0, 90).map((f, at) => ({...(values[at] === null ? {} : {value: values[at]}), label: cut(f.label, f.source === CONSENT_SETTING ? 2000 : 200), required: !!f.required, source: cut(f.source, 60),
      outcome: f.outcome === 'filled' ? 'filled' : 'left', confidence: f.low ? 'low' : '', reason: cut([f.reason, f.low && `check: ${f.low}`].filter(Boolean).join(' · '))})),
    left_for_you: (run.todo || []).slice(0, 30).map((item) => cut(item)),
    attachments: attachedOf(run),
    ...(run.private?.length ? {private: run.private.slice(0, 30).map((label) => cut(label))} : {}),   // their values are never added at Send either
    steps: (run.debug?.steps || []).slice(0, 60).map(({step, ms}) => ({step: cut(step, 60), ms: Math.max(0, Math.round(Number(ms) || 0))})),
  };
}
