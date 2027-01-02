// The signed-in devices list (Settings → Data & backup): shown only when signed in, one row per device, words in all 7 languages that never say "Mac".
import assert from 'node:assert/strict';
import {test} from 'node:test';
import '../../../i18n/account-devices.js';
import {t} from '../../../i18n/index.js';

class FakeNode {
  constructor(tag) { Object.assign(this, {tag, children: [], dataset: {}, className: '', textContent: '', innerHTML: ''}); }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  addEventListener() {}
  setAttribute() {}
  get classList() { return {add: name => { this.className = `${this.className} ${name}`.trim(); }}; }
}
const words = node => [node.textContent, ...node.children.map(words)].filter(Boolean).join(' | ');
globalThis.Node = FakeNode;
globalThis.window = {addEventListener() {}};
globalThis.document = {createElement: tag => new FakeNode(tag), createElementNS: (_, tag) => new FakeNode(tag), body: new FakeNode('body'), addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => []};
const {devicesBlock, signInForm} = await import('../../../renderer/account-devices.js');   // its parts read `document` as they load
const {syncLines} = await import('../../../renderer/account-sync.js');
const DEVICE = {id: 'd1', kind: 'mac', name: 'Demo computer', added: '2026-12-02T09:00:00Z', seen: '2027-01-01T08:00:00Z', this: true};

test('a computer that is not signed in gets no list', () => {
  assert.equal(devicesBlock({signedIn: false}), null);
  assert.equal(devicesBlock(null), null);
});

test('the sign-in form shows only when our servers offer it', () => {
  const form = signInForm(async () => ({ok: true}), () => {});
  assert.equal(devicesBlock({signedIn: false, offered: false}, () => {}, '', form), null);
  const said = words(devicesBlock({signedIn: false, offered: true}, () => {}, '', form));
  for (const part of ['Sign in this computer', 'Sign in']) assert.ok(said.includes(part), part);
});

test('what waits is said, and an account that is not on the server says that instead', () => {
  const said = sync => syncLines(sync).map(words).join(' ');
  assert.match(said({waiting: 3, refused: 0, notHere: false}), /waiting to be sent: 3\./);
  assert.match(said({waiting: 3, refused: 1, notHere: true}), /no longer on our servers/);
  assert.doesNotMatch(said({waiting: 3, refused: 1, notHere: true}), /waiting to be sent/);
  assert.doesNotMatch(said({waiting: 0, refused: 0, notHere: false}), /waiting|accept/);
});

test('the devices\' card says nothing of the changes: they are about the data, in the card above (2 Jan 2027)', () => {
  assert.doesNotMatch(String(words(devicesBlock({signedIn: true, ok: true, devices: [], sync: {waiting: 3, refused: 1}}, () => {}))), /waiting|accept/);
});

test('a refused change is named by job and by what was changed', async () => {
  const {refusedLine} = await import('../../../renderer/account-sync.js');
  assert.deepEqual(refusedLine({table: 'applications', job: 'SRE · Demo', fields: ['stage'], why: 'sent'}), {title: 'SRE · Demo: stage', why: 'The job is already marked as sent.'});
  assert.deepEqual(refusedLine({table: 'files', job: '', name: 'cv.pdf', fields: [], why: 'too large', limit: 10}), {title: 'file cv.pdf', why: 'This is too big. The limit is 10 MB.'});
});

test('each device shows its name, whether it is this one, its dates and Sign out', () => {
  const block = devicesBlock({signedIn: true, ok: true, devices: [DEVICE, {...DEVICE, id: 'd2', name: 'Demo phone', kind: 'iphone', this: false}]}, () => {});
  const said = words(block);
  for (const part of ['Demo computer', 'Demo phone', 'This computer', 'Added ', 'Last used ', 'Sign out']) assert.ok(said.includes(part), part);
  assert.equal(said.split('This computer').length, 2);
});

test('a list that could not be loaded says so, and a sign-out the site did not hear of is said', () => {
  assert.match(words(devicesBlock({signedIn: true, ok: false, devices: []}, () => {})), /Couldn't load your devices/);
  assert.match(words(devicesBlock({signedIn: false}, () => {}, 'Signed out here.')), /Signed out here/);
});

test('every word exists in all 7 languages and none names a Mac', async () => {
  const {setLocale} = await import('../../../i18n/index.js');
  const keys = ['title', 'lead', 'thisComputer', 'added', 'seen', 'signOut', 'confirmTitle', 'confirmBody', 'cancel', 'loadFailed', 'signOutFailed', 'notTold', 'formTitle', 'formLead', 'email', 'signIn', 'codeTo', 'codeValid', 'sendAgain', 'otherAddress', 'wrongCode', 'badAddress', 'offline', 'full', 'waiting', 'refused', 'notHere', 'show', 'again', 'drop', 'dropTitle', 'dropBody', 'whySent', 'whyBig', 'whyUnread', 'ok', 'copy'];
  const english = keys.map(key => t(`accountDevices.${key}`, {date: 'x'}));
  for (const lang of ['de', 'fr', 'it', 'es', 'ro', 'ru']) {
    setLocale(lang);
    keys.forEach((key, at) => { const said = t(`accountDevices.${key}`, {date: 'x'}); if (key !== 'ok') assert.notEqual(said, english[at], `${lang}.${key}`); assert.doesNotMatch(said, /\bMac\b/); });
  }
  setLocale('en');
});

test('each iPhone allowed to use the data is a row with the day it was allowed and Manage, and no Sign out', () => {
  const said = words(devicesBlock({signedIn: true, ok: true, devices: [DEVICE], phones: [{name: 'iPhone 17 Pro Max', allowed: '2027-01-03T12:00:00Z'}]}, () => {}));   // noon: the same day in every time zone
  assert.match(said, /iPhone 17 Pro Max \| Allowed Jan 3, 2027 \| Manage$/);
  assert.doesNotMatch(String(words(devicesBlock({signedIn: true, ok: true, devices: [DEVICE]}, () => {}))), /Allowed|Manage/);
});

