// Which installs may use Full automation in the cloud at all, and which may send it an application (cloud browser runner cs 4/4): a real install of the person's own (not the twin, the demo, a test, CI or a smoke run) with Always on
// (on our servers or the person's own GitHub, as Apply readiness: lib/job-actions-handlers.js). A leaf: the quit dialog and the hand-over both ask it. Guard: test/unit/main/cloud-quit.test.js.
import {state as hostedSearch} from './hosted-search.js';
import {cloudYes} from './cloud-consent.js';
import {cloudTest} from './cloud-test.js';
import {isTwin} from './twin.js';

const NOT_HERE = ['JOBADABRA_DEMO', 'JOBADABRA_E2E', 'JOBADABRA_SMOKE', 'CI'];

/** A real install of the person's own: not the twin, the demo, a test, CI or a smoke run. The cloud test (lib/cloud-test.js: a made-up person, our own form only) counts as one. */
export const realInstall = () => !!cloudTest() || (!isTwin() && !NOT_HERE.some(name => process.env[name]));
/** Always on on a real install: the cloud may take its Full automation items. */
export const cloudOn = storage => realInstall() && (!!storage.settings().cloud?.repo || !!hostedSearch(storage).on);
// Why (13 Dec 2026): every install with Always on posted its CV, letter, answers and profile to our servers when the computer went away, and nobody had been asked. The person's own GitHub is their own accounts: never to us, also with a yes.
/** Whether an application (CV, letter, answers, profile, the person's own key) may go to our servers: Always on on OUR servers, and the person's stored yes (lib/cloud-consent.js). */
export const maySendApplications = storage => cloudOn(storage) && !storage.settings().cloud?.repo && cloudYes(storage);

