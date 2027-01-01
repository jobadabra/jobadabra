// Every route the extension can call is answered by our server's stand-in, or listed with why it is not (ready-fill/unanswered-routes.mjs).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import {test} from 'node:test';
import {createStandIn} from '../../../ready-fill/stand-in.mjs';
import {UNANSWERED} from '../../../ready-fill/unanswered-routes.mjs';
import {answeringFor} from '../../../ready-fill/night-answering.mjs';

const root = new URL('../../../../extension/', import.meta.url);
const sources = fs.readdirSync(root, {recursive: true}).filter(file => file.endsWith('.js')).map(file => fs.readFileSync(new URL(file.replaceAll('\\', '/'), root), 'utf8'));
// Every route named in the extension's code (not in its comment lines), a plain string or the end of a template.
const called = [...new Set(sources.flatMap(text => text.split('\n').filter(line => !/^\s*(\/\/|\*)/.test(line)).join('\n').match(/(?<=['"`}])\/extension\/[a-z-]+/g) || []))].sort();

test('a fill on our server answers every route the extension can call, or says why not', async () => {
  const batch = {contact: {}, facts: {}, jobs: []}, unanswered = [];
  const standIn = await createStandIn(batch, {...await answeringFor({batch, site: 'https://site.example', token: 't', fetchImpl: async () => ({ok: false, status: 500})}), log: (what, {route}) => { if (what === 'route not answered') unanswered.push(route); }});
  try {
    assert.ok(called.length > 40 && called.includes('/extension/pick-choice') && called.includes('/extension/log'), `the scan found the routes (${called.length})`);
    for (const route of called) await fetch(`http://127.0.0.1:${standIn.port}${route}`, {method: 'POST', body: '{}'}).then(reply => reply.text());
    assert.deepEqual(unanswered.filter(route => !UNANSWERED[route]), [], 'answer these in the stand-in, or list each in unanswered-routes.mjs with why');
    assert.deepEqual(Object.keys(UNANSWERED).filter(route => !unanswered.includes(route)), [], 'listed as unanswered, yet answered or no longer called: remove it from the list');
  } finally { await standIn.close(); }
});

// Why (CI run 52753552512, Linux): a page browser that outlived the stand-in sent a call on its open connection after close(); the closed server had no address and the throw failed an unrelated test.
test('a call still arriving when the stand-in closes is answered, not a crash', async () => {
  const standIn = await createStandIn({contact: {}, facts: {}, jobs: []}, {log: () => {}, routes: {'/extension/log': () => ({})}});
  const sending = http.request({host: '127.0.0.1', port: standIn.port, method: 'POST', path: '/extension/log'});
  const answered = new Promise((resolve, reject) => { sending.on('response', reply => { reply.resume(); resolve(reply.statusCode); }); sending.on('error', reject); });
  await new Promise(resolve => sending.write('{', resolve));
  await new Promise(resolve => setTimeout(resolve, 100));   // the server has the request's head: close() leaves that connection to finish
  const closed = standIn.close();
  sending.end('}');
  assert.equal(await answered, 200);
  await closed;
});

// Why (31 Dec 2026): two measured forms ran out of time and the log could not say which step took it.
test('each AI ask is in the log by name and seconds, with nothing of what was asked or answered', async () => {
  const lines = [], standIn = await createStandIn({contact: {}, facts: {}, jobs: []}, {answer: async () => ({answers: [{field: 'a', value: 'secret answer'}], usd: 0}), log: (what, row) => lines.push([what, row])});
  try { await (await fetch(`http://127.0.0.1:${standIn.port}/extension/answer`, {method: 'POST', body: JSON.stringify({url: 'https://forms.example/apply', fields: [{field: 'a', label: 'secret question'}]})})).json(); }
  finally { await standIn.close(); }
  const asks = lines.filter(([what]) => what === 'ai ask').map(([, row]) => row);
  assert.deepEqual(asks.map(row => [row.step, typeof row.at, typeof row.s]), [['answers', 'number', 'number']]);
  assert.doesNotMatch(JSON.stringify(lines), /secret/);
});

// Why (31 Dec 2026): a site answered our server with an "Access is temporarily restricted: automated activity" page, and the run reported "no form, 0 fields".
test('a check in front of a page is remembered for that form, until another judgment or the next form', async () => {
  let found = {kind: 'other', botCheck: true};
  const standIn = await createStandIn({contact: {}, facts: {}, jobs: []}, {log: () => {}, pageKind: async () => found});
  const judge = () => fetch(`http://127.0.0.1:${standIn.port}/extension/page-kind`, {method: 'POST', body: JSON.stringify({url: 'https://forms.example/apply'})}).then(reply => reply.json());
  try {
    assert.equal(standIn.checkedOn(), false);
    await judge(); assert.equal(standIn.checkedOn(), true);
    found = {kind: 'form', botCheck: true}; await judge();
    assert.equal(standIn.checkedOn(), false, 'a check that stands on the form itself is not one in front of it');
    found = {kind: 'other', botCheck: true}; await judge(); standIn.reset('https://forms.example/next');
    assert.equal(standIn.checkedOn(), false);
  } finally { await standIn.close(); }
});
