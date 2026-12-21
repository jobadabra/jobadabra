// The "applications are waiting for you" message, grouped by what to do (lib/waiting-groups.js), for Telegram and the e-mail alike.
// Why (owner, 18 Dec 2026, via coordinator 27, asked via AskUserQuestion: "Grouped by what to do (Recommended)"; "too hard to read this message. Make it more readable … but also improve
// formatting, text style"; of the e-mail: "this email the same").
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {placeOf} from '../../../lib/waiting-place.js';
import {groupWaiting as grouped, headingKey, shortTitle, waitingHtml, waitingPlain} from '../../../lib/waiting-groups.js';
import {notificationText, waitingWords} from '../../../i18n/user-notifications.js';
import {SUPPORTED_LOCALES} from '../../../i18n/index.js';

const groupWaiting = items => grouped(items, placeOf);   // as the app registers it (lib/app-notify.js)
const job = (company, title, reason) => ({id: `${company}-${reason}`, company, title, reason});
const ITEMS = [job('Auterion', 'DevOps Engineer', 'captcha_runtime'), job('Elastic', 'Senior Engineering Manager', 'no_form'),
  job('Scandit', 'Senior Backend Engineer (Python)', 'captcha_preflight')];
const words = locale => waitingWords(locale);

test('applications are grouped by what to do, the action said once with its count, each job as company then title', () => {
  const groups = groupWaiting(ITEMS);
  assert.deepEqual(groups.map(group => [group.key, group.items.map(item => item.company)]), [['captcha', ['Auterion', 'Scandit']], ['onSite', ['Elastic']]]);
  const plain = waitingPlain(groups, words('en'), 3);
  assert.equal(plain, ['⏸ 3 applications are waiting for you', '',
    'Solve the CAPTCHA, then Submit (2)', '• Auterion · DevOps Engineer', '• Scandit · Senior Backend Engineer (Python)', '',
    'Apply on the site yourself (1)', 'No form found:', '• Elastic · Senior Engineering Manager'].join('\n'));
});

// Before 21 Dec 2026 a stopped form was told "Check the form, then Submit": every unlisted reason was. It is the screen's "Check or restart".
test('the HTML form bolds the title, each heading and each company, and escapes what the sites wrote', () => {
  const html = waitingHtml(groupWaiting([job('A&B <Labs>', 'Engineer <Platform>', 'stopped')]), words('en'), 1);
  assert.equal(html, ['⏸ <b>1 application is waiting for you</b>', '', '<b>Check or restart (1)</b>', '• <b>A&amp;B &lt;Labs&gt;</b> · Engineer &lt;Platform&gt;'].join('\n'));
});

// Owner, 19 Dec 2026 (via coordinator 27, the one look of every Telegram message): "lyceum · Member of Technical Staff, GPU…" read as a cut thought and a board's slug.
test('a long title loses its tail at a separator, never cut mid-thought; a lower-case company gets its capital', () => {
  assert.equal(shortTitle('Staff Software Engineer - Databases SRE | Ireland | Remote'), 'Staff Software Engineer - Databases SRE');
  assert.equal(shortTitle('Member of Technical Staff, GPU Infrastructure and Scheduling'), 'Member of Technical Staff');
  assert.equal(shortTitle('Site Reliability Engineer, Infrastructure Platforms — UK'), 'Site Reliability Engineer');
  assert.equal(shortTitle('DevOps Engineer'), 'DevOps Engineer');
  assert.equal(shortTitle(''), '');
  assert.equal(waitingPlain(groupWaiting([job('lyceum', 'Member of Technical Staff, GPU Infrastructure and Scheduling', 'app_updated')]), words('en'), 1).split('\n').at(-1), '• Lyceum · Member of Technical Staff');
});

test('every reason the app hands over has an action heading, in every language', async () => {
  const {NOTICES} = await import('../../../lib/background-apply-words.js');
  const reasons = [...Object.keys(NOTICES), 'incomplete_or_uncertain', 'needs_user', 'something_new'];
  const keys = new Set(groupWaiting(reasons.flatMap(reason => [job('X', 'Y', reason), handed('X', {reason})])).map(group => group.key));
  for (const locale of SUPPORTED_LOCALES) {
    for (const key of keys) {
      const heading = words(locale)(headingKey(key), {count: 2});
      assert.ok(heading && !heading.startsWith('wait') && heading.includes('2'), `${locale} ${key}: ${heading}`);
    }
    assert.notEqual(notificationText(locale, 'waitNoForm'), 'waitNoForm', locale);
  }
});

test('a job with no company or title still has a line', () => {
  assert.match(waitingPlain(groupWaiting([{id: 'x', reason: 'stopped'}]), words('en'), 1), /• An application/);
});

// Why (owner's Telegram, 21 Dec 2026, 06:51; via coordinator 27): "Check the form, then Submit" named a Doctolib form that waited on "Public Official…", and Ready to send was empty: the job stood
// in Needs you. Its hand-over reason, no_progress, was in no list, and every unlisted reason was told as ready. The heading now comes from the rule that places the row on the Applying screen.
const handed = (company, background) => ({id: company, company, title: 'Senior Site Reliability Engineer - Observability', reason: background.reason, background: {mode: 'fill', state: 'needs_user_handoff', ...background}});
test('a form the app handed back with a question left is told as the screen\'s Answer questions, never "then Submit"', () => {
  for (const background of [{reason: 'no_progress', pending: ['Public Official…']}, {reason: 'no_progress'}, {reason: 'incomplete_or_uncertain'}]) {
    const plain = waitingPlain(groupWaiting([handed('Doctolib', background)]), words('en'), 1);
    assert.doesNotMatch(plain, /then Submit/, JSON.stringify(background));
    assert.match(plain, /^Answer questions \(1\)$/m, JSON.stringify(background));
  }
});

test('only a form on Ready to send is told as "Check the form, then Submit"; each other step is the screen\'s own section', () => {
  const ready = handed('A', {state: 'ready_for_review', reason: '', readyToSendAt: 5}), stopped = handed('B', {reason: 'stopped'}), check = handed('C', {state: 'manual_submit_required', reason: 'captcha_runtime'});
  const groups = groupWaiting([ready, stopped, check]);
  assert.deepEqual(groups.map(group => [group.key, group.items.map(item => item.company)]), [['captcha', ['C']], ['review', ['A']], ['restart', ['B']]]);
  const plain = waitingPlain(groups, words('en'), 3);
  assert.match(plain, /^Check the form, then Submit \(1\)$/m);
  assert.match(plain, /^Check or restart \(1\)$/m, 'the screen\'s words, said once with the count');
  assert.equal(waitingPlain(groupWaiting([handed('D', {reason: 'something_new'})]), words('de'), 1).split('\n')[2], 'Fragen beantworten (1)', 'in the person\'s language');
});

test('the app registers the screen\'s placement for the message, and without it no job is told as ready', async () => {
  const {readFileSync} = await import('node:fs');
  assert.match(readFileSync(new URL('../../../lib/app-notify.js', import.meta.url), 'utf8'), /\n {2}usePlaceOf\(placeOf\);/);
  assert.deepEqual(grouped([handed('Doctolib', {reason: 'no_progress'})]).map(group => group.key), ['answer']);
});
