// Guard: privacy — a technical report (our telemetry and Sentry) never carries a company, a job title or a link from the person's search.
// Sentry APP-5G (30 Nov 2026): the first "warning" of a Gmail check was a rejection's card, sent with its company and job title.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {nameless, namelessError, namelessTail, personsOwn} from '../../../lib/nameless.js';

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../../src');
const files = fs.readdirSync(SRC, {recursive: true}).map(String).filter(file => file.endsWith('.py'));
// A hole that holds a name of the person's search. Public names are fine: a job board or job API is ours to name, the engine and its model too.
const NAMED = /company|title\b|_label|\burl\b|host_of|candidate|not_updated|\['name'\]|^name$/;
const PUBLIC = new Set(['sources/aggregators.py:name', 'sources/boards_first.py:name', 'sources/waiting_jobs.py:name']);
const SECRET = 'Example Secret AG';

test('every warning the engine prints that names a company, a job or a link is masked before it leaves', () => {
  let seen = 0;
  for (const file of files) {
    for (const [, , text] of fs.readFileSync(path.join(SRC, file), 'utf8').matchAll(/print\(f(["'])(Warning: (?:\{[^{}]*\}|(?!\1).)*)\1/g)) {
      let named = false;
      const line = text.replace(/\{([^{}]*)\}/g, (_, hole) => {
        if (/__name__/.test(hole)) return 'TimeoutError';
        if (!NAMED.test(hole) || PUBLIC.has(`${file.replaceAll('\\', '/')}:${hole}`)) return '7';
        named = true;
        return /url/i.test(hole) ? 'https://jobs.example.com/secret-job' : /not_updated/.test(hole) ? `Notion not updated for ${SECRET}` : SECRET;
      });
      if (!named) continue;
      seen += 1;
      for (const said of [line, line.replace(/^Warning: /, '')]) assert.doesNotMatch(nameless(said), /Secret|secret-job/, `${file}: ${text}\nmask it in desktop/lib/nameless.js`);
    }
  }
  assert.ok(seen >= 8, `the scan still finds the engine's lines (${seen})`);
});

test('a rejection card never leaves, and the engine\'s own words stay readable', () => {
  assert.doesNotMatch(nameless('❔ Why rejected · Example Secret AG — Controller: Unclear (low). It failed.'), /Secret|Controller/);
  assert.equal(nameless('rejection review failed for Example Secret AG — Controller: TimeoutError: timed out'), 'rejection review failed for <name>: TimeoutError: timed out');
  assert.equal(nameless('pool contribution skipped: AttributeError: x'), 'pool contribution skipped: AttributeError: x');
});

test('of a failed run\'s last lines only the ones that explain it leave', () => {
  const tail = ['Kits: drafting 1 of 3: Controller at Example Secret AG', 'Traceback (most recent call last):', '  File "a.py", line 3, in run', 'ValueError: bad answer'];
  const sent = namelessTail(tail);
  assert.doesNotMatch(sent.join('\n'), /Secret|Controller/);
  assert.deepEqual(sent.slice(1), tail.slice(1));
});

test('a failed run\'s error line leaves only when it explains the failure', () => {
  assert.equal(namelessError('Kits: tailoring failed for Controller at Example AG'), '<a line kept on this computer>');   // the bot's example on #4751
  for (const said of ['stopped by the app: no output for 16 min', 'exit 1, no error line', 'exit null, no error line', 'sqlite3.OperationalError: database is locked', 'SystemExit', 'cli.py: error: unrecognized arguments']) assert.equal(namelessError(said), said);
});

test('what only the person can change is not sent to Sentry; a failure of ours is', () => {
  for (const warning of ['not checked: the Google sign-in expired (Settings → Connections)', 'not checked: no internet connection; it runs again later', 'AI limit reached: Gemini API cannot go on (HTTP 429)',
    '6 job(s) not scored: the AI key was refused (Settings → Connections → AI)']) assert.ok(personsOwn('run_warning', {warning}), warning);
  for (const warning of ['1237 job(s) waiting, none scored this run', 'check failed: KeyError: x', 'pool contribution skipped: AttributeError: x']) assert.equal(personsOwn('run_warning', {warning}), false, warning);
  assert.equal(personsOwn('run_failed', {warning: 'not checked: x'}), false);
});

test('the app\'s run reports go through the masks', () => {
  const source = fs.readFileSync(path.join(SRC, '../desktop/lib/telemetry-handlers.js'), 'utf8');
  for (const used of ['warning: nameless(warnings[0])', 'error: namelessError(failure.error, errorKind)', 'tail: namelessTail(tail.slice(-5))', 'if (!notForSentry(kind, fields)) sentryClient.capture']) assert.ok(source.includes(used), used);
});
