// What the one daily message says (owner, 13 Dec 2026: "One a day, joined"; one line an item and one button a part: owner, 16 Dec 2026, "too crowded"): everything that waits for the person, as the parts the site's e-mail and the app's Telegram form both draw
// (contract: jobadabra-web docs/superpowers/plans/2026-12-14-daily-message.md). Pure: no window, no store, no clock. The forms and jobs come from the Ready to send tab's own groups, counted when the list is made, never added up from runs.
// Invariants: the order is what needs the person first; a thing is in one part only (a job its questions hold back is not also "needs you"); a key is a hash, so no address or name leaves as one.
// Guard: test/unit/main/daily-parts.test.js.
import {createHash} from 'node:crypto';
import {dailyText} from '../i18n/daily-message.js';
import {sameQuestion} from '../renderer/labels.js';

const NAMES = 2, LINES = 3, ITEMS = 4, BEST = 5, KEYS = 60;   // the site keeps at most 5 lines a part and shows 3 (jobadabra-web shared/daily-mail.js)
const WAITING = new Set(['offer', 'book', 'reply']);   // src/focus_waiting.py KINDS; an offer's Dismiss asks first (src/focus_cards.py PRESSES)
const open = view => `https://www.jobadabra.top/open?view=${view}`;
/** The opaque id of a job in a link: its address never leaves as one. lib/focus-handlers.js itemJob finds the job again. */
export const jobId = url => createHash('sha1').update(String(url)).digest('hex').slice(0, 16);
// "See it" and a match's name open one item (lib/app-links.js); an id that is not one gives no link.
const openItem = id => `${open('jobs')}&item=${id}`;
const bare = id => { const found = String(id || '').replace(/-/g, '').toLowerCase(); return /^[0-9a-f]{32}$/.test(found) ? found : ''; };
const clip = (text, max) => { const line = String(text || '').replace(/\s+/g, ' ').trim(); return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line; };
const KIND = {'Confirmation received': 'kindConfirmation', 'Reply received': 'kindReply', 'Recruiter lead': 'kindLead', 'Interview scheduled': 'kindInterview', Interviewing: 'kindInterview', Rejected: 'kindRejected', Offer: 'kindOffer', 'Feedback received': 'kindFeedback'};
const NEWS = new Set(['Confirmation received', 'Interview scheduled', 'Rejected', 'Offer', 'Feedback received']);   // a reply or a pitch waits for an answer, or had one
const keyOf = (group, value) => `${group}:${createHash('sha1').update(String(value)).digest('hex').slice(0, 10)}`;
const keysOf = (group, values) => values.slice(0, KEYS).map(value => keyOf(group, value));
const nameOf = item => [item.title, item.company].filter(Boolean).join(' · ');

/** The questions that hold jobs back: [{label, urls}], the one that holds most first. Two wordings of one question are one (renderer/labels.js sameQuestion). `needs`: readyGroups().needs. Pure. */
export function questionsOf(needs) {
  const found = [];
  for (const {job, read} of needs) {
    for (const {label, formOnly} of (job && read?.match?.missing) || []) {
      if (formOnly) continue;   // only its form takes it: the job then counts among those with one step left, as on its row (A61, 21 Dec 2026)
      const has = found.find(each => sameQuestion(each.label, label));
      if (!has) found.push({label, urls: new Set([job.url])}); else has.urls.add(job.url);
    }
  }
  return found.sort((a, b) => b.urls.size - a.urls.size);
}

/**
 * The parts, in the order shown. `groups`: renderer/ready-groups.js readyGroups(); `focus`: Focus's items; `mail`: what the mail check recorded since the last message (src/focus_mail.py updates); `tailored`, `matches`: [{url, title, company, fit}]; `few`: {run, count} of a check that found few new jobs, or null;
 * `sent`: ids of the applications the app sent since the last message; `unread`: [{url, title, company}] whose form the schedule gave up reading since then. Pure.
 */
