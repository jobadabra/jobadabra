// Every message the app and its engine send to the person's Telegram, one line each: <data folder>/logs/telegram-sent.log for today,
// telegram-sent-YYYY-MM-DD.log for the last 30 days (lib/log-days.js; only the app rolls and caps it). Written by the app (lib/telegram.js api)
// and the engine (src/telegram.py send, told the path through JOBADABRA_SENT_LOG), shown in Settings → Logs → Telegram sent.
//   2026-12-02T08:01:12.345Z  engine  sendMessage  ok  🎯 3 new matches ⏎ Senior SRE · Acme · 82 …
// Why (owner, 2 Dec 2026, after two weeks away: "do we have a way to see all the notifications sent? Do we keep that in the logs?"):
// the only full record was the Telegram chat itself. Stays on this Mac: the feedback bundle reads app.log and engine.log only.
import fs from 'node:fs';
import {rollDay, capDay} from './log-days.js';

const DAY_MAX = 5_000_000, TOTAL_MAX = 50_000_000, TEXT_CHARS = 2000;
let file = null;
/** Where lines go: the app's logs/telegram-sent.log, set once by main.js; null (tests, a run without the app) writes nothing. */
export const setFile = path => { file = path; };
/** The file set by setFile, or null; pipeline-env.js hands it to the engine as JOBADABRA_SENT_LOG. */
export const logPath = () => file;
// The Bot API methods that put something in the chat: send*, edit* (a reply to a tap is an answerCallbackQuery toast, not a message).
export const sends = method => /^(send|edit)/.test(String(method));
// One line of text: HTML tags off, newlines shown as ⏎, cut to TEXT_CHARS.
export const oneLine = text => {
  const flat = String(text ?? '').replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '').replace(/\s*\n\s*/g, ' ⏎ ').replace(/[\t\r]/g, ' ').trim();
  return flat.length > TEXT_CHARS ? `${flat.slice(0, TEXT_CHARS)}…` : flat;
};

/**
 * Appends one line for a message sent to Telegram: {who: 'app'|'engine', method: the Bot API method, text: the message, outcome: 'ok' or
 * 'failed: <reason>'}. Nothing when no file is set; a write that fails (full disk, removed folder) is ignored so a message never stops on it.
 */
export function write({who = 'app', method, text, outcome = 'ok', now = new Date()}) {
  if (!file) return;
  const line = [now.toISOString(), who, method, oneLine(outcome), oneLine(text)].join('\t');
  rollDay(file, {now, maxTotal: TOTAL_MAX});
  capDay(file, DAY_MAX);
  try { fs.appendFileSync(file, `${line}\n`); } catch { /* a full disk or a removed folder never stops a message */ }
}
