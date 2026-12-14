// What "Add a job" says when it ends, in the person's language: the app's answer (lib/pipeline-commands.js importJob) carries `state` and `reason`, the engine's keys
// (src/import_url.py Refused, src/run_result.py note_added), and this names the words for them. An answer with no known key keeps its own text. Tests: test/unit/renderer/add-result.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';

const REASONS = {link: 'pasteLink', noAi: 'addNoAi', signIn: 'addSignIn', unreadable: 'addUnreadable', noProfile: 'addNoProfile', failed: 'addFailed'};

/** -> the one line for the dialog or the toast: added with its score (the engine's line), added without one, or why not and what to do next. */
export function addWords(result) {
  const key = result?.ok ? (result.state === 'unscored' ? 'addUnscored' : '') : REASONS[result?.reason] || (result?.text ? '' : 'addFailed');
  return key ? t(`pagesJobsFinal.${key}`) : result.text;
}
