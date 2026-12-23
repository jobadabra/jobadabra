// The one notice area on Jobs (owner, 8 Dec 2026: "I want ONE notice area on Jobs, and it should be the existing attention bar"): its items, their urgency order, its two
// groups, the one "N search suggestions" item, the folded row's words and dots, and every button's handler. Plain functions plus the renderer's source; no DOM.
import {readScreenSource} from '../../static-screen-source.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {NOTICE_DOES, barEntries, byUrgency, counterParts, groupDots, groupOf, namedEntries, noticeEntries, summaryWords, toggleWords} from '../../../renderer/jobs-notices.js';
import {LOOK, jobsEntries} from '../../../renderer/suggestions.js';

const read = file => readScreenSource(new URL(`../../../${file}`, import.meta.url), 'utf8');
const row = (kind, short = kind) => ({kind, short, title: kind, actions: [{label: kind, do: 'x'}]});

test('the stuck and not-scored notices are items: their words, their one button, none at zero', () => {
  const [stuck, unscored, ...more] = noticeEntries({stuck: 8, unscored: 13});
  assert.equal(more.length, 0);
  assert.match(stuck.title, /^8 jobs are still marked Applying/);
  assert.equal(stuck.short, '8 jobs stuck in Applying');
  assert.deepEqual(stuck.actions.map(action => action.do), ['show_stuck']);
  assert.equal(stuck.blocking, true);
  assert.match(unscored.title, /^13 jobs are not scored yet/);
  assert.equal(unscored.short, '13 not scored');
  assert.deepEqual(unscored.actions.map(action => action.do), ['check_now']);
  assert.equal(noticeEntries({stuck: 1})[0].short, '1 job stuck in Applying', 'one job: singular (Gitar on #4523)');
  assert.deepEqual(noticeEntries({stuck: 0, unscored: 0}), []);
});

test('an extension that can be updated is one item, with its one button', () => {
  const [item] = noticeEntries({update: {title: 'behind', short: 'old', detail: 'press Update', button: 'Update it'}});
  assert.deepEqual([item.kind, item.short, item.actions], ['extension', 'old', [{label: 'Update it', do: 'update_extension'}]]);
  assert.deepEqual(barEntries([item]).map(entry => entry.kind), ['extension'], 'a problem, never counted as a search suggestion');
});

test('urgency: what blocks applying first (stuck, cover letter), then old scores, not scored, details; other kinds keep their order after', () => {
  const kinds = byUrgency(['details', 'tune', 'unscored', 'letter', 'rescore', 'stuck', 'week'].map(kind => row(kind))).map(entry => entry.kind);
  assert.deepEqual(kinds, ['stuck', 'letter', 'rescore', 'unscored', 'details', 'tune', 'week']);
  assert.deepEqual(['stuck', 'letter', 'rescore', 'details'].map(kind => groupOf({kind})), ['blocks', 'blocks', 'improves', 'improves']);
});

test('the bar is only for problems: every suggestion and insight is one "N search suggestions" item, last, whose Review opens Focus', () => {
  const entries = barEntries([row('insight'), row('details'), row('hosted'), row('letter'), row('analyze'), row('places')]);
  assert.deepEqual(entries.map(entry => entry.kind), ['letter', 'details', 'suggestions']);
  const [suggestions] = entries.slice(-1);
  assert.equal(suggestions.count, 4, 'Always on and Analyze are counted with the search ones');
  assert.equal(suggestions.title, '4 search suggestions');
  assert.deepEqual(suggestions.actions, [{label: 'Review', do: 'open_suggestions'}]);
  assert.deepEqual(barEntries([row('letter')]).map(entry => entry.kind), ['letter'], 'no suggestions: no item');
  assert.deepEqual(barEntries([]), [], 'nothing: the bar goes');
  for (const kind of ['stuck', 'unscored', 'suggestions']) assert.equal(LOOK[kind].badge, '', `${kind}: no tag on the bar`);
});

