// At every start the engine's copy of Work eligibility (config/work-rights.json) is worked out again from a Profile kept on this computer or in the account.
// Why (2 Jan 2027): a moved Profile's lines were read wrong, so the copy lost the nationality and every row, and only opening Your details wrote it again: the search
// and the permit questions would have stayed wrong until then. A file read, no AI, nothing on Notion. Guarded by test/unit/main/moved-profile-reads.test.js.
import {notionInUse} from './notion-gate.js';
import * as sections from './profile-sections.js';
import {answerSaved} from './saved-answers.js';
import {writeRights} from './work-rights.js';

/** -> true when the copy was wrong and is right now; the stored form checks are then compared again. A Profile with no eligibility line, or one that cannot be read, changes nothing. */
export async function refreshRights(storage) {
  if (notionInUse(storage)) return false;
  const lines = (await sections.read(storage)).eligibility;
  if (!lines.length || !writeRights(storage, lines)) return false;
  answerSaved(storage);
  return true;
}
