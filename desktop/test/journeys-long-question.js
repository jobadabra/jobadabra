// The journey of a long question (A114): the form reports it, the person presses "Use" in the app, and the page's own writer takes the answer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {test} from 'node:test';
import * as review from '../lib/review.js';

const code = fs.readFileSync(new URL('../../extension/page/propose.js', import.meta.url), 'utf8');
const LONG = 'Tell us about a system you ran in production that failed in a way you did not expect, what you saw first, how you found the cause, and what you changed afterwards?';

test('journey: a long question is reported, shown whole, and "Use" fills it on the page', async () => {
  const input = {isConnected: true, type: 'text', value: '', dataset: {}, getAttribute: () => null, hasAttribute: () => false, closest: () => null};
  const window = {
    __jobadabraRequired: {clean: value => value.trim()}, __jobadabraReadBack: {answered: el => !!el.value},
    __jobadabraDescribeForm: async () => [{field: 'q', label: LONG}],
    __jobadabraExtensionFill: async ([{value}]) => { input.value = value; return {filled: 1}; },
  };
  vm.runInNewContext(code, {window, document: {documentElement: {className: ''}, getElementById: () => input, querySelector: () => null}});
  const sessions = [{id: 'journey-long', url: 'https://jobs.example.test/long', title: 't', company: 'c', live: true}];
  const panel = {session: 'journey-long', url: sessions[0].url, total: 1, left: 1, pending: [LONG]};
  review.report(sessions, panel);
  const [asked] = review.allStates().find(state => state.id === 'journey-long').pending;
  assert.equal(asked, LONG.slice(0, 120), 'the key stays 120 characters');
  review.queueFill('journey-long', asked, 'an answer');
  const sent = review.report(sessions, panel).commands[0].fill;
  assert.equal(sent.label, LONG);
  assert.equal((await window.__jobadabraFillOne(sent.label, sent.value)).ok, true);
  assert.equal(input.value, 'an answer');
});
