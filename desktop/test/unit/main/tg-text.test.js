// Guard: data — every Telegram message the app sends keeps the one look the owner approved (19 Dec 2026, via coordinator 27: "Yes, build it"): one emoji and a bold
// title, no emoji at the start of other lines, only <b> and <a> markup and balanced, no line past 160 characters, no system id or extension version. The same loop for
// the engine's messages: tests/unit/engine/test_telegram_look.py. The title/company/places cases are shared with src/tgcard.py (test/fixtures/tg-text-cases.json).
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {companyName, placesLine, shortTitle} from '../../../lib/tg-text.js';
import {botMessage} from '../../../lib/daily-message.js';
import {groupWaiting, waitingHtml} from '../../../lib/waiting-groups.js';
import {words as fewWords} from '../../../lib/few-jobs.js';
import {privateErrorNotice} from '../../../i18n/completion-notices.js';
import {notificationText} from '../../../i18n/user-notifications.js';
import {SUPPORTED_LOCALES} from '../../../i18n/index.js';

const CASES = JSON.parse(readFileSync(new URL('../../fixtures/tg-text-cases.json', import.meta.url), 'utf8'));

test('a title is cut at a separator, never mid-thought; a company reads as a name; many places are the first and a count', () => {
  for (const [given, want] of CASES.shortTitle) assert.equal(shortTitle(given), want, given);
  for (const [given, want] of CASES.company) assert.equal(companyName(given), want, given);
  for (const [given, want] of CASES.places) assert.equal(placesLine(given), want, given);
});

const EMOJI = /^\p{Extended_Pictographic}/u;
/** The rules of the one look, as a list of what is wrong (empty = fine). `html`: the text is Telegram HTML. */
export function lookProblems(text, {html = true} = {}) {
  const problems = [], lines = String(text).split('\n');
  const head = html ? /^\p{Extended_Pictographic}\uFE0F? <b>[^<]+<\/b>$/u : /^\p{Extended_Pictographic}\uFE0F? \S/u;
  if (!head.test(lines[0])) problems.push(`the first line is one emoji and a ${html ? 'bold ' : ''}title: ${lines[0]}`);
  for (const line of lines.slice(1)) {
    const plain = line.replace(/<[^>]+>/g, '');
    if (EMOJI.test(plain.trim())) problems.push(`a line starts with an emoji: ${line}`);
    if (plain.length > 160) problems.push(`a line is ${plain.length} characters: ${plain.slice(0, 60)}…`);
  }
  if (html) problems.push(...markupProblems(text));
  if (/[\w-]+\.[\w.-]*_\d|\(extension \d/.test(text)) problems.push('a system id or a version');
  return problems;
}

// Only <b> and <a>, each opened as often as closed.
function markupProblems(text) {
  const tags = [...String(text).matchAll(/<\/?([a-z]+)[^>]*>/g)], count = (name, closing) => tags.filter(([tag, n]) => n === name && tag.startsWith('</') === closing).length;
  return [...tags.filter(([, name]) => !['b', 'a'].includes(name)).map(([, name]) => `markup <${name}>`),
    ...['b', 'a'].filter(name => count(name, false) !== count(name, true)).map(name => `unbalanced <${name}>`)];
}

const OPEN = 'https://www.jobadabra.top/open?view=jobs';
const see = n => ({text: 'See it', url: `${OPEN}&item=${String(n).repeat(32)}`});
const PARTS = [
  {id: 'reply', n: 1, short: '1 reply waiting', title: 'Person waits', lines: [{text: 'northwind staffing · Platform Engineer, Cloud Infrastructure and Reliability Team', chip: 'Reply received', see: see(1), press: {page: '1'.repeat(32), who: 'Northwind', kinds: ['done']}}], button: {text: 'Open Focus', url: OPEN}, keys: ['r']},
  {id: 'which', n: 8, short: '8 questions', title: 'Which job is this for?', lines: [{text: 'Contoso', chip: 'Application received', see: see(2)}], button: {text: 'Answer the 8 questions', url: OPEN}, keys: ['w']},
  {id: 'questions', n: 5, short: '5 form questions', title: 'Questions that hold back 2 jobs', lines: ['What was your bachelor\'s university degree result, or expected result if you are still studying?'], button: {text: 'Answer', url: OPEN}, keys: ['q']},
  {id: 'matches', n: 12, short: '12 new matches', title: 'New matches', lines: [{text: 'Senior Kubernetes Platform Engineer / DevOps Engineer (a) 80-100% hybrid', sub: 'fa-errt-prod1.ocs.CX_1', fit: 78, url: see(3).url}, {text: 'Site Reliability Engineer', sub: 'fabrikam', fit: 75, url: see(4).url}], button: {text: 'See the 12 new matches', url: OPEN}, keys: ['m']},
  {id: 'sent', n: 0, short: '', title: 'Done for you: 1 application sent.', lines: [], button: null, keys: ['a'], quiet: true}];
const WAITING = [{company: 'lyceum', title: 'Member of Technical Staff, GPU Infrastructure and Scheduling', reason: 'app_updated'}, {company: 'Contoso', title: 'DevOps Engineer', reason: 'captcha_runtime'}];

test('every Telegram message the app writes has the one look, in every language', () => {
  for (const locale of SUPPORTED_LOCALES) {
    const kinds = {
      daily: [botMessage(PARTS, locale).text, true],
      waiting: [waitingHtml(groupWaiting(WAITING), (key, values) => notificationText(locale, key, values), WAITING.length), true],
      fewJobs: [fewWords({counts: [2]}, locale).telegram, false],
      fillError: [privateErrorNotice(locale, {host: 'jobs.example.com', extVersion: '0.9.810', message: "can't reach the Jobadabra app: is it open?"}), false],
    };
    for (const [kind, [text, html]] of Object.entries(kinds)) assert.deepEqual(lookProblems(text, {html}), [], `${locale} ${kind}:\n${text}`);
  }
});

test('the look check catches each thing the chat export showed', () => {
  assert.ok(lookProblems('<b>1 reply waiting · 8 questions</b>').length, 'no emoji title');
  assert.ok(lookProblems('✈️ <b>Job digest</b>\n\n📍 <b>In your preferred locations</b>').length, 'an emoji per section');
  assert.ok(lookProblems('📋 <b>Your day</b>\n• <b>A</b> · fa-errt-prod1.ocs.CX_1').length, 'a system id');
  assert.ok(lookProblems('⚠️ Jobadabra fill error on x (extension 0.9.810): y', {html: false}).length === 1, 'a version');
  assert.ok(lookProblems('📋 <b>Your day</b>\n<i>quiet</i>').length, 'italics');
});
