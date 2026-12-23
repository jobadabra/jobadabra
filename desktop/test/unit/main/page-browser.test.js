// Guard: safety — the page browser's own rules, without an engine (lib/page-browser/): nothing of the app's environment reaches it, code presses nothing beside another site's frame, and only this computer's pages open.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {FLAG, folderOf, isPageBrowser} from '../../../lib/page-browser/flag.js';
import {cleanEnv, command} from '../../../lib/page-browser/index.js';
import {holdsOtherSite, inputOf} from '../../../lib/page-browser/input.js';
import {localOnly} from '../../../lib/page-browser/local-only.js';

test('only the system\'s own names go to the second process, never a key or a setting', () => {
  const env = {PATH: '/bin', Path: 'C:\\bin', HOME: '/home/a', JOBADABRA_USER_DATA: '/x', ANTHROPIC_API_KEY: 'k', GH_TOKEN: 't', ELECTRON_RUN_AS_NODE: '1', ELECTRON_DISABLE_SANDBOX: '1', NODE_OPTIONS: '--inspect'};
  assert.deepEqual(cleanEnv(env), {PATH: '/bin', Path: 'C:\\bin', HOME: '/home/a'});
});

test('the app starts itself with the flag and the folder; a normal start is not a page browser', () => {
  const [file, args] = command({execPath: '/app', packaged: false, desktop: '/repo/desktop', folder: '/tmp/one'});
  assert.deepEqual([file, args[0]], ['/app', '/repo/desktop']);
  assert.equal(isPageBrowser(args), true);
  assert.equal(folderOf(args), '/tmp/one');
  assert.deepEqual(command({execPath: '/app', packaged: true, desktop: '/repo/desktop', folder: '/tmp/one'})[1][0], FLAG);
  assert.equal(isPageBrowser(['/app', '.', '--hidden']), false);
});

test('a frame of another site anywhere in the page stops every press; the page\'s own frames do not', () => {
  const page = {url: 'https://jobs.example.test/apply'};
  assert.equal(holdsOtherSite([page]), false);
  assert.equal(holdsOtherSite([page, {url: 'about:blank'}, {url: 'about:srcdoc'}, {url: 'https://jobs.example.test/inner'}]), false);
  assert.equal(holdsOtherSite([page, {url: 'https://jobs.example.test/inner'}, {url: 'https://check.example.org/box'}]), true);
  assert.equal(holdsOtherSite([page, {url: ''}]), true, 'a frame that has no address yet may be a check that is loading');
});

test('presses, keys and text are passed on as the engine\'s own; anything else is nothing', () => {
  assert.deepEqual(inputOf('Input.dispatchMouseEvent', {type: 'mousePressed', x: 10.4, y: 20.6, clickCount: 1}), {events: [{type: 'mouseDown', x: 10, y: 21, button: 'left', clickCount: 1}]});
  assert.deepEqual(inputOf('Input.dispatchKeyEvent', {type: 'keyDown', key: 'a', text: 'a', modifiers: 8}).events, [{type: 'keyDown', keyCode: 'a', modifiers: ['shift']}, {type: 'char', keyCode: 'a', modifiers: ['shift']}]);
  assert.deepEqual(inputOf('Input.insertText', {text: 'Alex'}), {insert: 'Alex'});
  for (const method of ['Runtime.evaluate', 'Page.navigate', 'Network.setUserAgentOverride', 'Input.dispatchTouchEvent']) assert.equal(inputOf(method, {}), null, method);
});

test('only addresses of this computer open', () => {
  for (const url of ['http://127.0.0.1:8080/a', 'http://localhost/a', 'https://[::1]/a', 'blob:http://localhost/x', 'about:blank']) assert.equal(localOnly(url), true, url);
  for (const url of ['https://example.com/', 'http://127.0.0.1.example.com/', 'http://localhost.example.com/', 'file:///etc/hosts', 'ftp://localhost/', 'not an address']) assert.equal(localOnly(url), false, url);
});
