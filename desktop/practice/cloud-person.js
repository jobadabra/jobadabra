// The made-up person of the cloud test (practice/cloud.mjs): the address, the jobs and the environment its app gets. Pure and without Playwright, so the guard can read it (test/guards/safety/cloud-test.test.js).
import path from 'node:path';
import {FORM_PATH, TEST_SITES, formTag, hostRule} from '../lib/cloud-test.js';

export const EMAIL = 'made-up-person@ready-test.invalid';   // the site never mails this one (jobadabra-web shared/ready-test.js TEST_MAIL)
/** The made-up jobs of `install`, all on the catching form of `site`. Pure. */
export const testJobs = (site, install) => Array.from({length: 6}, (_, i) => ({url: `${site}${FORM_PATH}office-${i + 1}-${formTag(install)}`, title: `Office Assistant ${i + 1}`, company: 'Practice Co'}));
/** What the app gets in its environment; every part is one that lib/cloud-test.js asks for. Pure. */
export const testEnv = (name, folder) => ({JOBADABRA_CLOUD_TEST: name, JOBADABRA_E2E: '1', JOBADABRA_USER_DATA: folder, JOBADABRA_BACKUP_DIR: path.join(folder, 'backups'), JOBADABRA_E2E_BACKGROUND_BROWSER_ARGS: JSON.stringify([hostRule(TEST_SITES[name])]),
  JOBADABRA_SITE: TEST_SITES[name], JOBADABRA_SITE_URL: TEST_SITES[name], JOBADABRA_REPORT_URL: `${TEST_SITES[name]}/report/fill-failure`});
