// The question before an interview or a recording is deleted (owner, 1 Jan 2027): save a copy first, delete without one, or cancel; closing the window is Cancel. Guard: test/unit/renderer/interview-delete.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {wordsOf} from '../own-popup-words.js';

const say = key => t(`pagesDynamicFocusInterviews.${key}`);

/**
 * Asks, and saves the copy when the person wants one. `what`: {pageId, job} or {draftId}; `iv`: the interview bridge; `failed(words)` says that the copy was not saved.
 * `complete`: the question already says where it is deleted and that a copy can be saved (the moved account's words).
 * -> null when nothing is to be deleted, else {copied}.
 */
export async function askDelete(question, what, {iv, failed, popup, complete = false}) {
  const open = popup || (await import('../own-popup.js')).openPopup;   // loaded when asked: it needs a window
  const info = await iv.copyInfo(what);
  const asked = wordsOf(question);
  const {answer} = open({title: asked.title, text: [asked.text, !complete && say(info.accountToo ? 'copyAccountToo' : 'copyFirst'), info.missing && say('copyNoAudio')].filter(Boolean).join('\n'),
    buttons: [say('copyAndDelete'), say('deleteNoCopy'), t('ownPopup.cancel')], cancelId: 2, defaultId: 2, glyph: 'alert', popup: 'delete-interview'});
  const said = await answer;
  if (said === 1) return {copied: false};
  if (said !== 0) return null;
  const saved = await iv.saveCopy({...what, textOnly: !!info.missing}, say('copyAndDelete')).catch(() => ({ok: false}));
  if (saved?.ok) return {copied: true};
  if (!saved?.cancelled) failed(say('copyFailed'));
  return null;
}

/** Discard in the editor: asks about the recording open at the press, and discards that one, whatever was opened while the question was up.
 * `current()` -> the open one's id. -> the discarded id, or null. */
export async function discardAsked(question, {current, iv, failed, popup}) {
  const draftId = current();
  if (!draftId || !await askDelete(question, {draftId}, {iv, failed, popup})) return null;
  await iv.discard(draftId);
  return draftId;
}
