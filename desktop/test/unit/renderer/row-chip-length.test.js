// A Jobs row's state chip stays one short line in every language: label plus its inline detail ≤ 60 characters (owner, 17 Dec 2026: the questions inline squeezed "Simple form" to a letter a line).
import assert from 'node:assert/strict';
import {afterEach, test} from 'node:test';
import {SUPPORTED_LOCALES, setLocale} from '../../../i18n/index.js';
import {chipOf, rowChipOf} from '../../../renderer/apply-triage-pick.js';

afterEach(() => setLocale('en'));

const ok = {eligible: true, captcha: false, login: false, accountCreation: false};
const long = 'Do you consent to Example Corp retaining your data for consideration for future employment opportunities for up to 720 days?';
const missing = kind => [long, 'Have you ever been employed by Example Corp before?', "I have read Example Corp's Candidates Privacy Policy.", 'Fourth question?']
  .map(label => ({label, kind}));
// One read for every chip a row can show: each verdict of modeOfRead, each "Couldn't read" and "Not checked" reason, a closed posting.
const READS = {
  'not checked': null,
  'never opened': {unreadable: true, why: 'noBrowser'},
  'closed posting': {unreadable: true, why: 'posting_gone'},
  ...Object.fromEntries(['unreadable', 'frame', 'unknown', 'timeout', 'kit', 'afterApply'].map(why => [`couldn't read: ${why}`, {unreadable: true, why}])),
  'not eligible': {eligible: false},
  captcha: {...ok, captcha: true},
  'login wall': {...ok, login: true},
  'account needed': {...ok, accountCreation: true},
  'questions to answer': {...ok, simple: true, questions: missing('question'), match: {missing: missing('question'), unjudged: 0, unnamed: 0}},
  'details to fill': {...ok, simple: true, questions: missing('detail'), match: {missing: missing('detail'), unjudged: 0, unnamed: 0}},
  'answers not checked': {...ok, simple: true, questions: [{label: long}], match: {missing: [], unjudged: 1, unnamed: 0}},
  'unnamed box': {...ok, simple: true, questions: [{label: long}], match: {missing: [], unjudged: 0, unnamed: 1}},
  'can auto-apply': {...ok, simple: true, questions: [], match: {missing: [], unjudged: 0, unnamed: 0}},
  'not simple': {...ok, simple: false, why: 'steps'},
};

test('every row chip is one short line: label and inline detail ≤ 60 characters, in every language', () => {
  const tooLong = [];
  for (const locale of SUPPORTED_LOCALES) {
    setLocale(locale);
    for (const [name, read] of Object.entries(READS)) {
      const tag = rowChipOf(read, null);
      if (!tag) continue;   // not checked: no tag
      const {label, detail, short} = tag;   // the row shows `short` when set, else `detail` (pages/jobs-triage.js triageChip)
      const line = [label, short ?? detail].filter(Boolean).join(' · ');
      if (line.length > 60) tooLong.push(`${locale} ${name}: ${line.length} "${line}"`);
    }
  }
  assert.deepEqual(tooLong, []);
});

test('the full list of questions stays in the tooltip, never in the row', () => {
  const chip = chipOf(READS['questions to answer']);
  assert.match(chip.short, /4/);
  assert.match(chip.detail, /Example Corp/);
});
