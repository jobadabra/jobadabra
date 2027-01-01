// Turning Always on on asks about the person's data first when the app says so, and a no leaves it off without an error (renderer/cloud-consent-ask.js).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {consentLine, turnOnAsked} from '../../../renderer/cloud-consent-ask.js';

const rig = said => { const calls = []; return {calls, seams: {ask: async () => said, pilot: {hostedOn: async given => { calls.push(given); return given.agreed ? {ok: true} : {ok: false, needsConsent: 1}; }}}}; };

test('yes turns it on with the version agreed to; no turns nothing on', async () => {
  const yes = rig(true), no = rig(false);
  assert.deepEqual(await turnOnAsked({email: 'a@example.test'}, yes.seams), {ok: true});
  assert.deepEqual(yes.calls, [{email: 'a@example.test'}, {email: 'a@example.test', agreed: 1}]);
  assert.deepEqual(await turnOnAsked({}, no.seams), {ok: false, cancelled: true});
  assert.equal(no.calls.length, 1);
});

test('once it is turned on and confirmed, and only then, the question about the copy follows', async () => {
  const followed = [];
  const then = async (on, given) => { followed.push([on, given.pressed]); };
  await turnOnAsked({}, {...rig(true).seams, then});
  await turnOnAsked({}, {...rig(false).seams, then});
  assert.deepEqual(followed, [[true, true]]);
});

test('no button turns Always on on around the question', () => {
  for (const file of ['pages/hosted.js', 'pages/hosted-moment.js', 'pages/focus-suggestions.js'])
    assert.doesNotMatch(fs.readFileSync(new URL(`../../../renderer/${file}`, import.meta.url), 'utf8'), /pilot\.hostedOn/, file);
});

test('a no our servers have not confirmed: the row says so and that the app keeps asking, also while they cannot be reached', () => {
  const view = consentLine(true, {open: false, agreed: false, answered: true, owed: true});
  assert.match(view.line, /have not confirmed the deletion yet, so an application they already have may still be sent\. Jobadabra keeps asking/);
  assert.equal(consentLine(true, {open: false, agreed: false, owed: false}), null);
});

test('the 7 more days are agreed to only when the question said them: the light offer, which shows no question, never does', async () => {
  const turn = async said => { const calls = [], heard = []; await turnOnAsked({}, {ask: async given => { heard.push(given); return said; }, pilot: {hostedOn: async given => { calls.push(given); return given.agreed ? {ok: true} : {ok: false, needsConsent: 1, copy: true}; }}}); return {last: calls.at(-1), heard}; };
  assert.deepEqual(await turn('copy'), {last: {agreed: 1, agreedCopy: true}, heard: [{copy: true}]});
  assert.deepEqual((await turn(true)).last, {agreed: 1});
});

test('applications with the computer off are promised for one day, and only where our servers take them', () => {
  const line = refused => consentLine(true, {open: true, agreed: true, refused}).line;
  assert.match(line(''), /^Your Apply schedules also run with your computer off, for up to one day\.$/);
  for (const refused of ['named', 'pro', 'unknown']) assert.doesNotMatch(line(refused), /one day/, refused);
  assert.match(line('named'), /^With the computer off: not available now\. While Jobadabra is open, they run on this (Mac|PC)\.$/);
  for (const refused of ['', 'named']) assert.equal(consentLine(true, {open: true, agreed: true, refused}).button, '', 'after a yes no button offers the opposite');
  assert.equal(consentLine(true, {open: true, agreed: false}).button, 'Run them with my computer off');
});
