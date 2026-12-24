// Final action uses the server's exact control and the same local value seal; missing/changed/unsafe forms are never tagged for the press, and the page's own world never clicks.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {submissionPage} from '../../extension/background-submit.js';

const missing = [];   // what the page reader (extension/page/asked-fields.js) says is still open on the fake page
globalThis.__jobadabraAsked = {open: () => missing, unproven: () => []};

test('final click requires one visible named control, valid fields, unchanged seal and no password/unfinished draft', async () => {
  let clicks = 0;
  const field = {tagName: 'INPUT', type: 'text', name: 'first', id: 'first', value: 'Fictional', required: true, disabled: false, checked: false, getClientRects: () => [1], checkValidity: () => true};
  const button = {tagName: 'BUTTON', textContent: 'Send application', disabled: false, getClientRects: () => [1], getBoundingClientRect: () => ({left: 0, top: 0, width: 20, height: 20}), contains: el => el === button, click: () => { clicks++; }};
  globalThis.location = {href: 'https://jobs.example.test/app'};
  globalThis.getComputedStyle = () => ({visibility: 'visible', display: 'block'});
  globalThis.document = {querySelectorAll: query => query.startsWith('button') ? [button] : query.startsWith('input') ? [field] : [], elementFromPoint: () => button, documentElement: {dataset: {}}, title: 'Apply', body: {innerText: 'Apply Send application'}};
  const proof = await submissionPage('inspect', {control: 'Send application'});
  assert.equal(proof.factsOnly, false, 'a site-preselected value with no saved-fact evidence is unknown');
  field.getAttribute = name => name === 'data-jobadabra-grounding' ? 'known' : null;
  assert.equal((await submissionPage('inspect', {control: 'Send application'})).factsOnly, true);
  assert.equal(proof.requiredComplete, true);
  assert.equal(proof.safe, true);
  // Why (10 Nov 2026, owner: "Fix it now (Recommended)"): the page's own world has no press floor, so it never clicks: it tags the one button for automaticPress (automatic-press.test.js).
  const tags = [];
  button.setAttribute = (name, value) => tags.push([name, value]);
  const readied = await submissionPage('press', {control: 'Send application', seal: proof.seal});
  assert.equal(readied.ready, true);
  assert.deepEqual(tags, [['data-jobadabra-press', readied.token]]);
  assert.equal(clicks, 0, 'the page world never clicks: the floor lives in the extension\'s world');
  // A299 (seen live 24 Dec 2026): a ready form was handed back with requiredComplete:false and nothing said which of its clauses it was.
  assert.deepEqual(proof.incomplete, []);
  field.value = 'Changed';
  assert.equal((await submissionPage('press', {control: 'Send application', seal: proof.seal})).ready, false);
  assert.equal(tags.length, 1, 'a changed form is never tagged');
  field.type = 'password';
  assert.equal((await submissionPage('inspect', {control: 'Send application'})).safe, false);
  field.type = 'text'; field.checkValidity = () => false;
  assert.equal((await submissionPage('inspect', {control: 'Send application'})).requiredComplete, false);
  field.checkValidity = () => true;
  assert.equal((await submissionPage('inspect', {control: 'Send application'})).requiredComplete, true);
  // Why (13 Dec 2026, owner: "Yes, in the same PR"): the send check is stricter: a question the page reader knows is empty, or no reader at all, is never complete.
  missing.push('Are you allowed to work here?');
  assert.equal((await submissionPage('inspect', {control: 'Send application'})).requiredComplete, false, 'an open starred question stops the send');
  assert.deepEqual((await submissionPage('inspect', {control: 'Send application'})).incomplete, ['starred_empty'], 'A299: the clause is named, never the question');
  missing.length = 0;
  field.value = ''; field.getAttribute = name => ({role: 'combobox', 'aria-expanded': 'true'})[name] ?? null; field.matches = selector => selector === 'input';
  assert.deepEqual((await submissionPage('inspect', {control: 'Send application'})).incomplete, ['required_empty:combobox_open'], 'A299: a required menu left open says so');
  delete field.matches; field.value = 'Changed'; field.getAttribute = name => name === 'data-jobadabra-grounding' ? 'known' : null;
  missing.length = 0;
  const reader = globalThis.__jobadabraAsked;
  delete globalThis.__jobadabraAsked;
  assert.equal((await submissionPage('inspect', {control: 'Send application'})).requiredComplete, false, 'no reader on the page, no proof');
  globalThis.__jobadabraAsked = reader;
  assert.equal(clicks, 0);
});

