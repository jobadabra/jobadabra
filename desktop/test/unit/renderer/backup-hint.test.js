// The one-time line about the backup (renderer/pages/feature-hints.js): what it says is lost must be true for where the person's data is kept.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {window} = globalThis;
const asked = [], discovery = async request => { asked.push(request); return null; };
window.pilot = new Proxy({}, {get: (_, name) => (name === 'discovery' ? discovery : async () => null)});   // the page's modules ask for the state as they load
const {hintLine} = await import('../../../renderer/pages/feature-hints.js');
const line = (hint, doors) => hintLine({feature: 'backup', ...hint}, doors);
const press = button => button.listeners.click.forEach(fn => fn({}));

test('with Notion it never says the CV or the answers are gone; without it, it does', () => {
  assert.match(line({local: true, cloud: false}).textContent, /Your CV, letters and answers are only on this/);
  const notion = line({local: false, cloud: true}).textContent;
  assert.doesNotMatch(notion, /CV|answers/);
  assert.match(notion, /they are gone\. Always on does not keep them\. What is in Notion stays there\./);
  assert.doesNotMatch(line({local: false, cloud: false}).textContent, /Always on/);
});

test('Choose a folder opens the picker; Hide only answers', () => {
  let opened = 0;
  const [hide, choose] = line({local: true}, {chooseBackup: () => { opened += 1; }}).querySelectorAll('button');
  assert.deepEqual([hide.textContent, choose.textContent], ['Hide', 'Choose a folder…']);
  press(hide); assert.equal(opened, 0);
  press(choose); assert.equal(opened, 1);
  assert.deepEqual(asked.map(({feature, answer}) => [feature, answer]), [['backup', 'not-now'], ['backup', 'opened']]);
});
