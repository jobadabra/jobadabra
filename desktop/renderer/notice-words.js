// What the notifications history keeps and how a line of it reads, without a page (owner, 14 Dec 2026: only "what the app said by itself", and every failure; not "Saved" or "Copied").
// Guards: test/unit/main/notice-history.test.js, test/unit/renderer/notices.test.js.
import {clean} from './targets.js';

/** Whether the window's own toast goes into the history. `kept`: lib/app-notify.js kept it already. */
export const worthKeeping = ({notice = false, tone = 'info', kept = false}) => !kept && (notice || tone === 'bad');

/** The window's one feed of the history (pages/startup.js toastMessage): hands a toast worth keeping to lib/notice-history.js. */
export function keepNotice({title, body, target, tone, notice, kept, kind}) {
  if (worthKeeping({notice, tone, kept})) window.pilot.noticeKeep?.({title, body, target: clean(target), tone, kind});
}

/** A line's icon (renderer/icons.js): a problem first, then what it is about. lineOf: a run's kind -> its icon. */
export function iconOf({tone, kind, target}, lineOf = () => '') {
  if (tone === 'bad' || tone === 'warn') return 'alert';
  if (kind && lineOf(kind)) return lineOf(kind);
  if (target?.run !== undefined) return 'pulse';
  if (target?.job) return 'briefcase';
  if (target?.view === 'sessions') return 'send';
  return target?.view === 'interviews' ? 'mic' : 'bell';
}

/** A line's short button: the words key for where it leads. */
export const buttonOf = target => (target.run !== undefined ? 'seeResult' : target.job ? 'openJob' : 'open');

/** Newest first -> [{day, items}], one group a calendar day of this computer. */
export function byDay(items) {
  const groups = [];
  for (const item of items) {
    const day = new Date(item.at).toDateString();
    if (groups.at(-1)?.day !== day) groups.push({day, items: []});
    groups.at(-1).items.push(item);
  }
  return groups;
}
