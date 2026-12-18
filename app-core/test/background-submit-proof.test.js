// Offline DOM checks of the automatic submit evidence before authorization and before the button can be tagged.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {webcrypto} from 'node:crypto';
import {loadJsdom, openPage} from './helpers/page.js';
import {submissionPage} from '../../extension/background-submit.js';

const JSDOM = await loadJsdom();

test('a fresh final form proves readiness only while its required answers and document evidence hold', {skip: !JSDOM}, async t => {
  const window = openPage(JSDOM, '<form><input required name="name" value="Ada"><button type="submit">Send application</button></form>', {url: 'https://jobs.example.test/apply'});
  t.after(() => window.close());
  Object.defineProperty(window, 'crypto', {value: webcrypto});
  window.TextEncoder = TextEncoder;
  const {document} = window, form = document.querySelector('form'), button = document.querySelector('button');
  document.elementFromPoint = () => button;
  const check = window.eval(`(${submissionPage})`);
  const options = {control: 'Send application', mode: 'auto'};
  const inspect = () => check('inspect', options);
  const complete = await inspect();
  assert.equal(complete.requiredComplete, true);
  assert.equal(complete.safe, true);
  assert.equal((await check('inspect', {mode: 'auto'})).seal, complete.seal, 'the same form can be sealed before the judge names the button');
  assert.equal((await check('press', {...options, seal: complete.seal})).ready, true, 'only tags the control');

  const field = document.createElement('input');
  field.required = true;
  field.name = 'citizenship';
  form.prepend(field);
  assert.equal((await inspect()).requiredComplete, false);
  field.value = 'Fictional';
  assert.equal((await check('press', {...options, seal: complete.seal})).ready, false, 'an added field changes the proof even if filled');
  field.remove();

  const host = document.createElement('div');
  form.prepend(host);
  host.attachShadow({mode: 'open'}).innerHTML = '<input required name="citizenship">';
  assert.equal((await inspect()).requiredComplete, false, 'a newly revealed shadow field also prevents a send');
  host.remove();

  const unknown = document.createElement('fieldset');
  unknown.setAttribute('data-jobadabra-unread', 'Citizenship');
  form.prepend(unknown);
  assert.equal((await inspect()).requiredComplete, false, 'unread required evidence cannot be passed as complete');
  unknown.remove();

  const file = document.createElement('input');
  file.type = 'file';
  file.setAttribute('aria-required', 'true');
  file.setAttribute('data-jobadabra-filled', '1');
  form.prepend(file);
  assert.equal((await inspect()).requiredComplete, false, 'an old extension mark does not prove the employer retained a file');
  file.removeAttribute('aria-required');
  file.dataset.jobadabraInputFile = 'fictional.pdf';
  assert.equal((await inspect()).safe, false, 'an attempted attachment that the form no longer shows needs review');
  file.remove();

  const upload = document.createElement('div');
  upload.innerHTML = '<div role="group" aria-required="true" aria-labelledby="cv-title"><label id="cv-title">Resume</label><button type="button">Attach</button><input type="file" hidden></div><input type="file">';
  const [ownInput, otherInput] = upload.querySelectorAll('input');
  const fileList = [new window.File(['fictional'], 'example.pdf')];
  Object.defineProperty(otherInput, 'files', {value: fileList});
  form.prepend(upload);
  assert.equal((await inspect()).requiredComplete, false, 'a file from another slot cannot prove a required upload group');
  Object.defineProperty(ownInput, 'files', {value: fileList});
  assert.equal((await inspect()).requiredComplete, true, 'the required upload group has its own attachment');
  upload.remove();

  const group = document.createElement('div');
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-required', 'true');
  group.innerHTML = '<div role="radio" aria-checked="false">Local</div>';
  form.prepend(group);
  assert.equal((await inspect()).requiredComplete, false);
  group.firstElementChild.setAttribute('aria-checked', 'true');
  assert.equal((await inspect()).requiredComplete, true);
  group.remove();

  document.documentElement.setAttribute('data-jobadabra-letter-pending', '');
  assert.equal((await inspect()).safe, false);
  assert.equal((await check('press', {...options, seal: complete.seal})).ready, false);
  document.documentElement.removeAttribute('data-jobadabra-letter-pending');
  assert.equal((await inspect()).safe, true);
});
