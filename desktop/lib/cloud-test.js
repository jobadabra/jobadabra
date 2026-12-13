// The first real test of scheduled runs on our servers, the app's side: one flag that points a practice app at the test copy of the site (or the real one) and lets it hand over our own catching form only.
// Owner, 13 Dec 2026 (relayed by the coordinator): "Test copy, then one install". Started only by practice/cloud.mjs (`npm run practice:cloud`); the site's half is jobadabra-web shared/ready-test.js.
// Invariants: it counts only in a run from source, in test mode (JOBADABRA_E2E: secrets in a file, never the Keychain, lib/keychain.js), on its own folder in the temp folder, with a hidden browser that can reach no host but that site;
// one of these missing = no test, and the run is a test run whose every site address leads nowhere (NOWHERE). A person's app has none of them, so nothing changes there. Guard: test/guards/safety/cloud-test.test.js.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const SITE = 'https://www.jobadabra.top';
export const TEST_FOLDER = 'jobadabra-cloud-test', FORM_PATH = '/api/ready/form/';
export const TEST_SITES = Object.freeze({staging: 'https://www-staging.jobpilotto.workers.dev', real: SITE});
/** The hidden browser's one host rule in this test: every name fails to resolve but the site's and this computer's own address, where the extension asks the app for its next form.
 *  Why (13 Dec 2026, first staging run): without 127.0.0.1 the extension never reached the app, so every read waited 150 s and ended as "Couldn't read". The practice app excludes it too (practice/server.js). */
export const hostRule = site => `--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE ${new URL(site).host} , EXCLUDE 127.0.0.1`;

/** Is `folder` this test's own one: directly in the temp folder, a folder and not a link to another? */
function ownFolder(folder, tmp) {
  try { return path.resolve(folder) === path.join(path.resolve(tmp), TEST_FOLDER) && fs.lstatSync(folder).isDirectory(); } catch { return false; }
}

/** -> {name, site} of the test this run is, or null: any other run, and a flag whose conditions are not all met. Never throws. */
export function cloudTest(env = process.env, {tmp = os.tmpdir(), here = import.meta.dirname} = {}) {
  const name = env.JOBADABRA_CLOUD_TEST || '';
  if (!Object.hasOwn(TEST_SITES, name) || here.includes('app.asar') || env.CI || env.JOBADABRA_E2E !== '1' || env.JOBADABRA_TWIN || env.JOBADABRA_DEMO || !ownFolder(env.JOBADABRA_USER_DATA || '', tmp)) return null;
  const site = TEST_SITES[name];
  return env.JOBADABRA_E2E_BACKGROUND_BROWSER_ARGS === JSON.stringify([hostRule(site)]) ? {name, site} : null;
}

/** Nothing listens here: where a test run goes that asked for this test and did not get it (`offline`, or a condition not met). */
export const NOWHERE = 'http://127.0.0.1:9';
/** The site this run talks to: the test's, nowhere for a test run whose flag does not count, else the real one. */
export const siteBase = (env = process.env) => cloudTest(env)?.site || (env.JOBADABRA_CLOUD_TEST && env.JOBADABRA_E2E === '1' ? NOWHERE : SITE);

/** The end of every form address of one install: the site answers at no other (jobadabra-web shared/ready-test.js formTag makes the same), so a stranger cannot find the form. Pure. */
export const formTag = install => crypto.createHash('sha256').update(`ready-test-form:${install}`).digest('hex').slice(0, 32);

/** Pure: is `url` a page of our own catching form on `site`? */
export function isCatchingForm(url, site) {
  try {
    const at = new URL(String(url));
    return at.origin === new URL(site).origin && !at.username && !at.password && !at.search && !at.hash && at.pathname.startsWith(FORM_PATH) && /^[\w-]{1,64}$/.test(at.pathname.slice(FORM_PATH.length));
  } catch { return false; }
}

/** Asked right before anything goes to the site (lib/hosted-search.js call): why this test may not send `body`, or ''. A body that names jobs passes only when every one is our catching form. '' in every other run. */
export function handOverRefusal(body, test = cloudTest()) {
  if (!test || !body || body.jobs === undefined) return '';
  return Array.isArray(body.jobs) && body.jobs.every(job => isCatchingForm(job?.url, test.site)) ? '' : 'This test may only send our own test form.';
}