test('every suggestion the bar counts is in Focus → Suggestions, where Review lands, and Review opens it in full', () => {
  const page = read('renderer/pages/focus-suggestions.js');
  assert.match(page, /const found = \[\.\.\.pausedNow\(\), \.\.\.noticeEntries\(\), \.\.\.jobsEntries\(withRows\(\)\)\]/, 'the bar counts from withRows');
  assert.match(page, /const rows = focusRows\(\[\.\.\.pausedNow\(\), \.\.\.withRows\(\)\], items\)/, 'Focus lists all of withRows');
  const pool = [row('hosted'), {...row('analyze'), topic: 'search'}, {...row('skills'), topic: 'profile'}];
  for (const entry of jobsEntries(pool)) assert.ok(pool.includes(entry), `${entry.kind} is a Focus row`);
  assert.match(page, /open_suggestions: \(\) => \{ showAll = true; redraw\(\); openView\('focus'\)/, 'not hidden past the first 3');
});

test('the folded row: one line of short words, most urgent first, cut with "+N more"; a dot per group with its words as the tooltip', () => {
  const entries = barEntries([...noticeEntries({stuck: 8, unscored: 13}), row('letter', 'Cover letter missing'), row('rescore', '10 old scores'), row('details', '4 details missing'), row('tune'), row('week')]);
  assert.equal(summaryWords(entries), '8 jobs stuck in Applying · Cover letter missing · 10 old scores · 13 not scored · 4 details missing · 2 suggestions');
  assert.equal(summaryWords(entries, 2), '8 jobs stuck in Applying · Cover letter missing · +4 more');
  assert.equal(summaryWords(entries, 0), '8 jobs stuck in Applying · +5 more', 'the first item is always named');
  assert.deepEqual(groupDots(entries).map(dot => [dot.group, dot.tone, dot.count, dot.text]),
    [['blocks', 'bad', 2, '2 block applying'], ['improves', 'warn', 3, '3 improve results'], ['suggestions', 'info', 2, '2 suggestions']]);
  assert.deepEqual(groupDots(barEntries([row('details')])).map(dot => dot.group), ['improves'], 'a group with nothing has no dot');
  // QA #21: each counter says what it counts beside its number, not only by its colour.
  assert.deepEqual(groupDots(entries).map(dot => dot.word), ['blocking', 'to improve', 'suggestions']);
  assert.deepEqual(groupDots(barEntries([row('details')])).map(dot => dot.word), ['to improve']);
  // Behaviour, not source text: the summary names what blocks or improves, and the counter draws its number then its word.
  assert.deepEqual(namedEntries(entries).map(entry => entry.kind), entries.filter(entry => entry.kind !== 'suggestions').map(entry => entry.kind));
  const only = barEntries([row('tune'), row('week')]);
  assert.deepEqual(namedEntries(only), only, 'suggestions alone are still named');
  assert.deepEqual(counterParts({tone: 'bad', count: 2, word: 'blocking'}), [{className: 'nav-badge tone-bad', text: '2'}, {className: 'attention-word', text: 'blocking'}]);
  assert.deepEqual(counterParts({tone: 'info', count: 9}), [{className: 'nav-badge tone-info', text: '9'}], 'a kept counter without a word still shows its number');
  assert.deepEqual([toggleWords(false), toggleWords(true)], ['Show all ▾', 'Show less ▴']);
});

test('every button an item writes has its handler in one press, and none is filled', () => {
  const page = read('renderer/pages/focus-suggestions.js');
  const run = page.slice(page.indexOf('export const RUN = {'), page.indexOf('\n};', page.indexOf('export const RUN = {')));
  for (const name of NOTICE_DOES) assert.match(run, new RegExp(`\\n  ${name}: `), `${name} has a handler`);
  // Why-changed: the first item's button was filled — owner, 23 Dec 2026: "all the rows are equal … change all of them to outlien".
  assert.match(page, /button\(copyField\(action, 'label'\), 'secondary', /);
});

test('no banner or callout of its own above the list any more: the bar is the one place', () => {
  const html = read('renderer/index.html');
  assert.doesNotMatch(html, /id="jobs-stuck"|id="jobs-unscored"/);
  assert.match(html, /<section class="card jobs-attention" id="jobs-suggestions" hidden/);
});
