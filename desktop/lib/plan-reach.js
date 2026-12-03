// Why an install did not finish, in facts the app checks itself (owner, 3 Dec 2026: "Make it as easy as possible"): offline, or the installer's own site unreachable (a firewall, proxy or company setting), else plain "failed". Never the installer's text.
import {INSTALL_SITE as SITE} from '../renderer/ai-plan-guide.js';   // the one list of installer hosts, shared with the card's sentence

export {SITE};

/** Electron's own network (it follows the system proxy, as the installers do); null outside Electron (tests, scripts). */
async function electronNet() {
  // Only inside Electron: in plain Node, importing the electron package downloads its binary (Electron 44), which turned the Windows CI's skipped app tests on (#4487).
  if (!process.versions.electron) return null;
  try { const {net} = await import('electron'); return net?.fetch ? net : null; } catch { return null; }   // Why: plain Node has no Electron network; the reason then stays "failed"
}

/**
 * which ('claude' | 'openai' | 'git') -> 'offline' | 'blocked' | 'failed'. One look, at most ~5 s: the computer's network state, then one HEAD request to the installer's site.
 * net: a test's stand-in {isOnline(), fetch(url, options)}; without one (plain Node) the answer is 'failed'.
 */
export async function whyFailed(which, {net} = {}) {
  const network = net || await electronNet();
  if (!network || !SITE[which]) return 'failed';
  if (network.isOnline && !network.isOnline()) return 'offline';
  try {
    // Redirects followed (Gitar on #4487): Electron's fetch rejects a redirect it was told not to follow, and a site that redirects did answer.
    await network.fetch(`https://${SITE[which]}/`, {method: 'HEAD', signal: AbortSignal.timeout(5000)});
    return 'failed';   // the site answered (any status): the network is fine, the installer itself failed
  } catch {
    return 'blocked';   // online, but the installer's site did not answer
  }
}
