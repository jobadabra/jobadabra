// Focus → Up next's two tabs (owner, 8 Dec 2026: "Each conversation appears in exactly one tab. No separate 'in conversation' card."): a conversation with an
// Up next item of yours is in Your move, every other one in Waiting on them, matched by the item's page id or job link. Plain function plus the page's source.
import {readScreenSource} from '../../static-screen-source.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {inConversation, theirTurn, waitingOnThem} from '../../../renderer/jobs-view.js';

const read = file => readScreenSource(new URL(`../../../${file}`, import.meta.url), 'utf8');
const jobs = [
  {url: 'u1', page_id: 'p1', company: 'A', stage: 'Screening', source: 'Job Pilotto app'},
  {url: 'u2', page_id: 'p2', company: 'B', stage: 'Interviewing', source: 'Job Pilotto app'},
  {url: 'u3', page_id: '', company: 'C', stage: 'Recruiter lead', source: 'Gmail'},
  {url: 'u4', page_id: 'p4', company: 'D', stage: 'Applied', source: 'Job Pilotto app'},
  {url: 'u5', page_id: 'p5', company: 'E', stage: 'Rejected', source: 'Gmail'},
];

test('each conversation is in exactly one tab: an Up next item of yours puts it in Your move, by page id or by link', () => {
  const items = [{kind: 'reply', page_id: 'p1'}, {kind: 'follow_up', job_url: 'u3'}, {kind: 'apply'}];
  const waiting = waitingOnThem(jobs, items).map(job => job.url);
  assert.deepEqual(waiting, ['u2'], 'B waits on them; A and C are your move; D is not a conversation yet; E is over');
  const conversations = inConversation(jobs).map(job => job.url);
  const yours = conversations.filter(url => !waiting.includes(url));
  assert.deepEqual([...yours, ...waiting].sort(), conversations.sort(), 'no conversation is lost or shown twice');
  assert.deepEqual(waitingOnThem(jobs, []).map(job => job.url).sort(), ['u1', 'u2', 'u3'], 'nothing for you: every conversation waits on them');
  assert.deepEqual(waitingOnThem([], items), []);
});

test('the exact rule (owner, 8 Dec 2026: "Ship, exact rule next"): their message last is your move, yours last (or none) waits on them', () => {
  const turns = {p1: {last: 'theirs', at: '2026-12-07T09:00:00Z'}, p2: {last: 'yours', at: '2026-12-06T09:00:00Z'}};
  assert.deepEqual(waitingOnThem(jobs, [], turns).map(job => job.url), ['u2', 'u3'], 'A wrote last: not Waiting; C has no message: Waiting');
  assert.deepEqual(theirTurn(jobs, [], turns).map(job => job.url), ['u1']);
  assert.deepEqual(theirTurn(jobs, [{kind: 'reply', page_id: 'p1'}], turns), [], 'an Up next item already says so: listed once');
  const all = inConversation(jobs).map(job => job.url).sort();
  assert.deepEqual([...waitingOnThem(jobs, [], turns), ...theirTurn(jobs, [], turns)].map(job => job.url).sort(), all, 'each conversation in exactly one tab');
  assert.deepEqual(theirTurn(jobs, [{kind: 'still', page_id: 'p1'}], turns), [], 'an old message asked about in Suggestions ("Still interested?") does not come back as your move');
  assert.deepEqual(theirTurn(jobs, []), [], 'an older engine (no turns): Waiting as before');
  assert.deepEqual(theirTurn(jobs, [], {x: {last: 'theirs', url: 'u3'}}).map(job => job.url), ['u3'], 'no page id: matched by its link');
});

test('the tabs live inside Up next; Jobs has no In conversation fold and Focus no separate card', () => {
  const html = read('renderer/index.html');
  const upNext = html.slice(html.indexOf('id="focus-up-title"'), html.indexOf('id="focus-history"'));
  assert.match(upNext, /role="tablist"[\s\S]*id="focus-tab-move"[\s\S]*id="focus-tab-waiting"/);
  assert.match(upNext, /id="focus-waiting"/);
  assert.match(upNext, /<div class="tabs focus-tabs"[^>]* hidden>/, 'the strip starts hidden: no blank tabs before Up next is read (Gitar on #4528)');
  assert.doesNotMatch(html, /id="jobs-talking"|jobs-talking-list/);
  assert.match(read('renderer/pages/focus.js'), /renderWaiting\(items, data\.turns, all\.filter\(item => item\.kind === 'still'\)\)/, 'Your move counts the Up next items drawn, with who wrote last; the old messages are in no count');
  assert.match(upNext, /id="focus-list"><\/ol>\s*<ol class="focus-list" id="focus-their-turn" hidden>/, 'their-turn chats sit under Your move\'s items');
  assert.match(read('renderer/pages/focus.js'), /initWaiting\(\(\) => historyShown, conversationWayOut\)/, 'the tabs know when History shows, and each row gets its way out');
  const page = read('renderer/pages/focus-waiting.js');
  assert.match(page, /const onWaiting = known && tab === 'waiting' && !historyOn\(\)/, 'a redraw under History keeps Waiting hidden (Gitar on #4524)');
  assert.match(page, /upNextItems = null/, 'Up next unread: no counts and no Waiting list, never "Your move (0)" (Gitar on #4527)');
  assert.match(page, /show\(document\.querySelector\('\.focus-tabs'\), known && !historyOn\(\)\)/, 'hidden under History too');
  assert.match(page, /const waiting = known \? waitingOnThem\(/);
  assert.match(page, /show\(\$\('focus-empty'\), !moveCount && !yours\.length && !blocked && !needs\)/, 'a their-turn chat hides "Nothing waits for you" (Gitar on #4553)');
});
