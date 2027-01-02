// What the account store has not sent and what it refused (Settings → Data & backup, renderer/account-sync.js): the list, Try again and Drop. Drop asks first: it
// is the person's change that goes. A refusal that is our own fault (a shape or size the server never takes) is also reported, as a code only, without content.
import '../i18n/account-devices.js';
import {startAccountCarry} from './account-carry.js';
import {t} from '../i18n/index.js';
import * as pause from './moving-pause.js';
import {reportProblem} from './problem-report.js';
import * as engine from './store/engine.js';

const EVERY_MS = 10 * 60_000, READ_MS = 60_000;
const clipboardCopy = async text => (await import('electron')).clipboard.writeText(text);
const DEMO_ROWS = [
  {id: 1, table: 'applications', job: 'Platform Engineer · Demo Company', fields: ['stage'], name: '', why: 'sent', limit: 0, text: '', ours: ''},
  {id: 2, table: 'sections', job: 'SRE · Example Labs', fields: ['markdown'], name: 'Cover letter', why: 'too large', limit: 1, text: 'A made-up letter.', ours: 'too-large'},
];

/** Registers accountRefused -> [rows of src/stores/server_aside.py refused()] and accountRefusedAct(id, 'retry' | 'drop' | 'ok') -> {ok, cancelled?, message?}.
 * 'ok' takes the account's row without a question, only for a job already marked sent, where sending again can never work. */
export function registerAccountSync({DEMO, dialog, getWindow, ipcMain, storage, call = engine.call, report = reportProblem, every = setInterval, copy = clipboardCopy, carrying = startAccountCarry}) {
  const on = () => storage.settings?.().store === 'server';
  const rows = async () => {
    if (DEMO) return DEMO_ROWS;
    if (!on()) return [];
    const found = await call(storage, 'sync', 'refused');
    for (const row of found) if (row.ours) report({key: `account-${row.id}`, signal: 'state', check: 'account-refused', code: row.ours});
    return found;
  };
  // Seen here before the person opens Settings. And what changed elsewhere (another computer, the phone) is read in: nothing else asks for it.
  if (!DEMO) {
    every(() => { rows().catch(() => {}); }, EVERY_MS)?.unref?.();
    // Why (3 Jan 2027, the owner's app): a Dismiss on the iPhone was in this copy within a minute and Jobs still offered Apply. `stood`: the account's place at the last read,
    // also moved by a read another run made meanwhile, so the open screens are told only when something changed.
    let stood = null;
    const read = () => { if (on() && !pause.moving()) Promise.resolve(call(storage, 'sync', 'pull')).then(now => {
      if (!now) return;
      if (now.moved || (stood !== null && now.upto !== stood)) getWindow()?.webContents.send('accountChanged');
      stood = now.upto;
    }).catch(() => {}); };
    read();
    every(read, READ_MS)?.unref?.();
    carrying({storage, every, call});   // the CV, letters, recordings and form answers made here go up (lib/account-carry.js)
  }
  /** The question before a Drop. Where it is the person's text, it can be copied first; copying asks again, so Drop is always its own press. */
  async function sure(text) {
    const buttons = [t('accountDevices.cancel'), ...(text ? [t('accountDevices.copy')] : []), t('accountDevices.drop')];
    for (;;) {
      const {response} = await dialog.showMessageBox(getWindow(), {popup: 'drop-change', type: 'warning', message: t('accountDevices.dropTitle'), detail: t('accountDevices.dropBody'), buttons, cancelId: 0, defaultId: 0});
      if (response === buttons.length - 1) return true;
      if (!response) return false;
      await copy(text);
    }
  }
  ipcMain.handle('accountRefused', () => rows().catch(() => []));
  ipcMain.handle('accountRefusedAct', async (_, id, what) => {
    if (DEMO || !on() || !['retry', 'drop', 'ok'].includes(what)) return {ok: false, message: t('accountDevices.offline')};
    try {
      const row = what === 'retry' ? null : (await call(storage, 'sync', 'refused')).find(each => each.id === Number(id));
      if (what === 'ok' && row?.why !== 'sent') return {ok: false, cancelled: true};
      if (what === 'drop' && !await sure(row?.text)) return {ok: false, cancelled: true};
      const done = await call(storage, 'sync', what === 'retry' ? 'retry' : 'drop', {id: Number(id)});
      return done ? {ok: true} : {ok: false, message: t('accountDevices.offline')};
    } catch { return {ok: false, message: t('accountDevices.offline')}; }
  });
}
