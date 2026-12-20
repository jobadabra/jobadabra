// The port a test app listens on: never the production one, so a test app can't take it from the owner's Jobadabra (owner, 29 Oct 2026).
// Job: wait on state
import crypto from 'node:crypto';
import net from 'node:net';

export const DEFAULT_APP_PORT = 47111;   // the extension's built-in address for the app (extension/flow.js APP)

// The numbers freePort() picks from. Invariant: the system never hands these out by itself (Linux gives 32768 and up, macOS and Windows 49152 and up), so no outgoing connection and no
// `listen(0)` can take one between the pick and the app's bind.
// Why (20 Dec 2026, run 50632369581, apply-8of8 on main): freePort() asked the system for a number, let it go and the app bound it later; something else got 41009 in between, the app never
// heard its hidden browser and two safety steps went red on code that had passed. Same race as run 43607466981 (14 Nov 2026), fixed then for one step only.
export const PORTS = {from: 20000, to: 32767};
const given = new Set();   // this process never gets one number twice, also while the first app has not bound it yet

/** -> whether nothing holds the port now. A number the system keeps for itself (EACCES, Windows) counts as taken; any other error is thrown. */
export async function portIsFree(port) {
  const server = net.createServer();
  try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  } catch (error) {
    if (['EADDRINUSE', 'EACCES'].includes(error.code)) return false;
    throw error;
  }
  await new Promise(resolve => server.close(resolve));
  return true;
}

/** -> a port nothing listens on, for a program started later (the app's JOBADABRA_PORT, a browser's debugging port). It starts at a random number, so two suites on one machine do not walk the same list. */
export async function freePort({start = crypto.randomInt(PORTS.from, PORTS.to + 1), isFree = portIsFree} = {}) {
  const size = PORTS.to - PORTS.from + 1;
  for (let step = 0; step < size; step++) {
    const port = PORTS.from + (start - PORTS.from + step) % size;
    if (given.has(port) || !await isFree(port)) continue;
    given.add(port);
    return port;
  }
  throw new Error(`no free port between ${PORTS.from} and ${PORTS.to}`);
}

/** Right before the app starts: throws when another program took its port since freePort() gave it, so the red says so at once instead of as a silent browser minutes later. */
export async function assertPortFree(port) {
  if (!await portIsFree(Number(port))) throw new Error(`port ${port} was taken by another program before the test app started`);
}

/**
 * Starts `server` listening on a port the OS picks and -> that port. Never the production one (a server that got it is closed and asked again).
 * Invariant: the port is bound the moment it is known, so nothing can take it in between. Use this for a server the test starts itself; freePort() leaves a gap
 * between choosing the number and binding it, and is only for a port handed to another process (the app's JOBADABRA_PORT, a browser's debugging port).
 * Why (4 Nov 2026, run 41859921107): a stand-in app listened on a freePort() number it had chosen earlier (the extension copy was made in between); by then the port
 * was taken, and the extension test died with "listen EADDRINUSE 127.0.0.1:40371" on code its PR did not touch.
 */
export async function listenOnFreePort(server, host = '127.0.0.1') {
  for (;;) {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, host, () => { server.off('error', reject); resolve(); });
    });
    const {port} = server.address();
    if (port !== DEFAULT_APP_PORT) return port;
    await new Promise(resolve => server.close(resolve));
  }
}

/** -> the env entry that gives a launched test app its own port: the suite's, else a free one. */
export async function ownPortEnv(env = {}) {
  return {JOBADABRA_PORT: env.JOBADABRA_PORT || String(await freePort())};
}
