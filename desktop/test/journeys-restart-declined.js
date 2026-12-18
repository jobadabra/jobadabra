// The owner's screenshot of 18 Dec 2026 (via coordinator 27), registered by journeys.test.js: "Restart to get 1 fix", then Keep working at the quit guard, and the sidebar stayed on
// "Restarting…" for good. The real restarter and build handlers: the declined restart answers cancelled, the button comes back, and a later quit relaunches nothing.
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {test} from 'node:test';
import {registerBuildHandlers} from '../lib/build-handlers.js';
import {createRestarter} from '../lib/restart.js';
import {restartOutcome} from '../renderer/build-restart.js';

test('scenario: Restart, then Keep working at the quit guard, puts the button back and arms nothing', async () => {
  const app = new EventEmitter(), relaunched = [];
  app.relaunch = () => relaunched.push(1); app.quit = () => {}; app.exit = () => {};
  const restarter = createRestarter({app}), handlers = {};
  registerBuildHandlers({app, ipcMain: {handle: (name, fn) => { handlers[name] = fn; }}, restartApp: reason => restarter.askRestart(reason), FROM_SOURCE: true, repo: '/r', packaged: null,
    head: () => ({commit: 'abc1234', time: ''}), count: () => ({ahead: 1})});
  const press = handlers.restartApp();
  restarter.cancel();   // the quit guard's Keep working (main.js onCancel)
  assert.equal(restartOutcome(await press), 'back', 'the button is put back, with no error');
  app.emit('will-quit');
  assert.equal(relaunched.length, 0, 'a later ordinary quit relaunches nothing');
});
