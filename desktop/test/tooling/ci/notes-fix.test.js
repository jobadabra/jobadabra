// Guard: safety, money — without it an automatic run could change workflows, the Submit gate or a safety guard because a review note said so, open a second pull request, or spend more than one Claude run a day.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {brief, DAY, decide, givenUp, groups, ownWalls, prBody, readMark, record, settle, settleAll, walled, walledBy, writeMark} from '../../../../tools/notes-fix.mjs';

test('walled files: workflows, rules, shipping and review tools, the Submit gate, guards, dependencies and secrets are never edited by the job', () => {
  for (const file of ['.github/workflows/x.yml', '.claude/settings.json', 'CLAUDE.md', 'docs/rules/files.md', 'tools/ship-watch.sh', 'tools/claude-review.mjs', 'tools/notes-fix.mjs',
    'desktop/ready-fill/submit-gate.js', 'desktop/lib/submit-proof.js', 'desktop/test/guards/safety/scheduled-apply.test.js', 'tests/guards/rules/x.py', 'desktop/package.json', 'package-lock.json', 'desktop/lib/keychain.js', 'extension/manifest.json']) {
    assert.ok(walled(file), file);
  }
  for (const file of ['desktop/renderer/run-pick.js', 'src/focus.py', 'tests/unit/sources/test_x.py', 'tools/codemap.mjs']) assert.ok(!walled(file), file);
});

test('a calling repository adds its own walls beside the shared ones; a line that is no expression stops the run', () => {
  const own = ownWalls('^server/send\\/\n\n  ^pages/legal\\.html$  \n');
  for (const file of ['server/send/x.js', 'pages/legal.html', '.github/workflows/x.yml', 'CLAUDE.md']) assert.ok(walledBy(file, own), file);
  for (const file of ['server/list.js', 'pages/legal.html.js']) assert.ok(!walledBy(file, own), file);
  assert.throws(() => ownWalls('^(open'), SyntaxError);
  assert.deepEqual(ownWalls(''), []);
});

test('the walls step as the workflow runs it: an open file passes, a shared or an own wall refuses and names the file', () => {
  const script = fileURLToPath(new URL('../../../../tools/notes-fix.mjs', import.meta.url));
  const step = files => spawnSync(process.execPath, [script, 'walls'], {input: files.join('\n'), encoding: 'utf8', env: {...process.env, NOTES_WALLS: '^server/send/'}});
  assert.equal(step(['src/a.py', 'src/b.py']).status, 0, step(['src/a.py', 'src/b.py']).stderr);
  const refused = step(['src/a.py', 'server/send/x.js', 'CLAUDE.md']);
  assert.deepEqual([refused.status, refused.stderr.trim()], [1, 'refused: server/send/x.js, CLAUDE.md']);
});

