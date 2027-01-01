// One result card per run in its run panel (owner, 25 Oct 2026: "Instead of having 3 cards representing the status/result, there should be one single card…
// consistent across runs"; "It should not contradict, confuse or overwhelm"): the top, the step rows and the kind's own bottom are one frame, the top's tone is
// the pill's, its number and next step are the app's own words, and nothing is said twice.
import {readScreenSource} from '../../static-screen-source.js';
import '../../../i18n/screens-helpers.js';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {cleanTop, CLEAN_TOP, liveTop, NUMBER, resultWords, titleWithNumber, topTone, WORDS} from '../../../renderer/run-result-card.js';
import {runPill} from '../../../renderer/run-status.js';
import {addedWords} from '../../../renderer/find-card-model.js';

const read = file => readScreenSource(new URL(`../../../renderer/${file}`, import.meta.url), 'utf8');
const KINDS = [...read('pages/activity-basics.js').matchAll(/(\w+): \{icon: '[^']+', line: '[\w-]+', name: ("[^"]+"|'[^']+')\}/g)].map(match => match[1]);
const ENDS = {
  completed: {ok: true, result: 'what it did'},
  warned: {ok: true, warned: true, result: 'what it did'},
  unsaved: {ok: true},
  failed: {ok: false, problem: 'Claude Code is not ready: sign in again'},
  unexpected: {ok: false},
  interrupted: {ok: false, interrupted: true},
  stopped: {ok: false, stopped: 'you'},
};

test('every kind, in every end: the top\'s tone is the pill\'s, a clean top for every kind and never on a No result run', () => {
  assert.ok(KINDS.length >= 17, `found ${KINDS.length} kinds`);
  assert.deepEqual([...CLEAN_TOP].sort(), [...KINDS, 'readyToSend', 'applyForMe'].sort(), 'every kind has its top (owner, 25 Oct 2026: "Every action run result, should have its status in a consistent way")');
  for (const kind of KINDS) {
    for (const [end, fields] of Object.entries(ENDS)) {
      const run = {id: 1, kind, ...fields, new: fields.ok && end !== 'unsaved' ? 2 : undefined};
      const where = `${kind}, ${end}`;
      assert.equal(topTone(run, kind), runPill({...run, kind}, {long: true})[1], `${where}: one source for the tone`);
      const top = cleanTop(run, {kind, added: 2, title: 'What it did'});
      if (end === 'unsaved') { assert.equal(top, null, where); continue; }
      assert.equal(top.tone, topTone(run, kind), `${where}: a warned run is never a green top`);
      assert.equal(top.title, NUMBER[kind] ? addedWords(2) : 'What it did', `${where}: the number in the app's own words, else the kind's own line`);
      if (!fields.ok) assert.equal(top.next, null, `${where}: a run that did not work offers no next step`);
    }
  }
  assert.equal(cleanTop({kind: 'search', live: true}, {kind: 'search'}), null, 'a live run has no ended top');
});

test('Find jobs: the number and the next step are the Jobs card\'s and the Actions banner\'s words', () => {
  assert.deepEqual(cleanTop({kind: 'search', ok: true, new: 3, result: 'x'}, {kind: 'search', added: 3}).next, {label: 'See the 3 new jobs', view: 'jobs'});
  assert.equal(cleanTop({kind: 'search', ok: true, new: 0, result: 'x'}, {kind: 'search', added: 0}).next, null, 'nothing added: no button to an empty list');
  assert.equal(titleWithNumber('Find jobs was interrupted', 'search', 0), `Find jobs was interrupted · ${addedWords(0)}`);
  assert.equal(titleWithNumber('Gmail was not checked', 'mail', 0), 'Gmail was not checked', 'a kind without its number yet keeps its title');
});

test('each kind says its result in one line: its card\'s number, its finding\'s headline, or its own line without the task\'s name or emoji', () => {
  assert.equal(WORDS.scout({fresh: 7}), '7 employers added');
  assert.equal(WORDS.scout({fresh: 0}), 'No new employers added');
  assert.equal(WORDS.today({fresh: 1}), "1 new job in today's list");
  assert.equal(resultWords('🤝 Tracked recruiter lead: Platform Engineer'), 'Tracked recruiter lead: Platform Engineer');
  assert.equal(resultWords('Insight: salary under your floor', 'Insight'), 'Salary under your floor');
  assert.equal(resultWords('done'), '', 'never "done" as a result');
  assert.equal(cleanTop({kind: 'insight', ok: true, result: 'x'}, {kind: 'insight'}).title, 'Completed', 'no line at all: the pill\'s word, never empty');
  assert.deepEqual(cleanTop({kind: 'mail', ok: true, result: 'x'}, {kind: 'mail', asks: 1, title: '2 emails reviewed'}).next, {label: 'Answer 1 question', view: 'focus'},
    'a Gmail check that left a question: its top offers it, as the Actions banner does');
});

