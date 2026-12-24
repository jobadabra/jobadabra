// Guard: safety — the page browser's own rules, without an engine (lib/page-browser/): nothing of the app's environment reaches it, code presses nothing beside another site's frame, and only this computer's pages open.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {FLAG, folderOf, isPageBrowser} from '../../../lib/page-browser/flag.js';
import {cleanEnv, command} from '../../../lib/page-browser/index.js';
import {holdsOtherSite, inputOf} from '../../../lib/page-browser/input.js';
import {LIVE_CALLS, LIVE_EVENTS} from '../../../lib/page-browser/live-calls.js';
import {localOnly, pageAddress} from '../../../lib/page-browser/local-only.js';
import {MARGIN, boxOf, inOtherSite, otherSites, pressAt} from '../../../lib/page-browser/press-rule.js';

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

test('with the live view: a press on or beside another site\'s frame is refused, one on the page\'s own controls passes, and an unreadable frame stops every press', () => {
  const frame = {x: 100, y: 400, width: 300, height: 80};
  assert.equal(pressAt({x: 50, y: 100}, [frame]).ok, true);
  assert.equal(pressAt({x: 200, y: 440}, [frame]).ok, false, 'on the frame');
  assert.equal(pressAt({x: 100 - MARGIN, y: 400 - MARGIN}, [frame]).ok, false, 'on the margin around it');
  assert.equal(pressAt({x: 100 - MARGIN - 1, y: 440}, [frame]).ok, true, 'just past the margin');
  assert.equal(pressAt({x: 50, y: 100}, [frame, null]).ok, false, 'a frame whose place cannot be read');
  assert.deepEqual(boxOf([10, 20, 110, 20, 110, 60, 10, 60]), {x: 10, y: 20, width: 100, height: 40});
  assert.equal(boxOf([1, 2]), null);
});

test('the frames of another site are found at any depth, each placed by the page\'s own frame around it', () => {
  const at = (id, url, childFrames = []) => ({frame: {id, url}, childFrames});
  const tree = at('main', 'https://jobs.example.test/apply', [at('own', 'https://jobs.example.test/inner', [at('deep', 'https://check.example.org/box')]), at('blank', 'about:blank'), at('check', 'https://check.example.org/b'), at('loading', '')]);
  assert.deepEqual(otherSites(tree), [{id: 'deep', holder: 'own'}, {id: 'check', holder: 'check'}, {id: 'loading', holder: 'loading'}]);
  const page = {url: 'https://jobs.example.test/apply'}, own = {url: 'https://jobs.example.test/inner', parent: page};
  assert.equal(inOtherSite({url: 'https://check.example.org/box', parent: own}, page), true);
  assert.equal(inOtherSite({url: 'about:blank', parent: {url: 'https://check.example.org/b', parent: page}}, page), true, 'a blank frame inside a check is the check');
  assert.equal(inOtherSite(own, page), false);
  assert.equal(inOtherSite(page, page), false);
});

test('the live view passes only the calls the app\'s live view makes', () => {
  const live = fs.readFileSync(new URL('../../../ready-fill/live.mjs', import.meta.url), 'utf8');
  const made = new Set([...live.matchAll(/'((?:Page|Runtime|Input|DOM|Network)\.[a-zA-Z]+)'/g)].map(each => each[1]).filter(method => !LIVE_EVENTS.has(method)));
  assert.deepEqual([...LIVE_CALLS].filter(method => !made.has(method)), [], 'a call the live view does not make');
  for (const method of ['Target.createTarget', 'Browser.close', 'Network.setUserAgentOverride', 'Emulation.setUserAgentOverride', 'Page.navigate', 'Storage.clearDataForOrigin']) assert.equal(LIVE_CALLS.has(method), false, method);
});

test('a real site opens only when the app asks for a job held at a check, and never a file or another scheme', () => {
  assert.equal(pageAddress('https://jobs.example.test/apply'), false, 'not asked: this computer only');
  assert.equal(pageAddress('http://127.0.0.1:9/form'), true);
  assert.equal(pageAddress('https://jobs.example.test/apply', true), true);
  for (const address of ['file:///etc/passwd', 'ftp://example.test/x', 'javascript:alert(1)', 'not an address']) assert.equal(pageAddress(address, true), false, address);
});
