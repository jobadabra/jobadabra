// What a restored form reports of its own answers, and the report's route: apart from open-flow.js, so the answer route (server-env.js) can use them without a circle of imports.
// Invariant: only a fixed code leaves, never an answer or how many. Guard: test/unit/main/open-flow.test.js.
import {startAttempt} from './flow-health.js';

/** The store's kind as the report's route: a Notion store is slower by nature, so the site compares like with like (agreed with cp, 21 Dec 2026). */
export const storeRoute = settings => (settings?.store === 'sqlite' ? 'sqlite' : 'notion');

/** A restored form's fill that only offered answers it had typed before (`count`, lib/kept-forms.js offeredAgain): a failed Continue, "answers-lost". Why (A80b, 21 Dec 2026): six saved survey answers were lost this way at an update and nothing told us. */
export const answersOffered = (route, count, start = startAttempt) => { try { if (count > 0) start('continue', route).end('failed', 'answers-lost'); } catch { /* reporting never breaks applying */ } };