// Why (owner, 14 Dec 2026 "Send it (Recommended)" and 21 Dec 2026 "Yes, Ready to send (Recommended)"): one finished answer the AI wrote stopped every form it was in: Full automation sent none of its first 3, and a
// Background form with nothing left to fill came back as unfinished.
test('an answer the AI wrote goes with a Full automation send; a Background form is ready with a finished one on its last page; an unfinished one waits for the person', async () => {
  const button = {tagName: 'BUTTON', textContent: 'Send application', disabled: false, getClientRects: () => [1], getBoundingClientRect: () => ({left: 0, top: 0, width: 20, height: 20}), contains: el => el === button, setAttribute: () => {}};
  const why = {tagName: 'TEXTAREA', type: 'textarea', name: 'why', id: 'why', value: 'I like this work.', disabled: false, getClientRects: () => [1], checkValidity: () => true, getAttribute: () => null};
  let kind = 'draft';
  const drafts = query => (query === '[data-jobadabra-draft]' || query === `[data-jobadabra-draft=${kind}]` ? [why] : []);
  globalThis.location = {href: 'https://jobs.example.test/app'};
  globalThis.getComputedStyle = () => ({visibility: 'visible', display: 'block'});
  globalThis.document = {querySelectorAll: query => (query.startsWith('button') ? [button] : query.startsWith('input') ? [why] : drafts(query)), elementFromPoint: () => button, documentElement: {dataset: {}}, title: 'Apply', body: {innerText: 'Apply'}};
  const look = mode => submissionPage('inspect', {control: 'Send application', mode});
  const sent = await look('auto');
  assert.equal(sent.safe, true);
  assert.equal((await submissionPage('press', {control: 'Send application', seal: sent.seal, mode: 'auto'})).ready, true);
  const last = step => submissionPage('inspect', {control: 'Send application', mode: 'fill', step});
  assert.deepEqual([(await last('final')).safe, (await last('final')).held], [true, []], 'Background: ready to send, where the person reads it and presses Submit');
  assert.deepEqual([(await last('middle')).safe, (await last('middle')).held], [false, ['unread_draft']], 'on an earlier page nobody could read it from the last one');
  assert.equal((await look('fill')).safe, false, 'a page whose step nobody named is not the last one');
  assert.equal((await look(undefined)).safe, false, 'an unknown mode is never an automatic send');
  kind = 'outline';
  assert.equal((await look('auto')).safe, false, 'an unfinished answer is the person\'s');
  assert.deepEqual([(await last('final')).safe, (await last('final')).held], [false, ['unread_draft']], 'in Background too');
});

// Found by the Full automation e2e (28 Oct 2026): extension/page/upload.js marks the input it filled as dataset.jobadabraInputFile (attribute data-jobadabra-input-file) and only the slot with
// data-jobadabra-file, so a check that read the second attribute on the input itself called every attached CV "not a saved fact" and handed every application over.
test('a CV the extension attached is a saved fact, by the input mark upload.js writes', async () => {
  const button = {tagName: 'BUTTON', textContent: 'Send application', disabled: false, getClientRects: () => [1], getBoundingClientRect: () => ({left: 0, top: 0, width: 20, height: 20}), contains: el => el === button, click: () => {}};
  const file = {tagName: 'INPUT', type: 'file', name: 'resume', id: 'resume', value: '', required: true, disabled: false, checked: false, files: [{name: 'cv.pdf', size: 3, lastModified: 1}],
    dataset: {jobadabraInputFile: 'cv.pdf'}, getClientRects: () => [1], checkValidity: () => true, getAttribute: () => null, closest: () => null};
  globalThis.location = {href: 'https://jobs.example.test/app'};
  globalThis.getComputedStyle = () => ({visibility: 'visible', display: 'block'});
  globalThis.document = {querySelectorAll: query => query.startsWith('button') ? [button] : query.startsWith('input') ? [file] : [], elementFromPoint: () => button, documentElement: {dataset: {}}, title: 'Apply', body: {innerText: 'Apply'}};
  assert.equal((await submissionPage('inspect', {control: 'Send application'})).factsOnly, true, 'the input carries upload.js\'s mark for this very file');
  file.dataset = {jobadabraInputFile: 'other.pdf'};
  assert.equal((await submissionPage('inspect', {control: 'Send application'})).factsOnly, false, 'a file the extension did not attach is the person\'s or the page\'s: not a saved fact');
  file.dataset = {};
  assert.equal((await submissionPage('inspect', {control: 'Send application'})).factsOnly, false, 'no mark, no fact');
});
