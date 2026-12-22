// The page of the live view's own window (lib/live-window.js opens it): the same hidden form as in the drawer, drawn by the same stage (pages/live-stage.js) over the same calls.
// Nothing is loaded or filled again: this window only asks for the picture, and the drawer's view gives it up. Closing the window, or Back to the panel, gives it back.
// Guard: test/unit/main/live-window.test.js, integration/app/live-window.test.js.
import {setLocale, t} from '../i18n/index.js';
import '../i18n/screens-helpers.js';
import '../i18n/screens-pages.js';
import {el} from './components.js';
import {icon} from './icons.js';
import {actionButton} from './pages/action-row.js';
import {buildStage, noteProgress, noteMoved, showAsk} from './pages/live-stage.js';

const id = new URLSearchParams(location.search).get('session') || '';
const state = await Promise.resolve(window.pilot.locale?.()).catch(() => null);
document.documentElement.lang = setLocale(state?.locale || 'en');

let showing = false;
const back = () => actionButton(t('pagesReadyReview.back'), 'secondary', () => window.pilot.liveWindowClose(id), 'collapse');
const inStrip = back();
inStrip.classList.add('live-zoom');
const stage = buildStage({id, buttons: [inStrip], takes: () => showing, streams: () => showing, onPicture: () => say(null)});
stage.root.classList.add('is-expanded', 'is-watching');
document.body.append(stage.root);

/** A calm note where the picture will be, or null once there is one. */
function say(note) {
  stage.root.classList.toggle('is-empty', !!note);
  if (!note) { stage.empty.replaceChildren(); return; }
  const words = el('div', 'live-empty-words');
  words.append(el('b', 'live-empty-title', note.title), el('p', 'muted small', note.text));
  stage.empty.replaceChildren(note.waiting ? el('span', 'spinner') : icon('alert'), words, ...(note.waiting ? [] : [back()]));
}
function ended(text) { showing = false; say({title: t('helperFlow.liveClosed'), text}); }

window.pilot.onLiveEvent(({session, message} = {}) => {
  if (session !== id || !message || !showing) return;
  if (message.kind === 'first') stage.pictures.first(message);
  else if (message.kind === 'frame') stage.pictures.frame(message);
  else if (message.kind === 'moved') noteMoved(stage);
  else if (message.kind === 'select' || message.kind === 'file') showAsk(stage, message);
  else if (message.kind === 'needs') { stage.address.textContent = message.address || ''; noteProgress(stage, message); }
  else if (message.kind === 'closed') ended('');
});
say({title: t('helperFlow.liveOpening'), text: t('helperFlow.livePictureSoon'), waiting: true});
showing = true;   // before the ask: its first picture may arrive with the answer
const opened = await Promise.resolve(window.pilot.liveOpen(id)).catch(error => ({ok: false, error: String(error?.message || error)}));
if (!opened?.ok) ended(opened?.error || '');
