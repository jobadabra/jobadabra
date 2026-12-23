// The held form's calls to our site (lib/ready-site.js heldForm, heldSocket) over a real WebSocket to a stand-in server on this computer: the key goes in a header, and nothing is asked while the feature is off.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import http from 'node:http';
import {once} from 'node:events';
import {test} from 'node:test';
import {heldForm, heldSocket} from '../../../lib/ready-site.js';

const storage = {secret: name => (name === 'ANTHROPIC_API_KEY' ? 'JPF1.abc123.sig' : ''), settings: () => ({}), saveSettings() {}};
const on = work => async t => { process.env.JOBADABRA_HELD_FORMS = '1'; try { await work(t); } finally { delete process.env.JOBADABRA_HELD_FORMS; } };

test('off, no request leaves and no connection opens', async () => {
  let asked = 0;
  const got = await heldForm(storage, 'a', {fetcher: async () => { asked += 1; }});
  assert.deepEqual([got.form.held, asked], [false, 0]);
  await assert.rejects(heldSocket(storage, 'a', {message() {}, closed() {}}, {WebSocketClass: class { constructor() { asked += 1; } }}));
  assert.equal(asked, 0);
});

test('a site that does not know held forms holds none; any other failure is a connection to try again', on(async () => {
  const answer = status => heldForm(storage, 'a', {fetcher: async () => new Response('{}', {status})});
  assert.deepEqual((await answer(404)).form, {held: false, ended: 'not_held'});
  assert.deepEqual([(await answer(503)).ok, (await answer(401)).ok], [false, false]);
}));

test('the live view opens with the key in a header, speaks both ways and tells its end once', on(async t => {
  const server = http.createServer(), heard = [], got = [];
  t.after(() => server.close());
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  let asked = null, ends = 0;
  // The smallest WebSocket server: the handshake, one short masked message in, one short message out, then it hangs up.
  server.on('upgrade', (request, wire) => {
    asked = request;
    wire.on('error', () => {});
    wire.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash('sha1').update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')}\r\n\r\n`);
    wire.once('data', frame => {
      const size = frame[1] & 127, mask = frame.subarray(2, 6);
      heard.push(JSON.parse(Buffer.from(frame.subarray(6, 6 + size).map((byte, i) => byte ^ mask[i % 4])).toString()));
      const answer = Buffer.from(JSON.stringify({kind: 'press', state: 'asking'}));
      wire.end(Buffer.concat([Buffer.from([0x81, answer.length]), answer, Buffer.from([0x88, 0])]));
    });
  });
  const Local = class extends WebSocket { constructor(url, options) { const {pathname, search} = new URL(url); super(`ws://127.0.0.1:${server.address().port}${pathname}${search}`, options); } };
  let over; const end = new Promise(done => { over = done; });
  const socket = await heldSocket(storage, 'job 1', {message: given => got.push(given), closed: () => { ends += 1; over(); }}, {WebSocketClass: Local});
  socket.send({t: 'send'});
  await end;
  assert.deepEqual([asked.url, asked.headers['x-api-key']], ['/api/ready/live?job=job%201', 'JPF1.abc123.sig']);
  assert.deepEqual([heard, got, ends], [[{t: 'send'}], [{kind: 'press', state: 'asking'}], 1]);
}));
