// The "applications are waiting for you" message, grouped by what to do (lib/waiting-groups.js), for Telegram and the e-mail alike.
// Why (owner, 18 Dec 2026, via coordinator 27, asked via AskUserQuestion: "Grouped by what to do (Recommended)"; "too hard to read this message. Make it more readable … but also improve
// formatting, text style"; of the e-mail: "this email the same").
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {groupWaiting, headingKey, shortTitle, waitingHtml, waitingPlain} from '../../../lib/waiting-groups.js';
import {notificationText} from '../../../i18n/user-notifications.js';
import {SUPPORTED_LOCALES} from '../../../i18n/index.js';

const job = (company, title, reason) => ({id: `${company}-${reason}`, company, title, reason});
const ITEMS = [job('Auterion', 'DevOps Engineer', 'captcha_runtime'), job('Elastic', 'Senior Engineering Manager', 'no_form'),
  job('Scandit', 'Senior Backend Engineer (Python)', 'captcha_preflight')];
const words = locale => (key, values) => notificationText(locale, key, values);

test('applications are grouped by what to do, the action said once with its count, each job as company then title', () => {
  const groups = groupWaiting(ITEMS);
  assert.deepEqual(groups.map(group => [group.key, group.items.map(item => item.company)]), [['captcha', ['Auterion', 'Scandit']], ['onSite', ['Elastic']]]);
  const plain = waitingPlain(groups, words('en'), 3);
  assert.equal(plain, ['3 applications are waiting for you', '',
    'Solve the CAPTCHA, then Submit (2)', '• Auterion · DevOps Engineer', '• Scandit · Senior Backend Engineer (Python)', '',
    'Apply on the site yourself (1)', 'No form found:', '• Elastic · Senior Engineering Manager'].join('\n'));
});

test('the HTML form bolds the title, each heading and each company, and escapes what the sites wrote', () => {
  const html = waitingHtml(groupWaiting([job('A&B <Labs>', 'Engineer <Platform>', 'stopped')]), words('en'), 1);
  assert.equal(html, ['<b>1 application is waiting for you</b>', '', '<b>Check the form, then Submit (1)</b>', '• <b>A&amp;B &lt;Labs&gt;</b> · Engineer &lt;Platform&gt;'].join('\n'));
});

test('a long title loses its team tail, then is cut at a word, near 40 characters', () => {
  assert.equal(shortTitle('Staff Software Engineer - Databases SRE | Ireland'), 'Staff Software Engineer');
  assert.equal(shortTitle('Site Reliability Engineer, Infrastructure Platforms — UK'), 'Site Reliability Engineer…');
  assert.equal(shortTitle('DevOps Engineer'), 'DevOps Engineer');
  assert.equal(shortTitle(''), '');
});

test('every reason the app hands over has an action heading, in every language', async () => {
  const {NOTICES} = await import('../../../lib/background-apply-words.js');
  const reasons = [...Object.keys(NOTICES), 'incomplete_or_uncertain', 'needs_user', 'something_new'];
  const keys = new Set(groupWaiting(reasons.map(reason => job('X', 'Y', reason))).map(group => group.key));
  for (const locale of SUPPORTED_LOCALES) {
    for (const key of keys) {
      const heading = notificationText(locale, headingKey(key), {count: 2});
      assert.ok(heading && heading !== headingKey(key) && heading.includes('2'), `${locale} ${key}: ${heading}`);
    }
    assert.notEqual(notificationText(locale, 'waitNoForm'), 'waitNoForm', locale);
  }
});

test('a job with no company or title still has a line', () => {
  assert.match(waitingPlain(groupWaiting([{id: 'x', reason: 'stopped'}]), words('en'), 1), /• An application/);
});
