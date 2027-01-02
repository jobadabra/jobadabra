// Settings → Data & backup says where the data is, and "When your Mac is off" ticks only the way that runs, and its badge for applications says what is true.
// Why (owner, 1 Jan 2027, screenshots of app 0.9.124): "It shows that I'm using our servers... but behind the scenes I'm relying on Notion", "let's make it clear the data source", "this is a bit contradictory".
import assert from 'node:assert/strict';
import {beforeEach, test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {document, window} = globalThis;
let consent;
window.pilot = new Proxy({cloudConsent: async () => consent}, {get: (known, name) => known[name] || (async () => ({}))});
const {shared} = await import('../../../renderer/pages/shared.js');
const card = await import('../../../renderer/pages/always-on-choice.js');
const {dataRow} = await import('../../../renderer/always-on-choice-words.js');
const {consentRow, drawConsent} = await import('../../../renderer/pages/cloud-consent.js');
const $ = id => document.getElementById(id);
const OPEN = {available: true, open: true, canRun: true};
const way = id => [...$('aon-choices').querySelectorAll('button')].find(button => button.dataset.choice === id);
const marks = id => [way(id).getAttribute('aria-checked') === 'true', way(id).dataset.opened !== undefined];   // [ticked, opened]
const show = (settings, hosted) => { shared.state = {settings}; shared.hosted = {...OPEN, ...hosted}; card.draw(); };

beforeEach(() => {
  document.body.replaceChildren();
  for (const id of ['setting-cloud', 'setting-hosted', 'aon-data-line', 'hosted-apart', 'run-mode-text']) { const node = document.createElement('div'); node.id = id; document.body.append(node); }
  shared.state = {settings: {}}; shared.hosted = {...OPEN};
  card.mountChoice();
});

test('the top row reads the store really in use, whatever way runs', () => {
  const row = () => [dataRow({store: shared.state.settings.store}).badge, $('aon-data-line').textContent];
  show({store: 'notion'}, {on: true});
  assert.equal(row()[0], 'In your Notion');
  assert.match(row()[1], /Our servers search.*to your Notion while Jobadabra is open\.$/);
  show({store: 'sqlite'}, {on: true});
  assert.match(row()[0], /^On this (Mac|PC)$/);
  assert.match(row()[1], /to its own list/);
  show({}, {on: false});   // an old install with no store written down is on Notion
  assert.equal(row()[0], 'In your Notion');
  assert.match(row()[1], /^This (Mac|PC) searches while Jobadabra is open\.$/);
  show({store: 'notion', cloud: {repo: 'me/always-on'}}, {on: false});
  assert.match(row()[1], /^Your GitHub searches/);
  show({store: 'notion'}, {on: true, schedule: {state: 'paused'}});
  assert.equal(row()[1], 'Searching on our servers is paused.');
});

test('only the way that runs is ticked; a card opened to read it is not', () => {
  show({}, {on: true});
  card.pick('own');
  assert.deepEqual([marks('ours'), marks('own')], [[true, false], [false, true]]);
  assert.equal($('setting-cloud').hidden, true, 'nothing to set up there while our servers run it (the owner, 1 Jan 2027)');
  assert.deepEqual([$('setting-hosted').hidden, $('hosted-apart').hidden, $('aon-more').open], [false, false, true], 'what runs stays in view, with its way off, and "More" opens on the sentence that says why');
  assert.equal($('run-mode-text').hidden, true, 'our servers\' own line says it');
  show({}, {on: false});
  assert.deepEqual([marks('ours')[0], marks('own')[0]], [false, false], 'nothing runs, nothing is ticked');
});

test('both ways running is no radio group: two of its buttons are pressed', () => {
  const roles = () => [way('ours').parentNode.getAttribute('role'), way('ours').getAttribute('role'), way('ours').getAttribute('aria-pressed'), way('own').getAttribute('aria-pressed')];
  show({cloud: {repo: 'me/always-on'}}, {on: true});
  assert.deepEqual(roles(), ['group', null, 'true', 'true']);
  show({}, {on: true});
  assert.deepEqual(roles().slice(0, 2), ['radiogroup', 'radio']);
});

test('applications with the computer off: "On" only when our servers would take them', async () => {
  document.body.append(consentRow());
  const badge = async refused => { consent = {open: true, agreed: true, refused}; await drawConsent(true); return $('hosted-consent-pill').textContent; };
  assert.equal(await badge(''), 'On');
  for (const refused of ['named', 'pro', 'credit', 'day']) assert.equal(await badge(refused), 'Not running', refused);
  assert.match($('hosted-consent-line').textContent, /While Jobadabra is open, they run on this (Mac|PC)\.$/);
});

test('once the data is on our servers, the own way, which reads Notion, is offered only while it still runs', () => {
  show({store: 'server'}, {on: true});
  assert.deepEqual([!!way('ours'), !!way('own'), dataRow({store: 'server'}).badge, $('aon-data-line').hidden], [true, false, 'On our servers', true]);
  assert.equal($('aon-ways').hidden, true, 'one way is no choice');
  assert.doesNotMatch($('aon-more-names').textContent, /own accounts/, '"More" names only what is in it');
  card.pick('own');
  assert.equal($('setting-cloud').hidden, true, 'a link to its card opens our servers\' card');
  show({store: 'server'}, {on: false, open: false, canRun: false});
  assert.equal($('setting-cloud').hidden, true);
  show({store: 'server', cloud: {repo: 'me/always-on'}}, {on: false});
  assert.equal(!!way('own'), true, 'what runs can always be turned off');
});