test('the run panel: its result is the title in the head, the steps and the kind\'s view one frame, its buttons one footer (owner, 23 Dec 2026)', () => {
  const html = read('index.html');
  const frame = html.slice(html.indexOf('id="run-result"'), html.indexOf('</section>', html.indexOf('id="run-result"')));
  const head = html.slice(html.indexOf('class="ap-detail-head"'), html.indexOf('id="run-result"'));
  for (const id of ['activity-warnings', 'activity-warnings-title', 'activity-warnings-progress']) assert.match(head, new RegExp(`id="${id}"`), `${id} is in the head`);
  const foot = html.slice(html.indexOf('id="activity-actions"'), html.indexOf('</footer>', html.indexOf('id="activity-actions"')));
  for (const id of ['activity-next-line', 'activity-warnings-fix', 'activity-warnings-again', 'activity-stop', 'activity-unqueue', 'check-mail', 'activity-report', 'activity-go']) assert.match(foot, new RegExp(`id="${id}"`), `${id} is in the footer`);
  for (const id of ['activity-phases', 'activity-card', 'activity-partial']) assert.match(frame, new RegExp(`id="${id}"`), `${id} is inside the one card`);
  const css = read('run-result.css');
  assert.match(css, /\.run-result > :is\(\.ap-card, \.activity-message, \.activity-partial\) \{\s*margin: 0; border: 0; border-radius: 0;/, 'the parts lose their own boxes');
  assert.match(html, /<link rel="stylesheet" href="run-result.css">/);
  assert.match(css, /\.run-result :is\(\.mail-email, \.mail-card > \.mail-nochange, \.mail-card > \.mail-notes\) \{\s*background: transparent; border: 0; border-radius: 0; \}/,
    'a Gmail check\'s emails are rows in the card, never cards in the card');
  assert.match(read('run-panel.css'), /\.ap-actions:not\(:has\(> :not\(\[hidden\], :empty\)\)\) \{ padding: 0 0 var\(--sp-2\); border: 0; background: none; \}/, 'a run with no next step and no button shows no empty footer');
});

test('nothing is said twice: the header leaves the reason to the top, the bottom leaves the number and the next step to it', () => {
  const render = read('pages/activity-render.js'), card = read('pages/activity-run-card.js'), top = read('pages/activity-result-top.js');
  assert.match(render, /const boxTells = run => !!\(run\.skipped \|\| aiLimitHead\(run\) \|\| stoppedHead\(run\) \|\| waitedHead\(run\) \|\| failureHead\(run\)\?\.problem\);[\s\S]*boxSaysIt = run && boxTells\(\{\.\.\.run, kind: kindOf\(run\)\}\);/, 'any failure the top names: the header does not repeat its reason');
  assert.match(render, /if \(top\.next\) show\(\$\('activity-go'\), false\);/, 'the header link gives way to the top\'s next step');
  assert.match(card, /if \(target\.id !== 'activity-card'\) stats\.append\(stat\(fresh/, 'the number is the top\'s');
  assert.match(card, /view\.hidden = target\.id === 'activity-card';/, 'the bottom\'s View in Jobs is the top\'s button');
  assert.match(card, /runNewCount\(run, card\) === 0 \|\| !rows\.querySelector\('\.run-card-row'\)\)\) \{ target\.replaceChildren\(\); return \{empty: true\}; \}/,
    'a run that added nothing, or lists no rows, has no bottom: never "Nothing new since the last check" under an interrupted run');
  assert.doesNotMatch(top + read('index.html'), /activity-warnings-log/, 'the log is offered once, as its own folded row');
  assert.match(render, /hasLog: lines\.length > 0,/);
  assert.match(render, /if \(top\.shown\) \$\('activity-sub'\)\.textContent = subLine\(false\);/, 'the top says the result: the header does not');
  assert.match(render, /if \(headline\) headline\.hidden = top\.clean;/, 'a finding\'s headline is the top\'s title, not said again in its card');
  const mail = read('pages/activity-mail.js');
  assert.match(mail, /if \(target\.id === 'activity-card'\) \{[\s\S]*?\n  \} else box\.prepend\(status\);/, 'a Gmail check\'s counts are the top\'s, not a strip under it');
  assert.match(card, /if \(target\.id !== 'activity-card'\) stats\.append\(stat\(card\.fresh \?\? 0, 'new employers added'/, 'the employers added are the top\'s');
  const rawCard = readFileSync(new URL('../../../renderer/pages/activity-run-card.js', import.meta.url), 'utf8');
  assert.match(rawCard, /stat\(card\.fresh \?\? 0, t\('pagesDynamicActivity\.m37', \{count: card\.fresh \?\? 0\}\)\)/, 'employer plural selection uses the same count');
  assert.match(mail, /counts\.filter\(\(\{value\}\) => Number\(value\) !== 0\)/, 'a count of 0 is never said ("0 updates recorded")');
  assert.match(mail, /if \(!box\.childElementCount \|\| only\) \{ target\.replaceChildren\(\); return \{empty: true, title, summary: only/,
    'a check that changed nothing says it once, under the top\'s title, with no bottom of one line');
  assert.match(render, /show\(\$\('check-mail'\), false\);/, 'one Run again: the header\'s Check Gmail now gives way to the top\'s');
  assert.match(top, /const alsoAgain = !run\?\.live && !!head\?\.problem && !head\?\.fix\?\.rerun && !head\?\.noRerun && !!runButton\(kindOf\(run\)\);/, 'Run again beside a fix, unless running again cannot help');
});

test('an ended search\'s drawer is its result card: no step rows, no failed-sources line; both are in its full report (owner, 25 Oct 2026)', () => {
  const render = read('pages/activity-render.js');
  assert.match(render, /const onStep = kindOf\(run\) === 'search' && !run\?\.live && split\.partial \? split\.partial : null;/, 'taken out of the problem box');
  assert.doesNotMatch(render, /partialWords\(onStep\)/, 'and not put anywhere else in the drawer');
  assert.match(render, /show\(\$\('activity-phases'\), updates\.length > 0 \|\| \(at >= 0 && !!run\?\.live\) \|\| !!tabs\);/, 'its step rows only while it runs');
});

test('every kind loads the same way: one running top with its step in words and its count as a bar, never said twice (owner, 25 Oct 2026)', () => {
  for (const kind of KINDS) {
    const top = liveTop({id: 1, kind, live: true, step: 'Checking employers: 3 of 12'});
    assert.deepEqual(top, {title: 'Checking employers', count: {done: 3, total: 12, percent: 25}}, `${kind}: the step without its count, the count as the bar`);
    assert.equal(liveTop({id: 1, kind, ok: true}), null, `${kind}: an ended run has no running top`);
    assert.equal(liveTop({id: 1, kind, live: true, waiting: true}), null, `${kind}: a queued run waits, it does not run`);
  }
  assert.equal(liveTop({live: true, step: ''}).title, 'Starting');
  assert.equal(liveTop({live: true, step: ''}, {started: true}).title, 'Working on it', 'never "Starting" beside a log that is already working');
  assert.equal(liveTop({live: true, step: 'x'}, {words: 'Reading employer job sites: 120 of 202 · 3,412 jobs listed'}).title, 'Reading employer job sites');
  assert.deepEqual(liveTop({live: true}, {count: {done: 2, total: 5, percent: 40}}).count, {done: 2, total: 5, percent: 40}, 'the sites a browser run read');
  const render = read('pages/activity-render.js'), top = read('pages/activity-result-top.js'), html = read('index.html'), css = read('style.css');
  assert.match(render, /run\.live \? \(run\.startedAt \? `Started \$\{hhmm\(Date\.parse\(run\.startedAt\)\)\}` : ''\)/, 'the header says when it started; the step is the top\'s');
  assert.doesNotMatch(render, /runProgress\(/, 'no second bar: the top has the one');
  assert.doesNotMatch(render, /phase-note', counter/, 'no count on the step row: the top has it');
  assert.match(top, /show\(\$\('activity-warnings'\), problem \|\| !!clean \|\| !!live\);/);
  assert.match(html, /id="activity-warnings-progress" hidden><div class="progress-head"><span id="activity-warnings-count"><\/span><\/div><div class="bar"><span><\/span><\/div>/);
  assert.match(css, /\.bar\.is-sliding span \{ position: absolute; width: 35%; animation: bar-slide/, 'the sliding bar is the shared one (the Jobs card\'s too)');
});

test('localized no-result labels do not turn an unsaved run into a success card', async () => {
  const {setLocale} = await import('../../../i18n/index.js');
  try {
    setLocale('de');
    assert.equal(cleanTop({ok: true, kind: 'mail'}, {kind: 'mail', asks: 2}), null);
  } finally { setLocale('en'); }
});
