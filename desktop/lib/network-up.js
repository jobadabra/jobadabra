// Owns: networkUp(), whether this computer can reach the internet now, asked before a scheduled search (lib/schedule.js). Names are looked up, nothing is requested.
// Why not Electron's net.isOnline(): it only says a network interface is up, not that a name resolves, and the searches that ended after 2 s failed on the name.
// Guarded by: test/unit/main/schedule-offline.test.js.
import dns from 'node:dns/promises';
import {SITE} from './cloud-test.js';

const HOSTS = [new URL(SITE).hostname, 'boards-api.greenhouse.io'];   // our site, and an employer site every search reads: one of them is enough

/** True when one of the hosts resolves within `ms`. Always true in a test run (its sites are local). */
export async function networkUp({lookup = dns.lookup, ms = 5000, env = process.env} = {}) {
  if (env.JOBADABRA_E2E) return true;
  let timer;
  const late = new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error('no answer')), ms); });
  try { await Promise.any(HOSTS.map(host => Promise.race([lookup(host), late]))); return true; } catch { return false; } finally { clearTimeout(timer); }
}
