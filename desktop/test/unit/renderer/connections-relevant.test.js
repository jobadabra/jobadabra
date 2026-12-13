// Settings → Connections lists a service that is connected, or that something the person uses (or the way they picked) needs (owner, 13 Dec 2026: "there is no point to show here GitHub,
// unless user wants to enable Always On, using their own servers" · "not all of them make sense for him"). One rule a service: pages/services-list.js `needed`; ⌘K follows the same list.
import assert from 'node:assert/strict';
import {beforeEach, test} from 'node:test';
import {readScreenSource} from '../../static-screen-source.js';
import {install} from '../../tiny-dom.js';

install();
const {document, window} = globalThis;
globalThis.localStorage = {getItem: () => null, setItem: () => {}};
window.pilot = new Proxy({}, {get: () => async () => ({})});
const {shared} = await import('../../../renderer/pages/shared.js');
const {SERVICES, isListed} = await import('../../../renderer/pages/services-list.js');
const choice = await import('../../../renderer/pages/always-on-choice.js');
const read = file => readScreenSource(new URL(`../../../renderer/${file}`, import.meta.url), 'utf8');

const state = ({caps = [], settings = {}, notifyBy = ['email']} = {}) => { shared.state = {settings, secrets: {}, notifyBy, store: {caps}}; };
const listed = (on = {}) => SERVICES.filter(service => isListed(service, on)).map(service => service.id);
beforeEach(() => { shared.alwaysOnWay = ''; state(); });

test('every service has its rule: a new one cannot be listed without saying what needs it', () => {
  for (const service of SERVICES) assert.ok(service.required === true || service.id === 'telegram' || typeof service.needed === 'function', service.id);
});

test('data on this computer, e-mail updates, Always on not picked: only what this person uses', () => {
  assert.deepEqual(listed(), ['ai', 'gmail', 'extension', 'linkedin-jobs']);
});

test('GitHub and Notion come with "On your own accounts"; picking our servers takes them away again', () => {
  shared.alwaysOnWay = 'own';
  assert.deepEqual(listed(), ['ai', 'notion', 'gmail', 'extension', 'linkedin-jobs', 'cloud']);
  shared.alwaysOnWay = 'ours';
  assert.ok(!listed().includes('cloud') && !listed().includes('notion'));
  state({settings: {cloud: {repo: 'example/jobs'}, telegramChatId: '1'}});   // a repository set up before: our servers still take it away, until it is what runs
  assert.ok(!listed().some(id => ['cloud', 'tg-cloud', 'notion'].includes(id)));
  assert.ok(listed({cloud: true}).includes('cloud'));
  shared.alwaysOnWay = '';
  assert.ok(listed().includes('cloud'), 'nothing picked yet: the repository says the way');
});

test('Notion is listed while the data is kept there; Telegram when it is picked for updates or nothing else tells the person', () => {
  state({caps: ['links']});
  assert.ok(listed().includes('notion'));
  state({settings: {notifyBy: ['telegram']}});
  assert.ok(listed().includes('telegram'));
  state({notifyBy: []});
  assert.ok(listed().includes('telegram'));
});

test('the Cloudflare buttons need Always on in GitHub and a Telegram chat', () => {
  state({settings: {cloud: {repo: 'example/jobs'}}});
  assert.ok(!listed({cloud: true}).includes('tg-cloud'));
  state({settings: {cloud: {repo: 'example/jobs'}, telegramChatId: '1'}});
  assert.ok(listed({cloud: true}).includes('tg-cloud'));
});

test('a connected service is always listed, whatever needs it', () => {
  for (const service of SERVICES) assert.ok(listed({[service.id]: true}).includes(service.id), service.id);
});

test('only a press on the Always on card is a pick: a link that opens the card is not, and the list is told', () => {
  let told = 0;
  window.dispatchEvent = event => { if (event.type === 'always-on-way') told += 1; };
  for (const id of ['setting-cloud', 'setting-hosted']) { const node = document.createElement('div'); node.id = id; document.body.append(node); }
  shared.hosted = {on: false, available: true, open: true, canRun: true};
  choice.mountChoice();
  choice.pick('own');
  assert.equal(shared.alwaysOnWay, '');
  const press = way => [...document.getElementById('aon-choices').querySelectorAll('button')].find(button => button.dataset.choice === way).click();
  press('own');
  assert.deepEqual([shared.alwaysOnWay, told], ['own', 1]);
  press('ours');
  assert.deepEqual([shared.alwaysOnWay, told], ['ours', 2]);
});

test('the list and ⌘K use the one rule', () => {
  assert.match(read('pages/settings.js'), /SERVICES\.filter\(service => isListed\(service, on\)\)/);
  assert.match(read('pages/nav.js'), /serviceListed\(section\.id\.replace\(\/\^setting-\/, ''\)\)/);
});