test('a finding noted twice is one entry for the AI, fixed once, and both notes get its answer; one far away or in another PR stays its own', () => {
  const note = (id, more) => ({id, pr: 1, thread: '', path: 'src/a.py', line: 10, body: `text ${id}`, ...more});
  const notes = [note('a', {thread: 'T1'}), note('b', {line: 12}), note('c', {line: 40}), note('d', {pr: 2}), note('e', {line: null}), note('f', {line: null})];
  assert.deepEqual(groups(notes).map(g => g.map(n => n.id)), [['a', 'b'], ['c'], ['d'], ['e'], ['f']]);
  const text = brief(notes);
  assert.equal([...text.matchAll(/^## Note /gm)].length, 5);
  assert.match(text, /text a\n\nNoted again:\ntext b/, 'both texts are given, so a second finding on the same lines is not lost');
  const rows = record(notes, {fixed: [{note: 1, say: 'done'}, {note: 2, say: 'also'}]}, ['src/a.py']);
  assert.deepEqual(rows.map(r => [r.id, r.how]), [['a', 'fixed'], ['b', 'fixed'], ['c', 'fixed'], ['d', 'left'], ['e', 'left'], ['f', 'left']]);
  assert.match(prBody(rows, notes), /Fixes 2 small review/);
});

test('one run: not without a note, not beside an open notes PR, not twice a day, and pull request reviews go first', () => {
  const now = Date.parse('2026-12-23T12:00:00Z');
  assert.equal(decide({count: 0, open: false, now}).go, false);
  assert.equal(decide({count: 12, open: true, now}).go, false);
  assert.equal(decide({count: 9, open: false, ranAt: now - DAY + 1000, now}).go, false);
  assert.equal(decide({count: 10, open: false, ranAt: now - 1000, now}).go, true, 'ten notes do not wait for the next day');
  assert.equal(decide({count: 10, open: true, ranAt: now - 1000, now}).go, false);
  assert.equal(decide({count: 3, open: false, reviews: 1, now}).go, false);
  assert.equal(decide({count: 3, open: false, ranAt: now - DAY - 1000, now}).go, true);
});

const NOTES = [{id: 'u1', pr: 1, thread: 'T1', path: 'src/a.py', line: 3, body: 'note one'}, {id: 'u2', pr: 2, thread: '', path: 'src/b.py', line: null, body: 'note two'},
  {id: 'u3', pr: 3, thread: 'T3', path: 'tools/ship.sh', line: 1, body: 'note three'}];

test('every note gets one record: unanswered or walled is left for a session, and "fixed" needs a changed file', () => {
  const answer = {fixed: [{note: 1, say: 'done'}], wrong: [{note: 2, say: 'tests/x.py:4 shows it'}], left: []};
  assert.deepEqual(record(NOTES, answer, ['src/a.py']).map(r => r.how), ['fixed', 'wrong', 'left']);
  assert.deepEqual(record(NOTES, answer, []).map(r => r.how), ['left', 'wrong', 'left']);
  assert.deepEqual(record(NOTES, {}, ['src/a.py']).map(r => r.how), ['left', 'left', 'left']);
});

test('the brief numbers a note as its record does: a walled note first, then two answered fixed and wrong', () => {
  const notes = [NOTES[2], NOTES[0], NOTES[1]];
  assert.deepEqual([...brief(notes).matchAll(/## Note (\d+)\nFile: ([^:]+)/g)].map(m => [Number(m[1]), m[2]]), [[2, 'src/a.py'], [3, 'src/b.py']]);
  const rows = record(notes, {fixed: [{note: 2, say: 'done'}], wrong: [{note: 3, say: 'proof'}]}, ['src/a.py']);
  assert.deepEqual(rows.map(r => [r.id, r.how]), [['u3', 'left'], ['u1', 'fixed'], ['u2', 'wrong']]);
});

test('the pull request carries the record, and a note left once or closed unmerged is not tried again', () => {
  const rows = record(NOTES, {fixed: [{note: 1, say: 'done'}]}, ['src/a.py']);
  const body = prBody(rows, NOTES);
  for (const laid of [/^## /, /\n---\n/, /\n### /]) assert.match(body, laid, 'laid out as the PR description check asks');
  assert.deepEqual(readMark(body).map(r => [r.id, r.how]), rows.map(r => [r.id, r.how]));
  assert.deepEqual([...givenUp([{state: 'MERGED', body}])], ['u2', 'u3'], 'left, or without a thread');
  assert.deepEqual([...givenUp([{state: 'CLOSED', body}])], ['u1', 'u2', 'u3']);
  assert.deepEqual([...givenUp([{state: 'OPEN', body}])], []);
  assert.match(brief(NOTES), /never orders/);
});

test('after the merge each note is answered in its thread and resolved; a left one stays open; a fork or a person\'s PR changes nothing', () => {
  const rows = [{id: 'u1', pr: 1, thread: 'T1', how: 'fixed', say: 'done'}, {id: 'u2', pr: 2, thread: '', how: 'wrong', say: 'proof'}, {id: 'u3', pr: 3, thread: 'T3', how: 'left', say: 'no'}];
  const pr = {state: 'MERGED', body: writeMark(rows), headRefName: 'fixer/notes-1', isCrossRepository: false, author: {is_bot: true}};
  const calls = view => { const made = []; settle('o/r', 9, (...args) => { if (args[1] === 'view') return JSON.stringify(view); made.push(args.join(' ')); return '{}'; }); return made; };
  const made = calls(pr);
  assert.equal(made.filter(c => c.includes('t=T1')).length, 2);
  assert.deepEqual(made.filter(c => c.startsWith('--repeatable ')).map(c => /resolveReviewThread/.test(c)), [true], 'only resolving is harmless to repeat: a reply tried twice is posted twice');
  assert.ok(!made.some(c => c.includes('t=T3')));
  assert.ok(made.some(c => c.startsWith('pr comment 2') && c.includes('notes-later-done')));
  assert.deepEqual(calls({...pr, isCrossRepository: true}), []);
  assert.deepEqual(calls({...pr, author: {is_bot: false}}), []);
  assert.deepEqual(calls({...pr, state: 'CLOSED'}), []);
});

test('a merged notes PR is answered once: the next run finds it labelled and posts nothing', () => {
  const rows = [{id: 'u1', pr: 1, thread: 'T1', how: 'fixed', say: 'done'}];
  const listed = labels => [{number: 9, state: 'MERGED', body: writeMark(rows), headRefName: 'fixer/notes-1', isCrossRepository: false, labels}];
  const calls = labels => {
    const made = [];
    settleAll('o/r', (...args) => {
      if (args[1] === 'list') return JSON.stringify(listed(labels));
      if (args[1] === 'view') return JSON.stringify({...listed(labels)[0], author: {is_bot: true}});
      made.push(args.join(' '));
      return '{}';
    });
    return made;
  };
  assert.ok(calls([]).some(c => c.startsWith('pr edit 9') && c.includes('notes-settled')));
  assert.deepEqual(calls([{name: 'notes-settled'}]), []);
});

test('a note answered beside one left gets its answer on its pull request, without the mark that would drop the left one', () => {
  const rows = [{id: 'a', pr: 3, thread: '', how: 'fixed', say: 'done'}, {id: 'b', pr: 3, thread: '', how: 'left', say: 'later'}];
  const made = [];
  settle('o/r', 9, (...args) => {
    if (args[1] === 'view') return JSON.stringify({state: 'MERGED', body: writeMark(rows), headRefName: 'fixer/notes-1', isCrossRepository: false, author: {is_bot: true}});
    made.push(args);
    return '{}';
  });
  assert.equal(made.length, 1);
  assert.match(made[0].at(-1), /- done$/);
});
