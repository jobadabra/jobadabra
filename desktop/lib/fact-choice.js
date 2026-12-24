// "You saved two answers. Which is right?" for one fact of Availability & compensation (A307, owner, 24 Dec 2026): the person's pick becomes the fact's one line, the other lines of that fact go,
// and what was not picked is set aside with Undo (lib/set-aside.js), every line word for word. Nothing is picked by the app. Guard: test/unit/main/fact-choice.test.js.
import {t} from '../i18n/detail-notices.js';
import {groupFacts, same} from '../renderer/fact-group.js';
import {canonical} from '../renderer/question-values.js';
import {JOINS} from './fact-join.js';
import {withWays} from './fact-ways.js';
import * as sections from './profile-sections.js';
import {cached} from './question-verdicts.js';
import {withAskedUnits} from './same-answer.js';
import {drop, keep} from './set-aside.js';

const read = async (storage, fetcher) => (await sections.read(storage, fetcher))[JOINS] || [];
const words = ({label, value, kind, note}) => ({label, value, ...(kind ? {kind} : {}), ...(note ? {note} : {})});
const holds = (lines, line) => lines.some(each => same(each.label) === same(line.label) && same(each.value) === same(line.value));

/** The facts with more than one saved answer: [{fact, answers: [{value, labels}]}]. lines: the section as read. */
export const openChoices = (storage, lines) => groupFacts(withWays(lines, cached(storage))).filter(group => group.answers.length > 1).map(group => ({fact: group.line.label, answers: group.answers}));

/** The person picked `value` for `fact`. -> {ok, error}. The originals are kept for Undo before anything is written. */
export async function choose(storage, fact, value, {fetcher, save = sections.save} = {}) {
  const current = await read(storage, fetcher), known = withWays(current, cached(storage)), group = groupFacts(known).find(each => same(each.line.label) === same(fact));
  const answer = group?.answers.length > 1 ? group.answers.find(each => same(each.value) === same(value)) : null;
  if (!answer) return {ok: false, error: t('detailNotice.choiceClosed')};
  const was = [group.line, ...group.others].map(words), from = was.find(line => same(line.value) === same(answer.value));
  const written = withAskedUnits(from), kind = from.kind || (canonical(group.line.kind, written) ? group.line.kind : '');
  const chosen = words({...from, label: group.line.label, value: written, kind});
  const [entry] = keep(storage, [{source: 'profile', title: group.line.label, label: group.line.label, value: group.answers.filter(each => each !== answer).map(each => each.value).join(' · '), restore: {home: JOINS, label: group.line.label, value: group.line.value, lines: was, chosen: chosen.value}}]);
  await save(storage, JOINS, current.flatMap((line, at) => (known[at] === group.line ? [chosen] : group.others.includes(known[at]) ? [] : [line])), fetcher);
  // Invariant: `known` is `current` line by line, so the very lines of this fact go; another line that happens to have the same label stays.
  const now = await read(storage, fetcher);
  if (holds(now, chosen)) return {ok: true};
  if (was.every(line => holds(now, line))) drop(storage, entry.id);   // nothing was written: nothing to undo
  return {ok: false, error: t('detailNotice.saveFailed')};
}

/** Undo of a pick: every line it replaced is back as it was. A fact the person changed since keeps their newer value, and only the other lines return. -> {ok, error}. */
export async function undoChoice(storage, {restore}, {fetcher, save = sections.save} = {}) {
  const current = await read(storage, fetcher), own = current.find(line => same(line.label) === same(restore.label)), changed = own && same(own.value) !== same(restore.chosen);
  const back = restore.lines.filter(line => !(changed && same(line.label) === same(restore.label))), labels = new Set(back.map(line => same(line.label)));
  // A wording saved again meanwhile holds a newer answer: it stays, and the old one does not return over it.
  const newer = current.filter(line => line !== own && labels.has(same(line.label))).map(line => same(line.label)), returning = back.filter(line => !newer.includes(same(line.label)));
  const next = current.flatMap(line => (line === own && !changed ? returning : [line]));
  await save(storage, JOINS, own && !changed ? next : [...next, ...returning], fetcher);
  const now = await read(storage, fetcher);
  return returning.every(line => holds(now, line)) ? {ok: true} : {ok: false, error: t('detailNotice.restoreFailed')};
}
