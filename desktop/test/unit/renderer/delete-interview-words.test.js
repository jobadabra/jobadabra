// Guard: privacy — on a moved account, Delete must say that the recording leaves our servers too, in the owner's words, and for how long it can still be recovered.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import '../../../i18n/screens-pages.js';
import {t} from '../../../i18n/index.js';

test('a moved account is asked with the approved sentences; the others keep theirs', () => {
  assert.equal(t('pagesControlStatus.deleteInterviewAsk', {title: 'X'}), 'Delete "X" and its recording? It is removed from this computer, your other computers and your account on our servers. The recording is erased at once; the text stays in our recovery history for up to 30 days. You can save a copy first.');
  assert.equal(t('pagesControlStatus.deleteInterviewAccount'), 'Deletes the interview and its recording here and on our servers');
  const page = fs.readFileSync(new URL('../../../renderer/pages/interview-delete-words.js', import.meta.url), 'utf8');
  assert.match(page, /inAccount\(\) \? t\('pagesControlStatus\.deleteInterviewAsk'/);
  assert.match(page, /inAccount\(\) \? t\('pagesControlStatus\.deleteInterviewAccount'\)/);
});

test('the question with the save-a-copy buttons asks in the account\'s words for a moved account', () => {
  const page = fs.readFileSync(new URL('../../../renderer/pages/interviews.js', import.meta.url), 'utf8');
  assert.match(page, /askDelete\(deleteAsk\(row\.title\), \{pageId: row\.id/);
  assert.match(page, /complete: inAccount\(\)/);
  assert.match(page, /danger: true, title: deleteTitle\(\)/);
});