export function dailyParts({locale = 'en', groups, focus = [], mail = [], tailored = [], matches = [], few = null, sent = [], unread = []}) {
  const say = (key, count, more = {}) => dailyText(locale, key, {...(count === undefined ? {} : {count}), ...more});
  const names = items => {
    const shown = items.map(nameOf).filter(Boolean).slice(0, NAMES), left = items.length - shown.length;
    return shown.length ? [left ? say('more', undefined, {names: shown.join(', '), left}) : shown.join(', ')] : [];
  };
  // One thing has its own words without a number ("Review the form"); a plural's "one" form cannot: in Russian it is also 21.
  const press = (id, n) => say(n === 1 && !['unsure', 'reply', 'needs'].includes(id) ? `${id}ButtonOne` : `${id}Button`, n);
  const part = (id, n, row, view, rest) => ({id, row, n, short: say(`${id}Short`, n), title: say(id, n), lines: [], button: {text: press(id, n), url: open(view)}, ...rest});
  const parts = [];
  const day = (at, time) => (at ? new Intl.DateTimeFormat(locale, time ? {weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'} : {weekday: 'long', day: 'numeric', month: 'long'}).format(new Date(at)) : '');
  const chip = (kind, at) => [KIND[kind] && say(KIND[kind]), day(at, true)].filter(Boolean).join(' · ');
  // One item: who and the role, its status, why it is here, and the link that opens it. Its presses stay in the data, but neither the mail nor Telegram draws an item's button any more (owner, 16 Dec 2026).
  const item = ({who, role, status, why, when, id, button, kinds}) => {
    const name = who || say('someone'), page = bare(id);
    const named = role && String(role).includes(name) ? role : [name, role].filter(Boolean).join(' · ');   // "Reply from Harbour" already says who
    return {text: clip(named, 120), ...(status && {chip: clip(status, 60)}), ...(why && {sub: clip(why, 160)}), ...(when && {when}),   // when: the one short line Telegram shows
      ...(page && {see: {text: say(button), url: openItem(page)}, ...(kinds && {press: {page, who: clip(name, 60), kinds}})})};
  };
  const rest = (n, shown, url = open('jobs')) => (n > shown ? {more: {text: say('seeAll', n), url}} : {});

  const unsure = groups.unsure.map(({session}) => session);   // Submit was pressed, the employer's site did not confirm: said at once too (lib/scheduled-report.js), and here until the person has looked
  if (unsure.length) parts.push(part('unsure', unsure.length, 'app-needs-you', 'sessions', {lines: names(unsure), keys: keysOf('u', unsure.map(session => session.id))}));

  // The mail check could not tell which job an e-mail is about, or knows the interview and not the job: only the person can say.
  const asked = focus.filter(each => ['which_job', 'details'].includes(each.kind));
  if (asked.length) {
    const lines = asked.slice(0, ITEMS).map(each => (each.kind === 'details'
      ? item({who: each.company || each.via, role: each.job, status: chip('Interview scheduled', each.interview_at), why: each.said, id: each.page_id, button: 'answer', kinds: each.from_mail && ['not', 'hide']})
      : item({who: each.who || each.subject, status: chip(each.event_kind, each.interview_at), why: [each.said || each.subject, each.none_at && say('noneThere', undefined, {company: each.none_at})].filter(Boolean).join(' · '), id: each.event_id, button: 'answer', kinds: ['not', 'hide']})));
    parts.push({...part('questions', asked.length, '', 'jobs', {lines, keys: keysOf('w', asked.map(each => each.event_id || each.page_id)), ...rest(asked.length, lines.length, lines[0].see?.url)}), id: 'which', title: say('which')});
    if (lines[0].see) parts.at(-1).button.url = lines[0].see.url;
  }

  const forms = groups.submit.map(({session}) => session);
  if (forms.length) parts.push(part('forms', forms.length, 'app-ready', 'sessions', {lines: names(forms), keys: keysOf('s', forms.map(session => session.id))}));

  const questions = questionsOf(groups.needs), held = new Set(questions.flatMap(each => [...each.urls]));
  if (questions.length) {
    parts.push(part('questions', questions.length, 'app-needs-you', 'sessions', {title: say('questions', questions.length, {jobs: say('jobs', held.size)}), ...(asked.length && {short: say('questionsFormShort', questions.length)}),
      lines: questions.slice(0, LINES).map(each => each.label), keys: keysOf('q', questions.map(each => each.label))}));
  }

  const unknown = new Set(asked.filter(each => each.kind === 'details').map(each => bare(each.page_id)).filter(Boolean));   // its question above is the answer it waits for
  const people = focus.filter(each => WAITING.has(each.kind) && !unknown.has(bare(each.page_id)));
  if (people.length) {
    const lines = people.slice(0, LINES).map(each => item({who: each.company || each.via, role: each.job, id: each.page_id, button: 'seeIt',
      status: each.kind === 'book' ? say('kindBook') : chip(each.kind === 'offer' ? 'Offer' : each.lead ? 'Recruiter lead' : 'Reply received'),
      why: [each.waited?.at && say('waitingSince', undefined, {day: day(each.waited.at)}), each.waited?.note].filter(Boolean).join(' · '), when: each.waited?.at && say('waitingSince', undefined, {day: day(each.waited.at)}),
      // "Not a job" only where an e-mail made or moved it: a chat the person logged is their own word.
      kinds: ['done', ...(each.from_mail ? ['not'] : []), each.kind === 'offer' ? 'ask' : 'drop']}));
    parts.push(part('reply', people.length, '', 'jobs', {lines, keys: keysOf('r', people.map(each => `${each.page_id || each.headline}:${each.waited?.at || ''}`)), ...rest(people.length, lines.length)}));
  }

  const others = groups.needs.map(({session, job}) => session || job).filter(item => !held.has(item.url));
  if (others.length) parts.push(part('needs', others.length, 'app-needs-you', 'sessions', {lines: names(others), keys: keysOf('n', others.map(item => item.url))}));

  // Why (bug D12; owner, 21 Dec 2026: "Yes, as shown (Recommended)", also when it is the only news): the run's own report names these jobs, and a channel with the daily message no longer gets that report.
  const waits = new Set([...held, ...others.map(each => each.url)]), given = unread.filter(each => !waits.has(each.url));
  if (given.length) {
    parts.push(part('unread', given.length, 'app-needs-you', 'jobs', {lines: given.slice(0, LINES).map(nameOf).filter(Boolean), keys: keysOf('x', given.map(each => each.url)), once: true,
      ...(given.length === 1 && {button: {text: press('unread', 1), url: openItem(jobId(given[0].url))}})}));
  }

  if (tailored.length) parts.push(part('tailored', tailored.length, 'app-ready', 'jobs', {lines: names(tailored), keys: keysOf('c', tailored.map(job => job.url)), once: true}));

  if (matches.length) {
    const best = [...matches].sort((a, b) => (b.fit ?? -1) - (a.fit ?? -1)).slice(0, BEST);
    parts.push(part('matches', matches.length, 'app-matches', 'jobs', {keys: keysOf('m', matches.map(job => job.url)), once: true, ...rest(matches.length, best.length),
      lines: best.map(job => ({text: clip(job.title || job.company || say('someone'), 120), ...(job.title && job.company && {sub: clip(job.company, 160)}), ...(Number.isInteger(job.fit) && {fit: job.fit}), url: openItem(jobId(job.url))}))}));
  } else if (few) {
    parts.push({id: 'few', row: 'app-matches', n: 0, short: '', title: say('few'), lines: [say('fewLine', few.count)], button: {text: say('fewButton'), url: open('jobs')}, keys: [keyOf('f', few.run)], once: true});
  }

  // What the mail check recorded on jobs that ask nothing: one line a job, not said again when the job is already above.
  const above = new Set(focus.filter(each => WAITING.has(each.kind) || each.kind === 'details').map(each => bare(each.page_id)).filter(Boolean));
  const news = mail.filter(each => NEWS.has(each.kind) && !above.has(bare(each.page_id)));
  if (news.length) {
    const lines = news.slice(0, ITEMS).map(each => item({who: each.company, role: each.job, status: chip(each.kind, each.interview_at), why: each.note, id: each.event_id, button: 'seeIt', kinds: ['not', 'hide']}));
    parts.push({id: 'updates', row: '', n: news.length, short: say('updatesShort', news.length), title: say('updates'), lines, button: {text: say('replyButton'), url: open('jobs')}, keys: keysOf('e', news.map(each => each.event_id)), once: true, ...rest(news.length, lines.length)});
  }

  if (sent.length) parts.push({id: 'sent', row: 'app-applied', n: 0, short: '', title: say('sent', sent.length), lines: [], button: null, keys: keysOf('a', sent), quiet: true, once: true});
  return parts;
}
