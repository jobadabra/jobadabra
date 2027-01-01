// The Telegram bot's lists and buttons with the data on this Mac (app-core/src/index.js env.store): /saved, /applied, /status and an
// outcome tap, from the engine's store (lib/store/engine.js) as the plain items the bot's formatters read (app-core/src/format.js appItem,
// runItem), so a message reads the same as with Notion. Guarded by test/unit/main/telegram-store.test.js.
import * as engine from './engine.js';
import {theirs} from '../person-changes.js';
import {feedbackAction} from '../pipeline-commands.js';

const NOT_APPLIED = ['Saved', 'Kit ready', 'Dismissed', 'Closed'];   // /applied: real applications only (as the Notion query)
const LIMIT = 30;
const RUN_DAYS = 14;
const item = app => ({id: app.id, title: app.title || '', company: app.company || '', stage: app.stage || '', applied_on: app.applied_on || '',
  next_interview: app.next_interview || '', url: app.url || ''});
// Newest first by a date field; empty last (as Notion sorts).
const newest = key => (a, b) => String(b[key] || '').localeCompare(String(a[key] || ''));

/**
 * The bot's env.store over this Mac's data. storage: the app's folders and settings; call: one engine store call; act: the engine's feedback action; now: the clock (the last three are stubbed in tests).
 * Returns the reads and writes the bot asks for; a failed one throws, and the bot shows its message (app-core/src/index.js handleButton).
 */
export function telegramStore(storage, {call = engine.call, act = feedbackAction, now = () => new Date()} = {}) {
  const store = (entity, method, kwargs, options) => call(storage, entity, method, kwargs, options);
  // A button carries the id without dashes (callback data is short): back to the store's own id.
  const ownId = async id => {
    const bare = String(id).replace(/-/g, '');
    return (await store('applications', 'list', {})).find(each => String(each.id).replace(/-/g, '') === bare)?.id || id;
  };
  return {
    saved: async () => (await store('applications', 'list', {stages: ['Saved']})).sort(newest('created_at')).slice(0, LIMIT).map(item),
    applied: async () => (await store('applications', 'list', {})).filter(app => !NOT_APPLIED.includes(app.stage))
      .sort(newest('applied_on')).slice(0, LIMIT).map(item),
    async runs(n) {
      const since = new Date(now().getTime() - RUN_DAYS * 86400000).toISOString();
      return (await store('cron_runs', 'list', {since})).slice(0, n).map(run => ({link: '', mode: run.mode || run.kind || '', status: run.status || '',
        started: run.started_at || '', summary: run.summary || '',
        where: run.run_url ? 'github' : /^Mac/.test(run.trigger || '') || (!run.trigger && run.where === 'mac') ? 'mac' : ''}));
    },
    // Stage on the application plus one event: the history the learning reports read (as the bot's Notion recordOutcome).
    async recordOutcome(id, stage, source = 'Telegram') {
      const appId = await ownId(id);
      const app = await store('applications', 'update', {app_id: appId, fields: {stage}}, {person: true});
      await store('events', 'add', {app_id: appId, kind: stage, at: now().toISOString(), source});
      theirs(storage, app?.url, 'you', {ok: true}, {stage});   // a button is their own press; Telegram names no press time, so it is when it is carried out here
      return app?.title || 'Application';
    },
    // Done under the "Your focus" message: one "Replied" event, as Done in the app (src/focus.py done); the stage stays.
    async replied(id, note, source = 'Telegram') {
      await store('events', 'add', {app_id: await ownId(id), kind: 'Replied', at: now().toISOString(), source, note});
    },
    // Feedback asked for, skipped or read, under the same message: the engine's own action (src/feedback.py act), as the app's buttons; it refuses what no longer fits.
    async feedback(id, action) {
      const saved = await act(storage, await ownId(id), action);
      if (!saved.ok) throw new Error(saved.error);
    },
    // 👍/👎 under an insight: its `feedback` (src/stores INSIGHT_EXTRAS), read by the next insights. The button carries the id without dashes.
    async insightFeedback(id, feedback) {
      const bare = String(id).replace(/-/g, '');
      const insight = (await store('insights', 'list', {})).find(each => String(each.id).replace(/-/g, '') === bare);
      if (!insight) throw new Error('That insight is no longer kept.');
      await store('insights', 'update', {insight_id: insight.id, fields: {fields: {...(insight.fields || {}), feedback}}});
    },
  };
}
