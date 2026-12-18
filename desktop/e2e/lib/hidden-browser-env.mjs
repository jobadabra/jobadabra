// Job: wait on state
// The app's environment for its hidden browser under e2e: the fixture host map and the test certificate, nothing else (lib/background-browser.js e2eArguments).
// Why (2026-10-28, #2364): its own file with no app imports. context.mjs is loaded before desktop/shared/ is staged (lib/suite-main.mjs), so it must not import app code;
// background-proof.mjs does (form-judge.js), and importing it from context.mjs killed every apply suite on CI with ERR_MODULE_NOT_FOUND shared/alias-schema.js.
import {hostRules} from './forms.mjs';

/** -> the hidden browser's sandbox flags on this platform: `--no-sandbox` on Linux, where a CI runner (Ubuntu 24.04) may not allow Chromium's sandbox (#2364); none elsewhere. */
export const sandboxArgs = (platform = process.platform) => (platform === 'linux' ? ['--no-sandbox'] : []);

/** -> the env entries that give the hidden browser the fixture host map for the forms server on `port`. */
export const hiddenBrowserEnv = port => ({JOBADABRA_E2E_BACKGROUND_BROWSER_ARGS: JSON.stringify([`--host-resolver-rules=${hostRules(port)}`, '--ignore-certificate-errors', ...sandboxArgs()])});

/**
 * -> the env entries for a suite with no fixture server: the hidden browser resolves no site at all (only this computer's own addresses), so a background fill started without
 * the forms can never reach a real employer. Why (19 Dec 2026, the journey's first local runs): without `browser = true` the hidden browser got no host map and loaded the real
 * recruitee.com home page (GETs only, nothing filled or sent).
 */
export const noSitesEnv = () => ({JOBADABRA_E2E_BACKGROUND_BROWSER_ARGS: JSON.stringify(['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1 , EXCLUDE localhost', ...sandboxArgs()])});
