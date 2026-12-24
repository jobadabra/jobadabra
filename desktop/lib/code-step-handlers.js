// The window's calls for a code a site e-mailed after Send: look at the page, put the person's code in, press Send (lib/code-step.js holds the step and its rules).
// Guard: test/unit/main/code-step.test.js.
import {codeAsked, createCodeStep, setPageBoxes} from './code-step.js';
import {stateWords} from './background-apply-words.js';

/** codeLook(session), codeUse(session, code), codeSend(session): the window's calls. */
export function registerCodeStep({DEMO = false, ipcMain, terminals, ...parts}) {
  const recordOf = session => terminals.record(session);
  // The drawer's own look found the code, or saw it gone: the row says the same at once.
  const told = session => {
    const record = recordOf(session);
    if (!record?.background) return;
    record.background = {...record.background, codeAsked: codeAsked(session)};
    terminals.report(session, {event: 'note', message: stateWords(record.background)});
  };
  const step = createCodeStep({background: session => recordOf(session)?.background, told, ...parts}), id = session => String(session || '');
  setPageBoxes(step.boxes);
  ipcMain.handle('codeLook', (_, session) => (DEMO ? {asks: false} : step.look(id(session))));
  ipcMain.handle('codeUse', (_, session, code) => (DEMO ? {ok: false, why: 'demo'} : step.use(id(session), code)));
  ipcMain.handle('codeSend', (_, session) => (DEMO ? {ok: false, why: 'demo'} : step.send(id(session))));
}
