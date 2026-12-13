// What the one daily message says (owner, 13 Dec 2026: "One a day, joined"; picture approved 14 Dec 2026): everything that waits for the person, as the parts the site's e-mail and the app's Telegram form both draw
// (contract: jobadabra-web docs/superpowers/plans/2026-12-14-daily-message.md). Pure: no window, no store, no clock. The forms and jobs come from the Ready to send tab's own groups, counted when the list is made, never added up from runs.
// Invariants: the order is what needs the person first; a thing is in one part only (a job its questions hold back is not also "needs you"); a key is a hash, so no address or name leaves as one.
// Guard: test/unit/main/daily-parts.test.js.
import {createHash} from 'node:crypto';
import {dailyText} from '../i18n/daily-message.js';
import {sameQuestion} from '../renderer/labels.js';

const NAMES = 2, LINES = 3, KEYS = 60;
const WAITING = new Set(['offer', 'book', 'reply']);   // src/focus_waiting.py KINDS; an offer's Dismiss asks first (src/focus_cards.py PRESSES)
const open = view => `https://www.jobadabra.top/open?view=${view}`;
const keyOf = (group, value) => `${group}:${createHash('sha1').update(String(value)).digest('hex').slice(0, 10)}`;
const keysOf = (group, values) => values.slice(0, KEYS).map(value => keyOf(group, value));
const nameOf = item => [item.title, item.company].filter(Boolean).join(' · ');

/** The questions that hold jobs back: [{label, urls}], the one that holds most first. Two wordings of one question are one (renderer/labels.js sameQuestion). `needs`: readyGroups().needs. Pure. */
export function questionsOf(needs) {
  const found = [];
  for (const {job, read} of needs) {
    for (const {label} of (job && read?.match?.missing) || []) {
      const has = found.find(each => sameQuestion(each.label, label));
      if (!has) found.push({label, urls: new Set([job.url])}); else has.urls.add(job.url);
    }
  }
  return found.sort((a, b) => b.urls.size - a.urls.size);
}

/**
 * The parts, in the order shown. `groups`: renderer/ready-groups.js readyGroups(); `focus`: Focus's items; `tailored`, `matches`: [{url, title, company, fit}]; `few`: {run, count} of a check that found few new jobs, or null;
 * `sent`: ids of the applications the app sent since the last message. Pure.
 */
export function dailyParts({locale = 'en', groups, focus = [], tailored = [], matches = [], few = null, sent = []}) {
  const say = (key, count, more = {}) => dailyText(locale, key, {...(count === undefined ? {} : {count}), ...more});
  const names = items => {
    const shown = items.map(nameOf).filter(Boolean).slice(0, NAMES), left = items.length - shown.length;
    return shown.length ? [left ? say('more', undefined, {names: shown.join(', '), left}) : shown.join(', ')] : [];
  };
  // One thing has its own words without a number ("Review the form"); a plural's "one" form cannot: in Russian it is also 21.
  const press = (id, n) => say(n === 1 && !['unsure', 'reply', 'needs'].includes(id) ? `${id}ButtonOne` : `${id}Button`, n);
  const part = (id, n, row, view, rest) => ({id, row, n, short: say(`${id}Short`, n), title: say(id, n), lines: [], button: {text: press(id, n), url: open(view)}, ...rest});
  const parts = [];

  const unsure = groups.unsure.map(({session}) => session);   // Submit was pressed, the employer's site did not confirm: said at once too (lib/scheduled-report.js), and here until the person has looked
  if (unsure.length) parts.push(part('unsure', unsure.length, 'app-needs-you', 'sessions', {lines: names(unsure), keys: keysOf('u', unsure.map(session => session.id))}));

  const forms = groups.submit.map(({session}) => session);
  if (forms.length) parts.push(part('forms', forms.length, 'app-ready', 'sessions', {lines: names(forms), keys: keysOf('s', forms.map(session => session.id))}));

  const questions = questionsOf(groups.needs), held = new Set(questions.flatMap(each => [...each.urls]));
  if (questions.length) {
    parts.push(part('questions', questions.length, 'app-needs-you', 'sessions', {title: say('questions', questions.length, {jobs: say('jobs', held.size)}),
      lines: questions.slice(0, LINES).map(each => each.label), keys: keysOf('q', questions.map(each => each.label))}));
  }

  const people = focus.filter(item => WAITING.has(item.kind));
  if (people.length) {
    parts.push(part('reply', people.length, '', 'jobs', {keys: keysOf('r', people.map(item => `${item.page_id || item.headline}:${item.waited?.at || ''}`)),
      lines: people.slice(0, LINES).map(item => {
        const who = item.company || item.via || item.job || say('someone'), page = String(item.page_id || '').replace(/-/g, '');
        const day = item.waited?.at ? new Intl.DateTimeFormat(locale, {weekday: 'long', day: 'numeric', month: 'long'}).format(new Date(item.waited.at)) : '';   // since when they wait, as Focus says it
        return {text: [who, day].filter(Boolean).join(' · '), ...(/^[0-9a-f]{32}$/.test(page) ? {press: {page, who, kinds: item.kind === 'offer' ? ['done', 'ask'] : ['done', 'drop']}} : {})};
      })}));
  }

  const others = groups.needs.map(({session, job}) => session || job).filter(item => !held.has(item.url));
  if (others.length) parts.push(part('needs', others.length, 'app-needs-you', 'sessions', {lines: names(others), keys: keysOf('n', others.map(item => item.url))}));

  if (tailored.length) parts.push(part('tailored', tailored.length, 'app-ready', 'jobs', {lines: names(tailored), keys: keysOf('c', tailored.map(job => job.url)), once: true}));

  if (matches.length) {
    const best = [...matches].sort((a, b) => (b.fit ?? -1) - (a.fit ?? -1))[0];
    parts.push(part('matches', matches.length, 'app-matches', 'jobs', {lines: Number.isFinite(best.fit) && nameOf(best) ? [say('matchesBest', undefined, {name: nameOf(best), fit: best.fit})] : names(matches), keys: keysOf('m', matches.map(job => job.url)), once: true}));
  } else if (few) {
    parts.push({id: 'few', row: 'app-matches', n: 0, short: '', title: say('few'), lines: [say('fewLine', few.count)], button: {text: say('fewButton'), url: open('jobs')}, keys: [keyOf('f', few.run)], once: true});
  }

  if (sent.length) parts.push({id: 'sent', row: 'app-applied', n: 0, short: '', title: say('sent', sent.length), lines: [], button: null, keys: keysOf('a', sent), quiet: true, once: true});
  return parts;
}
