// The window's calls for a code a site e-mailed after Send: look at the page, put the person's code in, press Send (lib/code-step.js holds the step and its rules).
// Guard: test/unit/main/code-step.test.js.
import {createCodeStep} from './code-step.js';

/** codeLook(session), codeUse(session, code), codeSend(session): the window's calls. */
export function registerCodeStep({DEMO = false, ipcMain, ...parts}) {
  const step = createCodeStep(parts), id = session => String(session || '');
  ipcMain.handle('codeLook', (_, session) => (DEMO ? {asks: false} : step.look(id(session))));
  ipcMain.handle('codeUse', (_, session, code) => (DEMO ? {ok: false, why: 'demo'} : step.use(id(session), code)));
  ipcMain.handle('codeSend', (_, session) => (DEMO ? {ok: false, why: 'demo'} : step.send(id(session))));
}
