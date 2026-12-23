// The "applications are waiting for you" message's body, grouped by what the person has to do: one bold heading with its count per group, then one line per job (company in
// bold, then its title shortened), a blank line between groups. Built once for Telegram (HTML parse mode) and the e-mail (the site turns the same HTML into the e-mail's HTML and
// plain-text parts: jobadabra-web api/mail-html.js fromTelegram), with a plain-text form for a Telegram send that refuses the HTML. Pure: no I/O.
// Why (owner, 18 Dec 2026, via coordinator 27, asked via AskUserQuestion: "Grouped by what to do (Recommended)"; "too hard to read this message. Make it more readable … but also
// improve formatting, text style"; of the e-mail: "this email the same"). Guard: test/unit/main/waiting-groups.test.js.
import {codeWaits} from '../renderer/code-asked.js';
import {companyName, shortTitle as cutTitle, TITLE_MAX} from './tg-text.js';

// What the person does, by the reason the run was handed over (lib/background-apply-words.js NOTICES), most pressing first. Any other reason is placed as the Applying screen places its row (lib/waiting-place.js placeOf).
const GROUP_OF = {
  submission_outcome_unknown: 'unsure',
  captcha_preflight: 'captcha', captcha_runtime: 'captcha',   // words-ok: our own hand-off reason ids
  app_closed: 'restarted', app_updated: 'restarted',
  linkedin_paused: 'linkedin', linkedin_off: 'linkedin', linkedin_signin: 'linkedin', linkedin_signed_out: 'linkedin',   // words-ok: our own hand-off reason ids
  no_form: 'onSite',
  posting_gone: 'gone',
};   // words-ok: our own hand-off reason ids
const ORDER = ['unsure', 'captcha', 'review', 'one', 'answer', 'restart', 'restarted', 'linkedin', 'onSite', 'gone'];   // words-ok: our own group keys
/** The catalog key of a group's heading (desktop/i18n/catalogs/user-notifications: "{shown}" is its count; one, answer and restart are the screen's own section titles, i18n/user-notifications.js waitingWords). */
export const headingKey = group => `wait${group[0].toUpperCase()}${group.slice(1)}`;

/**
 * items: [{company, title, reason, background?}] -> [{key, items}] in ORDER, each group's jobs in the order they came. A listed reason gives its group; any other, `placeOf(item)`: where the Applying screen
 * puts its row (lib/waiting-place.js). Without it, "answer": never told as ready on a guess.
 * Why (owner's Telegram, 21 Dec 2026, via coordinator 27): every unlisted reason was "check the form, then Submit", so a form handed back for no_progress with a required question left was told as ready while it stood in Needs you.
 */
export function groupWaiting(items = [], placeOf = () => 'answer') {
  const groups = new Map(ORDER.map(key => [key, []]));
  for (const item of items) groups.get((!codeWaits(item?.background) && GROUP_OF[item?.reason]) || placeOf(item)).push(item);
  return ORDER.filter(key => groups.get(key).length).map(key => ({key, items: groups.get(key)}));
}

/** A title for one line: the shared rule of every Telegram message (lib/tg-text.js): cut at a separator, never mid-thought ("Member of Technical Staff, GPU…"). */
export const shortTitle = title => cutTitle(title, TITLE_MAX);

const escapeHtml = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// One message from its parts: bold(text) marks the title, each heading and each company; plain text leaves them as they are.
// `title`: the first line says how many wait (Telegram); the e-mail's card shows that already as its title (jobadabra-web shared/mail.js), so its body starts at the groups.
function render(groups, textOf, count, bold, escape, title) {
  const lines = title ? [`⏸ ${bold(escape(textOf('waiting', {count})))}`, ''] : [];   // the one look of every Telegram message: one emoji, a bold title (src/tgcard.py)
  groups.forEach((group, at) => {
    if (at) lines.push('');
    lines.push(bold(escape(textOf(headingKey(group.key), {count: group.items.length}))));
    if (group.key === 'onSite') lines.push(escape(textOf('waitNoForm')));
    for (const item of group.items) {
      const company = companyName(item.company) ? bold(escape(companyName(item.company))) : '', role = escape(shortTitle(item.title));
      lines.push(`• ${[company, role].filter(Boolean).join(' · ') || escape(textOf('application'))}`);
    }
  });
  return lines.join('\n');
}
/** groups (groupWaiting), textOf(key, values) (the person's language), count (all jobs) -> Telegram HTML: bold title, headings and companies; everything the sites wrote escaped. */
export const waitingHtml = (groups, textOf, count, {title = true} = {}) => render(groups, textOf, count, text => `<b>${text}</b>`, escapeHtml, title);
/** The same message as plain text: for a Telegram send that refuses the HTML. */
export const waitingPlain = (groups, textOf, count, {title = true} = {}) => render(groups, textOf, count, text => text, text => String(text), title);
