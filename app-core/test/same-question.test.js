// A334 (24 Dec 2026): an answer saved under a question cut at 120 characters is found again by the form that asks the whole question. The question is a made-up one of the same length.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { cutLineOf, filedAs, looksCut, sameQuestion, withWholeQuestions } from '../src/same-question.js';
import { lineOf, savedLines } from '../src/declared-facts.js';

const WHOLE = 'Do you currently serve on any supervisory boards, advisory councils, or in comparable paid functions for any other companies or foundations?';
const CUT = WHOLE.slice(0, 120);

test('a cut question is its whole one; a short, finished or different question is not', () => {
  assert.equal(CUT.length, 120);
  assert.equal(sameQuestion(CUT, WHOLE), true);
  assert.equal(sameQuestion(WHOLE, `${WHOLE} *`), true);
  assert.equal(sameQuestion('Do you currently serve on any supervisory boards', WHOLE), false);   // the beginning of a question, but not cut there
  assert.equal(sameQuestion(`X${CUT.slice(1)}`, WHOLE), false);
  assert.equal(looksCut(`${'a'.repeat(114)}?`), false);
  assert.deepEqual(filedAs(WHOLE), [WHOLE, CUT.trim()]);
  assert.deepEqual(filedAs('Notice period'), ['Notice period']);
});

test('a fill reads a cut line under its whole question, and the quote check finds it', () => {
  const page = `- Notice period: 1 month\n- ${CUT}: No\n`;
  const read = withWholeQuestions(page, [WHOLE, 'Notice period']);
  assert.equal(read, `- Notice period: 1 month\n- ${WHOLE}: No\n`);
  assert.equal(lineOf(`${WHOLE}: No`, savedLines({ standard: read })), `${WHOLE}: No`);
  assert.equal(withWholeQuestions(read, [WHOLE]), read);   // read twice is read once
});

test('two whole questions that begin alike take nothing from a cut line', () => {
  const page = `- ${CUT}: No`, other = `${CUT} public bodies?`;
  assert.equal(withWholeQuestions(page, [WHOLE, other]), page);
});

test('the newer line under the whole question stands alone', () => {
  assert.equal(withWholeQuestions(`- ${CUT}: Yes\n- ${WHOLE}: No`, [WHOLE]), `- ${WHOLE}: No`);
});

test('a whole quote finds the cut line on the saved page, only with that line\'s own answer', () => {
  const lines = savedLines({ standard: `- ${CUT}: No\n- Notice period: 1 month` });
  assert.equal(lineOf(`${WHOLE}: No`, lines), `${CUT}: No`);
  assert.equal(lineOf(`${WHOLE}: Yes`, lines), '');
  assert.equal(cutLineOf(`${WHOLE}: No`, [...lines, `${CUT}: No`]), '');   // two lines: neither is meant for sure
});

// Why (24 Dec 2026, #5419 red): this folder's tests load desktop files (lib/kept-forms.js), and desktop/shared, the staged copy of app-core, is not there on CI. So desktop/lib holds its own copy of this one file, the same to the byte.
test('desktop/lib/same-question.js is this file, word for word', () => {
  const read = (at) => fs.readFileSync(new URL(at, import.meta.url), 'utf8');
  assert.equal(read('../../desktop/lib/same-question.js'), read('../src/same-question.js'));
});
