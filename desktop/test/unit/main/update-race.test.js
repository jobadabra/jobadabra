// Guard: release — the owner's 0.9.68 → 0.9.71 update (18 Dec 2026, app.log): "Check for Updates…" showed two pop-ups one after another, and an install still downloading was judged
// "did not take effect" by the next 5-minute check, so the second pop-up's Update now sent the person to the download page. Plays that log on lib/app-updates.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createAppUpdates} from '../../../lib/app-updates.js';

const OFFER = {version: '0.9.71', name: '0.9.71', url: 'https://github.com/x/0.9.71', beta: true};

function harness(settings = {betaChannel: true}, win = null) {
  const sent = [], boxes = [];
  let release, installs = 0;
  const downloading = new Promise(resolve => { release = resolve; });
  const updater = {
    check: async () => ({...OFFER}),
    install: async (offer, {onStep}) => { installs += 1; onStep('Downloading…'); await downloading; },   // held "Downloading…" until the test lets it go
    windowsExplanation: () => ({}),
  };
  const updates = createAppUpdates({Menu: {setApplicationMenu: () => {}, buildFromTemplate: () => ({})}, track: () => {}, getTelemetry: () => null, getWindow: () => win,
    dialog: {showMessageBox: async (_parent, box) => { boxes.push(box.popup); return {response: 1}; }},   // the menu's answer, "Later"
    toWindow: (name, value) => sent.push([name, value]), updater,
    app: {isPackaged: true, getVersion: () => '0.9.68', getPath: () => '/x', quit: () => {}, name: 'Jobadabra'},
    getStorage: () => ({settings: () => settings, saveSettings: patch => Object.assign(settings, patch)})});
  return {updates, settings, sent, boxes, finish: () => release(), installs: () => installs};
}

test('the menu\'s check marks the version as told, so the window\'s automatic pop-up never opens beside the menu\'s dialog', async () => {
  const {updates, settings, sent, boxes} = harness();
  await updates.checkForUpdatesNow();
  assert.deepEqual(boxes, ['update-ready'], 'the menu answers with its one dialog');
  assert.equal(settings.updateTold, '0.9.71', 'the window\'s claim for 0.9.71 now answers false (lib/app-meta-handlers.js updateTold)');
  assert.ok(sent.some(([name]) => name === 'update'), 'the sidebar still shows the Update button');
});

test('with the window open, the menu\'s check opens the window\'s own pop-up (its link says what is new), never a second question', async () => {
  let shown = 0;
  const {updates, sent, boxes, installs} = harness(undefined, {isDestroyed: () => false, show: () => { shown += 1; }});
  await updates.checkForUpdatesNow();
  assert.deepEqual([boxes, shown, installs()], [[], 1, 0]);
  assert.deepEqual(sent.map(([name]) => name).filter(name => name === 'update' || name === 'updateShow'), ['update', 'updateShow'], 'the offer first, then the pop-up');
});

test('with the window still loading, the menu\'s check asks in its own box: a press is never met by silence', async () => {
  const {updates, sent, boxes} = harness(undefined, {isDestroyed: () => false, show: () => {}, webContents: {isLoading: () => true}});
  await updates.checkForUpdatesNow();
  assert.ok(boxes.length >= 1, 'the native answer');
  assert.ok(!sent.some(([name]) => name === 'updateShow'));
});

test('a check during a running install never judges it "did not take effect", and a second Update now joins the first', async () => {
  const {updates, finish, installs} = harness();
  await updates.checkForUpdate(true);                 // 16:17:29 available: 0.9.71
  const first = updates.installUpdate();              // 16:17:30 install 0.9.71 over 0.9.68: started, Downloading…
  const {offer} = await updates.checkForUpdate();     // 16:17:46 the 5-minute check, still downloading
  assert.ok(!offer.failedBefore, 'an install this run started is not a past one that failed');
  const second = updates.installUpdate();             // 16:17:53 the other pop-up's Update now
  finish();
  const [a, b] = await Promise.all([first, second]);
  assert.equal(installs(), 1, 'one install at a time');
  assert.ok(a.ok && b.ok && !b.manual, 'never sent to the download page');
});

test('after a restart on the same version, the install still reads as not taken (the download page, as before)', async () => {
  const {updates} = harness({betaChannel: true, updateTried: {to: '0.9.71', from: '0.9.68'}});
  const {offer} = await updates.checkForUpdate();
  assert.equal(offer.failedBefore, true);
});
