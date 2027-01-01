// Owns: networkUp(), whether this computer can reach the internet now, asked before a scheduled search (lib/schedule.js). Names are looked up, nothing is requested; siteAnswers() asks our site once, for the search caught up at start.
// Why not Electron's net.isOnline(): it only says a network interface is up, not that a name resolves, and the searches that ended after 2 s failed on the name.
// Guarded by: test/unit/main/schedule-offline.test.js.
import dns from 'node:dns/promises';
import {awakeNow} from './awake.js';
import {SITE} from './cloud-test.js';

const HOSTS = [new URL(SITE).hostname, 'boards-api.greenhouse.io'];   // our site, and an employer site every search reads: one of them is enough

/**
 * True when our site, or else that employer site, answers one small request (HEAD of its home page, any HTTP status) within `ms`. Nothing about the person is sent. Always true in a test run.
 * Why (A306, 24 Dec 2026, coordinator 27): networkUp said yes from the resolver's cache while the profile, focus and Notion reads all said "fetch failed".
 */
export async function siteAnswers({request = fetch, ms = 5000, env = process.env} = {}) {
  if (env.JOBADABRA_E2E) return true;
  const ask = url => request(url, {method: 'HEAD', signal: AbortSignal.timeout(ms), redirect: 'manual'});   // either one: our site being down must not stop a person's searches
  try { await Promise.any([SITE, `https://${HOSTS[1]}/`].map(ask)); return true; } catch { return false; }
}
/** True when one of the hosts resolves within `ms`. Always true in a test run (its sites are local). */
export async function networkUp({lookup = dns.lookup, ms = 5000, env = process.env} = {}) {
  if (env.JOBADABRA_E2E) return true;
  let timer;
  const late = new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error('no answer')), ms); });
  try { await Promise.any(HOSTS.map(host => Promise.race([lookup(host), late]))); return true; } catch { return false; } finally { clearTimeout(timer); }
}

const LOOK_MS = 30_000, AT_MOST_MS = 30 * 60_000;
/** Resolves once the computer can reach the internet, after half an hour awake at the latest, or as soon as `stop()` says so. */
export async function networkAgain(stop = () => false, {up = networkUp, wait = ms => new Promise(done => setTimeout(done, ms)), clock = awakeNow} = {}) {
  const began = clock();
  while (!stop() && clock() - began < AT_MOST_MS && !(await up())) await wait(LOOK_MS);
}
