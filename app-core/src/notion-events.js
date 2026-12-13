// What the Telegram bot writes to Notion for one application: its stage, its feedback status and one event (the history Focus and the reports read).
// Guarded by app-core/test/index.test.js.
import {botText} from './bot-copy.js';

/** One Notion API call with the bot's own token. */
export function notion(env, path, method = 'GET', body) {
  return fetch(`https://api.notion.com/v1/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${env.NOTION_TOKEN}`, 'Notion-Version': '2022-06-28', 'Content-Type': 'application/json',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

/** Stage on the Applications row plus one event row: the history the learning reports read. */
export const recordOutcome = (env, page, stage) => recordEvent(env, page, stage, { stage });

/** One 📈 Application Events row for the application; `stage` also moves it there (an answer, "Replied", moves nothing). */
export async function recordEvent(env, page, kind, { stage = '', note = '', feedback = '' } = {}) {
  const got = await notion(env, `pages/${page}`);
  if (!got.ok) throw new Error(`Notion page read failed: ${got.status}`);
  const props = (await got.json()).properties || {};
  const text = (prop) => (prop?.rich_text || prop?.title || []).map((t) => t.plain_text).join('');
  if (stage) {
    const patched = await notion(env, `pages/${page}`, 'PATCH', { properties: { Stage: { select: { name: stage } } } });
    if (!patched.ok) throw new Error(`Notion stage update failed: ${patched.status}`);
  }
  if (feedback) {
    const now = props['Feedback status']?.select?.name;
    // An old card pressed later: feedback asked for, received or skipped since then is never overwritten, and the person is told (src/feedback.py act refuses it too).
    if (kind !== 'Feedback reviewed' && now && now !== 'Not asked') throw new Error('Feedback was already requested or received.');
    const patched = await notion(env, `pages/${page}`, 'PATCH', { properties: { 'Feedback status': { select: { name: feedback } } } });
    if (!patched.ok) throw new Error(`Notion feedback not saved: ${patched.status}`);
  }
  const created = await notion(env, 'pages', 'POST', {
    parent: { database_id: env.NOTION_EVENTS_DB },
    properties: {
      Event: { title: [{ text: { content: `${kind} · ${text(props.Company) || text(props.Job) || 'application'}`.slice(0, 200) } }] },
      Application: { relation: [{ id: page }] },
      Kind: { select: { name: kind } },
      ...(note ? { Note: { rich_text: [{ text: { content: note } }] } } : {}),
      At: { date: { start: new Date().toISOString() } },
      Source: { select: { name: env.PRESSED_IN || 'Telegram' } },
      ...(props['Job URL']?.url ? { 'Job URL': { url: props['Job URL'].url } } : {}),
    },
  });
  if (!created.ok) throw new Error(`Notion event not saved: ${created.status}`);
  return text(props.Job) || botText(env, 'applicationFallback');
}

/** A feedback press (focus-buttons.js FEEDBACK): its status on the row and its event; the stage stays. */
export const recordFeedback = (env, page, { kind, status, note }) => recordEvent(env, page, kind, { feedback: status, note });
