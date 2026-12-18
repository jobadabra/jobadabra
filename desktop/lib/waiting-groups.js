// The "applications are waiting for you" message's body, grouped by what the person has to do: one bold heading with its count per group, then one line per job (company in
// bold, then its title shortened), a blank line between groups. Built once for Telegram (HTML parse mode) and the e-mail (the site turns the same HTML into the e-mail's HTML and
// plain-text parts: jobadabra-web api/mail-html.js fromTelegram), with a plain-text form for a Telegram send that refuses the HTML. Pure: no I/O.
// Why (owner, 18 Dec 2026, via coordinator 27, asked via AskUserQuestion: "Grouped by what to do (Recommended)"; "too hard to read this message. Make it more readable … but also
// improve formatting, text style"; of the e-mail: "this email the same"). Guard: test/unit/main/waiting-groups.test.js.

// What the person does, by the reason the run was handed over (lib/background-apply-words.js NOTICES), most pressing first. An unlisted reason is "check the form, then Submit".
const GROUP_OF = {
  submission_outcome_unknown: 'unsure',
  captcha_preflight: 'captcha', captcha_runtime: 'captcha',   // words-ok: our own hand-off reason ids
  app_closed: 'restarted', app_updated: 'restarted',
  linkedin_paused: 'linkedin', linkedin_off: 'linkedin', linkedin_signin: 'linkedin',   // words-ok: our own hand-off reason ids
  no_form: 'onSite',
  posting_gone: 'gone',
};   // words-ok: our own hand-off reason ids
const ORDER = ['unsure', 'captcha', 'review', 'restarted', 'linkedin', 'onSite', 'gone'];   // words-ok: our own group keys
/** The catalog key of a group's heading (desktop/i18n/catalogs/user-notifications: "{shown}" is its count). */
export const headingKey = group => `wait${group[0].toUpperCase()}${group.slice(1)}`;

/** items: [{company, title, reason}] -> [{key, items}] in ORDER, each group's jobs in the order they came. */
export function groupWaiting(items = []) {
  const groups = new Map(ORDER.map(key => [key, []]));
  for (const item of items) groups.get(GROUP_OF[item?.reason] || 'review').push(item);
  return ORDER.filter(key => groups.get(key).length).map(key => ({key, items: groups.get(key)}));
}

const MAX = 40;
/** A title for one line: its team or place tail (" - Databases SRE | Ireland") dropped when it is long, then cut at a word near MAX characters. */
export function shortTitle(title = '') {
  const text = String(title || '').trim();
  if (text.length <= MAX) return text;
  const head = text.split(/\s+[-–—|·]\s+/)[0];
  if (head.length <= MAX && head.length >= 8) return head;
  const cut = head.slice(0, MAX), space = cut.lastIndexOf(' ');
  return `${(space > 20 ? cut.slice(0, space) : cut).replace(/[\s,;:]+$/, '')}…`;
}

const escapeHtml = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// One message from its parts: bold(text) marks the title, each heading and each company; plain text leaves them as they are.
// `title`: the first line says how many wait (Telegram); the e-mail's card shows that already as its title (jobadabra-web shared/mail.js), so its body starts at the groups.
function render(groups, textOf, count, bold, escape, title) {
  const lines = title ? [bold(escape(textOf('waiting', {count}))), ''] : [];
  groups.forEach((group, at) => {
    if (at) lines.push('');
    lines.push(bold(escape(textOf(headingKey(group.key), {count: group.items.length}))));
    if (group.key === 'onSite') lines.push(escape(textOf('waitNoForm')));
    for (const item of group.items) {
      const company = item.company ? bold(escape(item.company)) : '', role = escape(shortTitle(item.title));
      lines.push(`• ${[company, role].filter(Boolean).join(' · ') || escape(textOf('application'))}`);
    }
  });
  return lines.join('\n');
}
/** groups (groupWaiting), textOf(key, values) (the person's language), count (all jobs) -> Telegram HTML: bold title, headings and companies; everything the sites wrote escaped. */
export const waitingHtml = (groups, textOf, count, {title = true} = {}) => render(groups, textOf, count, text => `<b>${text}</b>`, escapeHtml, title);
/** The same message as plain text: for a Telegram send that refuses the HTML. */
export const waitingPlain = (groups, textOf, count, {title = true} = {}) => render(groups, textOf, count, text => text, text => String(text), title);
