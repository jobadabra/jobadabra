// What a running update says, from its state (lib/app-updates.js sends it as 'updateProgress'): the menu foot's button and the pop-up (pages/update-dialog.js showUpdate) read the same state here, so they never disagree.
// Why (21 Dec 2026, owner, updating 0.9.77 to 0.9.78: "Right now it's a block box"): the button showed the offer again in the middle of a download and nothing said how far it was.
// Invariants: a time left only while bytes arrive (eta.js); a download that stands still says so; a failure stays until the person acts. Guard: test/unit/renderer/update-view.test.js.
import '../i18n/screens-pages.js';
import {number} from '../i18n/format.js';
import {t} from '../i18n/index.js';
import {settingsText} from '../i18n/settings-native.js';
import {Eta} from './eta.js';

const w = (key, words) => t(`pagesUpdateProgress.${key}`, words);
const MB = bytes => number(Math.round((bytes || 0) / 1048576));
const versionOf = state => `${state.version}${state.beta ? ' beta' : ''}`;
const share = state => (state.total ? Math.min(1, state.bytes / state.total) : null);
const sizes = state => (state.total ? t('pagesDownloads.sizes', {done: MB(state.bytes), total: MB(state.total)}) : t('pagesDownloads.size', {done: MB(state.bytes)}));
let eta = null, etaOf = 0;   // one estimate per download, so the time left only goes down
const left = (state, now) => {
  if (state.quiet || !state.total || now - state.started < 3000) return '';
  if (etaOf !== state.started) { etaOf = state.started; eta = new Eta(0); }
  return eta.text((now - state.started) / 1000, state.bytes, state.total).replace(/^ · /, ', ');
};

/** The menu foot's words for `state`: {step: 'download' | 'unpack' | 'ready' | 'restart' | 'failed', bytes, total, quiet}. */
export function updateButton(state) {
  if (state.step === 'failed') return w('buttonFailed');
  if (state.step === 'download') return state.quiet ? w('buttonStalled') : share(state) === null ? settingsText('updateDownloading') : w('buttonDownload', {percent: Math.floor(share(state) * 100)});
  return settingsText({unpack: 'updateUnpacking', ready: 'updateReady'}[state.step] || 'updateRestarting');
}

// The steps with where the update is, and whether it is in the last one (the app is about to close). Windows has two: its installer's own window shows the rest.
function stepsOf(state, platform, now) {
  const windows = platform === 'win32', download = state.step === 'download';
  const first = w('stepDownload', {left: download ? left(state, now) : ''}), rest = windows ? ['stepInstaller'] : ['stepUnpack', 'stepRestart'], texts = [first, ...rest.map(key => w(key))];
  const at = {download: 0, unpack: 1}[state.step] ?? rest.length;
  return {steps: texts.map((text, i) => ({text, kind: ['next', 'now', 'done'][Math.sign(at - i) + 1]})), last: at === rest.length};
}

/** -> {title, lead, progress (pages/office-progress.js drawProgress), note, buttons: names of pages/update-dialog.js} */
export function updateView(state, {platform = 'darwin', now = Date.now()} = {}) {
  const version = versionOf(state);
  if (state.step === 'failed') {
    return {title: w('failedTitle', {version}), lead: state.why === 'lost' ? w('lost', {sizes: sizes(state)}) : state.error, note: w('stillWorks', {current: state.from}),
      progress: {hidden: true}, buttons: ['report', 'page', 'again']};
  }
  const download = state.step === 'download', part = download ? share(state) : 1;
  const {steps, last} = stepsOf(state, platform, now);
  return {title: w('title', {version}), lead: state.quiet ? w('nothingArrives', {seconds: state.quiet}) : last ? '' : w('goesOn'),
    progress: {title: state.quiet ? w('stalled') : download ? w('downloading') : updateButton(state), right: download ? `${part === null ? '' : `${Math.floor(part * 100)}% · `}${sizes(state)}` : '', share: part,
      steps, fine: '', action: '', footer: true},
    note: platform === 'darwin' ? w('keychain') : '', buttons: state.quiet ? ['page', 'restart', 'close'] : ['close']};
}
