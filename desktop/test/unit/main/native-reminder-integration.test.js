// Session reminders route localized labels and unchanged session content to the app's one notice (lib/app-notify.js decides where it shows).
import assert from 'node:assert/strict';
import {test, afterEach} from 'node:test';
import {setLocale} from '../../../i18n/index.js';
import {createAppReminders} from '../../../lib/app-reminders.js';
import {sessionInputNotice} from '../../../lib/native-notices.js';

afterEach(() => setLocale('en'));

function fixture() {
  const notices = [];
  const reminders = createAppReminders({FOCUS_HOURS: [], dialog: {}, log() {}, notify: (...args) => notices.push(args), skippedLoops: new Set(),
    getStorage: () => {throw new Error('session notices must not access real storage');}, getWindow: () => {throw new Error('only a person clicking a notice opens a window');}});
  return {reminders, notices};
}

test('a session question is one notice, in the active locale, with its raw content and session target', () => {
  const {reminders, notices} = fixture();
  const raw = 'Fictional this Mac Keychain ⌘K {title}';
  for (const locale of ['de', 'ru']) {
    setLocale(locale);
    const session = {id: locale, company: raw, title: 'SRE', brief: raw};
    reminders.sessionNeedsYou(session);
    const {title, body} = sessionInputNotice({title: `${raw} · SRE`, brief: raw});
    assert.deepEqual(notices.at(-1), [title, body, {view: 'sessions', session: locale}, 'warn'], locale);
    reminders.sessionNeedsYou(session);
  }
  assert.equal(notices.length, 2, 'the same unanswered question is not announced twice');
});

test('an empty session brief uses a localized fallback rather than inventing session content', () => {
  const {reminders, notices} = fixture();
  setLocale('fr');
  reminders.sessionNeedsYou({id: 'empty', title: 'Fictional {title}'});
  const expected = sessionInputNotice({title: 'Fictional {title}'});
  assert.deepEqual(notices[0].slice(0, 2), [expected.title, expected.body]);
  assert.notEqual(expected.body, 'Claude needs your input');
});
