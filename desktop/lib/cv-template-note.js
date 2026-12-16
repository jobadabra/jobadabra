// The one notice for a CV file that can't be edited in its own design: a tailored CV fell back to the template because of the PDF itself
// (cv-inplace-run CANT_EDIT: no text layer, not openable, its text not found on the pages). Said once per CV file, never again for the same file.
// Why (16 Dec 2026, the owner's Apply): every tailored CV came from the template and nothing said so. Guard: test/unit/cv/cv-template-note.test.js.
import * as cvlib from './cv.js';
import {CANT_EDIT} from './cv-inplace-run.js';
import {t} from '../i18n/kit-notices.js';

const WORDS = {'no-text': 'kitNotice.cvTemplateNoText', unreadable: 'kitNotice.cvTemplateUnreadable', 'few-bullets': 'kitNotice.cvTemplateNotFound', 'nothing-found': 'kitNotice.cvTemplateNotFound'};

/** `code`: why this CV came from the template (cv-inplace-run CODES). Tells the person once per CV file, through notify(title, body, target, tone). -> true when it told. */
export function templateNote(storage, code, notify) {
  if (!CANT_EDIT.includes(code)) return false;   // the app's own state (no reader, an import still running): nothing the person can change
  const file = cvlib.pdfHash(storage);
  if (!file || storage.settings().cvTemplateTold === file) return false;
  storage.saveSettings({cvTemplateTold: file});
  notify(t('kitNotice.cvTemplateTitle'), t(WORDS[code]), {card: 'cv'}, 'warn');
  return true;
}
