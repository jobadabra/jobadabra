// The panel after a Send whose result is unknown (A103, owner's 0.9.85 report): no Fill and no "Ready to submit", which would send the application twice. The app says so with its session (desktop/lib/review.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadJsdom, openPage } from './helpers/page.js';
import { evalPanel } from './helpers/panel.js';

const read = (path) => fs.readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const JSDOM = await loadJsdom();

async function panel(session, needs = '', replies = null) {
  const { window } = openPage(JSDOM, `<form>
  <label for="a">First name *</label><input id="a" required value="Ada">
  <label for="b">Email *</label><input id="b" type="email" required value="ada@example.com">
  <label for="c">Why us? *</label><textarea id="c" required>Because.</textarea>
</form>`);
  if (needs) window.document.documentElement.setAttribute('data-jobadabra-needs', needs);
  const reply = { matched: session.id, session, watch: [], commands: [] };
  window.chrome = { runtime: { id: 'test', getManifest: () => ({ version: 'test' }), sendMessage: async (message) => (message.type === 'panelAllowed' ? { ok: true } : message.type === 'review' ? (replies ? (replies.length > 1 ? replies.shift() : replies[0]) : reply) : {}), onMessage: { addListener() {} } } };
  window.eval(read('extension/page/skeleton.js'));
  window.eval(read('extension/page/review-payload.js'));   // injected beside the panel: what a sync sends to the app
  window.document.documentElement.setAttribute('data-jobadabra-page', 'form');
  evalPanel(window);
  await new Promise((resolve) => setTimeout(resolve, 100));
  const root = window.document.getElementById('jobadabra-review-host').shadowRoot;
  root.querySelector('.pill').click();
  await new Promise((resolve) => setTimeout(resolve, replies ? 6500 : 2500));
  if (root.querySelector('.card').hidden) root.querySelector('.pill').click();   // a closed card keeps its old drawing: read it as the person opens it
  await new Promise((resolve) => setTimeout(resolve, 200));
  const line = root.querySelector('.unknown-note');
  return { window, tag: root.querySelector('.job-meta .tag')?.textContent, title: root.querySelector('.progress-line b').textContent, line: line.hidden ? '' : line.textContent, pill: root.querySelector('.pill b').textContent, sub: root.querySelector('.pill small').textContent, fill: !root.querySelector('.fill-box').hidden, again: !root.querySelector('.verify').hidden && !root.querySelector('.verify .v-again').hidden };
}

const about = { id: 's1', url: 'https://jobs.example.com/1', title: 'Role', company: 'Example', status: 'input', note: '', live: false, kind: 'form', stuck: '' };

test('after a Send with no result the panel offers no Fill and says nothing about submitting', { skip: !JSDOM }, async () => {
  const before = await panel(about), after = await panel({ ...about, resultUnknown: true });
  try {
    assert.match(before.pill, /Ready to submit/, 'positive control: the same full form is ready');
    assert.doesNotMatch(`${after.pill} ${after.sub}`, /submit|ready|0 left/i);
    assert.equal(after.fill, false);
  } finally { before.window.close(); after.window.close(); }
});

test('nor a Check again, which fills, while the page still asks for something', { skip: !JSDOM }, async () => {
  const before = await panel(about, 'a code'), after = await panel({ ...about, resultUnknown: true }, 'a code');
  try {
    assert.equal(before.again, true, 'positive control');
    assert.equal(after.again, false);
  } finally { before.window.close(); after.window.close(); }
});

test('a lost poll keeps what is known; the app saying it has no such session gives the form its own state back', { skip: !JSDOM }, async () => {
  const unknown = { matched: about.id, session: { ...about, resultUnknown: true }, watch: [], commands: [] };
  const lost = await panel(about, '', [unknown, { matched: null }]), gone = await panel(about, '', [unknown, { matched: null, session: null, watch: [], commands: [] }]);
  try {
    assert.doesNotMatch(`${lost.pill} ${lost.sub}`, /submit|ready/i);
    assert.match(`${gone.pill} ${gone.sub}`, /submit|ready/i, 'the form is whole, so it is ready again: nothing stale is held');
  } finally { lost.window.close(); gone.window.close(); }
});

test('the panel never says "Not submitted" while the result is unknown, and does again after "It was not sent"', { skip: !JSDOM }, async () => {
  const unknown = { matched: about.id, session: { ...about, resultUnknown: true }, watch: [], commands: [] };
  const held = await panel(about, '', [unknown]), answered = await panel(about, '', [unknown, { matched: about.id, session: about, watch: [], commands: [] }]);
  try {
    // Why-changed: the tag said "Not confirmed yet" — owner, 22 Dec 2026, on the A154 picture ("Yes, ship both"): the panel's first line says it, so the tag beside it is not drawn twice.
    assert.deepEqual([held.tag, held.title, held.line], [undefined, 'Not confirmed yet', 'We don’t know if this was sent. Answer in Jobadabra before you send it again.']);
    assert.deepEqual([answered.tag, answered.line], ['Not submitted', '']);
  } finally { held.window.close(); answered.window.close(); }
});

// A154 (22 Dec 2026, coordinator 27): a form the site kept open or refused after Send read "Ready to submit" on the page, because only an unknown result was told to the panel.
test('after Send the panel shows the drawer\'s own headline the app sends, never "Ready to submit"', { skip: !JSDOM }, async () => {
  const kept = await panel({ ...about, sendTitle: 'The site still asks something' }), refused = await panel({ ...about, sendTitle: 'The site did not accept this application' });
  try {
    assert.equal(kept.pill, 'The site still asks something');
    assert.equal(kept.title, 'The site still asks something');
    assert.equal(refused.pill, 'The site did not accept this application');
    for (const one of [kept, refused]) assert.doesNotMatch(`${one.pill} ${one.sub} ${one.title}`, /ready|submit/i);
  } finally { kept.window.close(); refused.window.close(); }
});

test('the page\'s own ask still comes first after Send', { skip: !JSDOM }, async () => {
  const asks = await panel({ ...about, sendTitle: 'The site still asks something' }, 'a code');
  try { assert.match(asks.pill, /Needs you: a code/); } finally { asks.window.close(); }
});
