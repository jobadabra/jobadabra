// Journey scenario (loaded by unit/main/journeys.test.js): several forms ask for their kits while the job list is slow, and a form check's question still reaches the app.
// Why (18 + 20 Dec 2026, owner's app.log): each kit ask of a form not in the kept list waited for a whole job-list read (38-107 s). Chrome gives the extension 6 connections to the app;
// the kit asks held them, the check's page-kind ask got no answer in its 40 s, and the job said "Couldn't read".
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import * as server from '../lib/server.js';
import {handleExtension} from '../shared/app-core/extension.js';
import {strictSetSecret} from './strict-set-secret.js';

const CHROME_CONNECTIONS = 6;   // per host over HTTP/1.1

test('scenario: six forms ask for kits while the job list is being read: the form check\'s page question is still answered (Elastic, 18 Dec 2026)', {timeout: 30000}, async () => {
  const kept = {at: '2026-12-18T10:00:00Z', workspace: '', result: {jobs: [{url: 'https://jobs.example.com/acme/7', title: 'SRE', company: 'Acme', status: 'saved'}]}};
  const storage = {settings: () => ({}), secret: () => 't', setSecret: strictSetSecret(), path: (...parts) => path.join(os.tmpdir(), ...parts),
    readText: name => { if (name === 'view-cache/jobs.json') return JSON.stringify(kept); throw new Error('not kept'); }, writeText: () => {}};
  let listRead = () => {};
  const slowList = new Promise(resolve => { listRead = () => resolve({jobs: []}); });   // the whole list: not read before the test ends
  const env = Object.assign(Object.create(server.localEnv(storage, undefined, {readJobs: () => slowList, matchOf: async () => null})), {store: {findJob: async () => null, kit: async () => null}, EXTENSION_TOKEN: 'stand-in-token'});   // on top, not spread: its profile and answers are read only when asked for
  const app = http.createServer(async (req, res) => {
    if (req.url.startsWith('/extension/page-kind')) { res.end('posting'); return; }
    const answer = await handleExtension(new Request(`http://app.example${req.url}`, {headers: {Authorization: 'Bearer stand-in-token'}}), env);
    res.writeHead(answer.status); res.end(await answer.text());
  });
  await new Promise(resolve => { app.listen(0, '127.0.0.1', resolve); });
  const agent = new http.Agent({keepAlive: true, maxSockets: CHROME_CONNECTIONS});
  const ask = route => new Promise((resolve, reject) => { http.get({host: '127.0.0.1', port: app.address().port, path: route, agent}, res => { let body = ''; res.on('data', part => { body += part; }); res.on('end', () => resolve({status: res.statusCode, body})); }).on('error', reject); });
  let cap;
  try {
    const kits = Array.from({length: CHROME_CONNECTIONS}, (_, i) => ask(`/extension/kit?url=${encodeURIComponent(`https://forms.example.com/${i}`)}`));
    const kind = await Promise.race([ask('/extension/page-kind'), new Promise(resolve => { cap = setTimeout(() => resolve({status: 0, body: 'no answer: the kit asks hold every connection'}), 5000); })]);
    assert.deepEqual(kind, {status: 200, body: 'posting'});
    assert.deepEqual((await Promise.all(kits)).map(kit => kit.status), Array(CHROME_CONNECTIONS).fill(404), 'a form with no tracked job is told so');
  } finally { clearTimeout(cap); listRead(); agent.destroy(); app.closeAllConnections(); await new Promise(resolve => { app.close(resolve); }); }
});
