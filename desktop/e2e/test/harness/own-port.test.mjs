// A launched test app always has its own port, never the production one (owner, 29 Oct 2026: a test app held 47111 for 27 h).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import http from 'node:http';
import {DEFAULT_APP_PORT, PORTS, assertPortFree, freePort, listenOnFreePort, ownPortEnv, portIsFree} from '../../lib/own-port.mjs';

// Guard: safety — a stand-in app that listens through the helper never holds the production port 47111, and its port is held by the server the moment the helper returns
// (a number chosen first and bound later was taken by another process in run 41859921107).
test('listenOnFreePort: the server holds the port it returns, which is not 47111', async () => {
  const servers = [];
  try {
    for (let tries = 0; tries < 5; tries++) {
      const server = http.createServer();
      servers.push(server);
      const port = await listenOnFreePort(server);
      assert.equal(server.address().port, port);
      assert.equal(server.listening, true);
      assert.notEqual(port, DEFAULT_APP_PORT);
    }
    assert.equal(new Set(servers.map(server => server.address().port)).size, servers.length, 'five servers, five different ports: none was handed out twice');
  } finally { await Promise.all(servers.map(server => new Promise(resolve => server.close(resolve)))); }
});

test('a test app with no port named gets a free one that is not 47111; a named port is kept', async () => {
  for (let tries = 0; tries < 20; tries++) {
    const {JOBADABRA_PORT} = await ownPortEnv({});
    assert.match(JOBADABRA_PORT, /^\d+$/);
    assert.notEqual(Number(JOBADABRA_PORT), DEFAULT_APP_PORT);
  }
  assert.deepEqual(await ownPortEnv({JOBADABRA_PORT: '48123'}), {JOBADABRA_PORT: '48123'});
  assert.notEqual(await freePort(), DEFAULT_APP_PORT);
});

// Guard: release — run 50632369581 (main, 20 Dec 2026): freePort() gave the app 41009, a number the system hands out by itself; something else got it before the app bound it, the app never heard
// its hidden browser, and two safety steps went red on unchanged code. A number from 20000-32767 is never handed out by the system (Linux 32768+, macOS and Windows 49152+).
test('freePort never picks a number the system hands out by itself, and none twice', async () => {
  const picked = [];
  for (let tries = 0; tries < 200; tries++) picked.push(await freePort({isFree: async () => true}));
  assert.ok(picked.every(port => port >= PORTS.from && port <= PORTS.to), `outside ${PORTS.from}-${PORTS.to}: ${picked.filter(port => port < PORTS.from || port > PORTS.to)}`);
  assert.ok(PORTS.to < 32768 && PORTS.from > 1024, 'below every system\'s own range, above the reserved ports');
  assert.equal(new Set(picked).size, picked.length);
  assert.ok(new Set(picked.map(port => port >> 10)).size > 3, 'starts at a random number, not from the same end each time');
});

test('freePort skips a port another program holds, goes round the end of the range, and says when nothing is left', async () => {
  const start = await freePort(), holder = http.createServer();
  const next = start === PORTS.to ? PORTS.from : start + 1;
  await new Promise((resolve, reject) => { holder.once('error', reject); holder.listen(next, '127.0.0.1', resolve); });
  try {
    assert.equal(await portIsFree(next), false);
    await assert.rejects(() => assertPortFree(next), new RegExp(`port ${next} was taken by another program before the test app started`));
    const got = await freePort({start: next});
    assert.notEqual(got, next);
    assert.equal(await portIsFree(got), true);
    await assertPortFree(got);
  } finally { await new Promise(resolve => holder.close(resolve)); }
  const round = await freePort({start: PORTS.to, isFree: async port => port !== PORTS.to});
  assert.ok(round >= PORTS.from && round < PORTS.from + 1000, `after the last number comes the first, not ${round}`);
  await assert.rejects(() => freePort({isFree: async () => false}), /no free port between/);
});
