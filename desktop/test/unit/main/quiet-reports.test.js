// Which run warnings stay out of Sentry (lib/nameless.js notForSentry): the person's own state and a planned wait are counted by us, not told as errors.
// Guard: privacy — without it nothing else says which of these lines reaches Sentry (2 Jan 2027: JOBADABRA-APP-7S, -7A, -72, -76).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {nameless, notForSentry} from '../../../lib/nameless.js';
import {SIGNED_OUT_TEXT as ANTIGRAVITY} from '../../../lib/ai/antigravity-cli.js';
import {SIGNED_OUT_TEXT as CODEX} from '../../../lib/ai/codex-cli.js';

const sent = warning => !notForSentry('run_warning', {warning: nameless(warning)});

test('a plan signed out, no AI set up, Telegram out of reach and jobs scored next are not errors', () => {
  for (const line of [`The AI did not answer: ${ANTIGRAVITY}`, `The AI did not answer: AI answer failed: ${CODEX}`,
    'AI stopped: Claude Code is not signed in, 4 job(s) left for the next check',
    'The AI did not answer: AI is not set up on this Worker (ANTHROPIC_API_KEY)',
    'Telegram could not be reached, so the message was not sent.',
    'job locations not placed by Claude (Claude Code is not signed in): the place words decide this run (remote jobs wait)',
    '769 job(s) waiting, none scored yet: they are scored next']) assert.equal(sent(line), false, line);
});

test('what may be our own fault still is', () => {
  for (const line of ['AI stopped: Claude Code is not installed, 4 job(s) left for the next check',   // APP-7D: our own hand-over was broken (#5476)
    'The AI did not answer: AI answer failed: Antigravity did not answer within 600 s',
    'The AI did not answer: Failed to fetch',
    'Telegram refused the message: the bot token is not valid. Connect Telegram again in Settings.',
    '769 job(s) waiting, none scored this run']) assert.equal(sent(line), true, line);
});
