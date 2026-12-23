// Guard: data — "Still interested?" rows on Focus: the age line, and Dismiss ends the application in a way the stores keep (a real stage is never replaced by "Dismissed").
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

const body = install();
const {document, window} = globalThis;
const markup = fs.readFileSync(new URL('../../../renderer/index.html', import.meta.url), 'utf8');
for (const [, tag, id] of markup.matchAll(/<([a-z][\w-]*)\b[^>]*\bid="([^"]+)"/gi)) {
  const node = document.createElement(tag); node.id = id; body.append(node);
}
window.pilot.state = async () => ({settings: {}, secrets: {}, about: {}});
const interval = globalThis.setInterval;
globalThis.setInterval = (...args) => { const handle = interval(...args); handle.unref(); return handle; };
const {focusCard} = await import('../../../renderer/pages/focus.js');
globalThis.setInterval = interval;

const item = more => ({kind: 'still', page_id: 'p1', job_url: 'https://jobs.example/1', company: 'Cedar Labs', job: 'DevOps Engineer', headline: 'Still interested in Cedar Labs?', badge: 'When you can',
  link: '', link_label: 'Reply', done: true, meta: ['DevOps Engineer'], age: 'Waiting 3 weeks · since 18 Nov · last: they wrote to you', ...more});
const wordsOf = button => button.textContent || (button.classList.contains('row-icon') ? button.getAttribute('aria-label') : '');   // a row's second action is an icon with a name (row-actions.js)
const labels = row => row.querySelectorAll('button').map(wordsOf).filter(Boolean);

test('a "Still interested?" row says its age and offers Reply then Dismiss', () => {
  const row = focusCard(item());
  assert.match(row.textContent, /Waiting 3 weeks · since 18 Nov/);
  assert.deepEqual(labels(row), ['Reply', 'Dismiss']);
  assert.deepEqual(labels(focusCard(item({link: 'https://mail.google.com/mail/u/0/#all/m1'}))), ['Reply', 'Dismiss'], 'with the email known, Reply opens it: one Reply button');
  assert.deepEqual(labels(focusCard(item({job_url: ''}))), ['Done'], 'no job to end: only Done');
});

test('Dismiss ends the application as Withdrawn, never as the soft "Dismissed" the stores ignore on a real stage', () => {
  const asked = [];
  window.pilot.markOutcome = input => { asked.push(input); return new Promise(() => {}); };
  window.pilot.setStatus = () => assert.fail('Screening is kept over Dismissed, so the row would come back');
  focusCard(item()).querySelectorAll('button').find(button => wordsOf(button) === 'Dismiss').click();
  assert.deepEqual(asked, [{url: 'https://jobs.example/1', outcome: 'withdrawn'}]);
});

test('an answer still yours keeps Open before Done', () => {
  assert.deepEqual(labels(focusCard(item({kind: 'offer', link_label: ''}))), ['Open', 'Done']);
});
