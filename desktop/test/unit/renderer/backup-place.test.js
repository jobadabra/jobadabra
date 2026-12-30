// The backup card says when a backup would be lost with this computer, and its buttons ask for a folder or the usual one (renderer/backup-place.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const document = globalThis.document;
const {drawBackupPlace} = await import('../../../renderer/backup-place.js');
const draw = status => {
  const pill = document.createElement('span'), box = document.createElement('div'), asked = [];
  drawBackupPlace({pill, box}, {safe: true, chosen: false, missing: false, place: 'Documents', ...status}, usual => asked.push(usual));
  const buttons = [...box.querySelectorAll('button')];
  buttons.forEach(button => button.listeners.click.forEach(fn => fn({})));
  return {pill, box, asked, buttons};
};

test('on this computer\'s own disk: amber, why, and Choose a folder', () => {
  const {pill, box, asked} = draw({safe: false});
  assert.match(pill.className, /tone-warn/);
  assert.match(pill.textContent, /^On this (Mac|PC) only$/);   // the app says PC on Windows
  assert.match(box.textContent, /your backup is lost too.*in Documents/s);
  assert.deepEqual(asked, [false]);
});

test('a safe place keeps the green On and no warning; a chosen one can go back to the usual folder', () => {
  const usual = draw({place: 'iCloud Drive'});
  assert.match(usual.pill.className, /tone-good/);
  assert.equal(usual.box.querySelector('.alert'), null);
  assert.deepEqual(usual.asked, [false]);
  assert.deepEqual(draw({chosen: true, place: 'Stick'}).asked, [false, true]);
});

test('a chosen folder that is not there now is said, also when the usual one is safe', () => {
  for (const safe of [true, false]) {
    const {pill, box, asked} = draw({safe, missing: true});
    assert.equal(pill.textContent, 'Folder not found');
    assert.match(box.textContent, /cannot be used now/);
    assert.equal(/lost too/.test(box.textContent), !safe);
    assert.deepEqual(asked, [false, true]);
  }
});
