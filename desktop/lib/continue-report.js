// What a restored form reports of its own answers, and the report's route: apart from open-flow.js, so the answer route (server-env.js) can use them without a circle of imports.
// Invariant: only a fixed code leaves, never an answer or how many. Guard: test/unit/main/open-flow.test.js.
import {startAttempt} from './flow-health.js';

/** The store's kind as the report's route: a Notion store is slower by nature, so the site compares like with like (agreed with cp, 21 Dec 2026). */
export const storeRoute = settings => (['sqlite', 'server'].includes(settings?.store) ? settings.store : 'notion');

/** A restored form's fill that only offered answers it had typed before (`count`, lib/kept-forms.js offeredAgain): a failed Continue, "answers-offered". Why (A80b, 21 Dec 2026): six saved survey answers were lost this way at an update and nothing told us.
 * Why-changed: a code of its own, not "answers-lost" (30 Dec 2026): that one is told as "the form started empty", and a form with nine fields filled and one answer offered was reported so. */
export const answersOffered = (route, count, start = startAttempt) => { try { if (count > 0) start('continue', route).end('failed', 'answers-offered'); } catch { /* reporting never breaks applying */ } };
