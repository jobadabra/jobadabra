// The live view's core (desktop/ready-fill/live.mjs attachLive): frames out and the person's input in over a plain message channel (any client:
// the Mac app's screen now, a phone later), with the two bridges a hidden browser needs (B0, 28 Oct 2026): a native dropdown's list drawn by the
// viewer, and a file the app resolves. Nothing here presses anything on its own. Fakes only: no browser, no page, no file outside the test's folder.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import {attachLive, handoff, handoffOf, pageFacts, pressText, HOLDS, SLOT_OF} from '../../../ready-fill/live.mjs';

function fakes({nodeAt = () => null, evaluate = () => ({}), cookies = []} = {}) {
  const sent = [], calls = [], handlers = new Map();
  let onMessage = null, onClose = null;
  const channel = {send: message => sent.push(message), onMessage: fn => { onMessage = fn; }, onClose: fn => { onClose = fn; }};
  const objects = new Map();
  const cdp = {
    on: (event, fn) => handlers.set(event, fn),
    detach: async () => calls.push(['detach']),
    send: async (method, params = {}) => {
      calls.push([method, params]);
      if (method === 'Page.captureScreenshot') return {data: 'first-jpeg'};
      if (method === 'Page.getLayoutMetrics') return {cssVisualViewport: {clientWidth: 1280, clientHeight: 720}};
      if (method === 'Runtime.evaluate') return evaluate(params.expression);
      if (method === 'Network.getCookies') return {cookies};
      if (method === 'DOM.getNodeForLocation') { const node = nodeAt(params.x, params.y); return node ? {backendNodeId: node.id} : {}; }
      if (method === 'DOM.resolveNode') { objects.set(`obj-${params.backendNodeId}`, params.backendNodeId); return {object: {objectId: `obj-${params.backendNodeId}`}}; }
      if (method === 'Runtime.callFunctionOn') {
        const node = nodeAt.byId?.(objects.get(params.objectId));
        if (/closest\('select'\)/.test(params.functionDeclaration)) return {result: node?.select ? {objectId: params.objectId} : {subtype: 'null'}};
        if (/options\]\.map/.test(params.functionDeclaration)) return {result: {value: node.select}};
        if (/jobadabraUpload/.test(params.functionDeclaration)) return {result: {value: {slot: 'cv', label: 'Upload your CV'}}};
        return {result: {value: true}};
      }
      return {};
    },
  };
  return {channel, cdp, sent, calls, emit: (event, params) => handlers.get(event)?.(params), message: m => onMessage(m), close: () => onClose()};
}

const select = {id: 7, select: {label: 'Country', value: 'alpha', options: [{value: 'alpha', label: 'Alpha', disabled: false}, {value: 'gamma', label: 'Gamma', disabled: false}]}};
const at = (node) => Object.assign((x, y) => (x === 50 && y === 30 ? node : null), {byId: id => (id === node.id ? node : null)});

test('a press made as soon as the first picture shows reaches the page, also while its facts are still being read', async () => {
  let release;
  const f = fakes({evaluate: expression => (/__jobadabraHandsSeen/.test(expression) ? {} : new Promise(done => { release = () => done({}); }))});
  const attached = attachLive({...f.channel, send: message => { f.sent.push(message); if (message.kind === 'first') f.message({t: 'key', type: 'keyDown', key: 'x', text: 'x'}); }}, f.cdp);
  while (!release) await new Promise(setImmediate);
  await new Promise(setImmediate);
  assert.ok(f.calls.some(([method]) => method === 'Input.dispatchKeyEvent'), 'heard before the read of the page was over');
  release();
  await attached;
});

test('the first opening of a session starts at the first field; a later one keeps the place', async () => {
  const scrolls = async firstOpen => { const f = fakes(); await attachLive(f.channel, f.cdp, {firstOpen}); return f.calls.filter(([method, params]) => method === 'Runtime.evaluate' && /scrollIntoView\(\{block: 'start'/.test(params.expression)).length; };
  assert.equal(await scrolls(true), 1, 'first opening: one scroll to the first field');
  assert.equal(await scrolls(false), 0, 'later openings never move the page');
  assert.equal(await scrolls(undefined), 0, 'a viewer that does not say is left where it is');
});

test('frames go out as plain messages, each acknowledged; the first is a screenshot at once', async () => {
  const f = fakes();
  await attachLive(f.channel, f.cdp);
  assert.deepEqual([f.sent[0].kind, f.sent[0].w, f.sent[0].h], ['first', 1280, 720], 'the viewport size goes with the picture: a press maps back to the page');
  await f.emit('Page.screencastFrame', {data: 'jpeg-1', sessionId: 3, metadata: {deviceWidth: 1024, deviceHeight: 600}});
  // Why-changed: a frame took the screencast's metadata size (1024 x 600 here) — live press, owner live on 0.9.110, 24 Dec 2026 (e03f0dca): presses on such frames landed shifted; it is the viewport's.
  assert.deepEqual([f.sent.at(-1).kind, f.sent.at(-1).data, f.sent.at(-1).w, f.sent.at(-1).h], ['frame', 'jpeg-1', 1280, 720]);
  assert.ok(f.calls.some(([method, params]) => method === 'Page.screencastFrameAck' && params.sessionId === 3));
  assert.ok(f.calls.some(([method, params]) => method === 'Page.setInterceptFileChooserDialog' && params.enabled === true));
});

test('the person\'s mouse and keys reach the page; anything else never does', async () => {
  const f = fakes();
  await attachLive(f.channel, f.cdp);
  const before = f.calls.length;
  await f.message({t: 'mouse', type: 'mousePressed', x: 10, y: 20, button: 'left', clickCount: 1, buttons: 1});
  await f.message({t: 'key', key: 'a', text: 'a'});
  await f.message({t: 'eval', code: 'location="https://x.test"'});
  await f.message({t: 'press', text: 'Submit'});
  const after = f.calls.slice(before);
  assert.deepEqual(after.filter(([method]) => method.startsWith('Input.')).map(([method]) => method), ['Input.dispatchMouseEvent', 'Input.dispatchKeyEvent']);
  assert.equal(after.some(([method]) => method === 'Runtime.evaluate'), false, 'no message runs code in the page, and none presses a button by its words');
});

test('paste inserts text and plain numbers once, but does not insert formatted text into a number field', async () => {
  let field = {tagName: 'TEXTAREA'};
  const f = fakes({evaluate: expression => ({result: {value: runInNewContext(expression, {document: {activeElement: field}})}})});
  let edits = 0;
  // The initial facts read needs a viewport and DOM, which are outside this focused-control fixture.
  await attachLive(f.channel, f.cdp, {onEdited: () => { edits += 1; }});
  await f.message({t: 'paste', text: 'Alpha\nBeta'});
  field = {tagName: 'INPUT', type: 'number'};
  await f.message({t: 'paste', text: '1250'});
  await f.message({t: 'paste', text: 'USD 1,250 / year'});
  field = {tagName: 'BUTTON', type: 'submit'};
  await f.message({t: 'paste', text: 'no focused text field'});
  assert.deepEqual(f.calls.filter(([method]) => method === 'Input.insertText'), [
    ['Input.insertText', {text: 'Alpha\nBeta'}], ['Input.insertText', {text: '1250'}],
  ]);
  assert.deepEqual(f.sent.filter(message => message.kind === 'paste-rejected').map(message => message.reason), ['number', 'field']);
  assert.equal(edits, 2);
  f.close();
});

test('only input that can edit the page requests a recovery checkpoint', async () => {
  const f = fakes();
  let edits = 0;
  await attachLive(f.channel, f.cdp, {onEdited: () => { edits += 1; }});
  await f.message({t: 'key', key: 'a', text: 'a'});
  await f.message({t: 'key', key: 'Backspace'});
  await f.message({t: 'key', key: 'a', up: true});
  await f.message({t: 'mouse', type: 'mouseMoved', x: 20, y: 20});
  assert.equal(edits, 2);
  f.close();
});

test('a press on a native dropdown sends its options to the viewer instead of opening a list the hidden browser never draws', async () => {
  const f = fakes({nodeAt: at(select)});
  await attachLive(f.channel, f.cdp);
  await f.message({t: 'mouse', type: 'mousePressed', x: 50, y: 30, button: 'left', clickCount: 1, buttons: 1});
  await f.message({t: 'mouse', type: 'mouseReleased', x: 50, y: 30, button: 'left', clickCount: 1, buttons: 0});
  const shown = f.sent.find(message => message.kind === 'select');
  assert.deepEqual(shown.options.map(option => option.value), ['alpha', 'gamma']);
  assert.equal(shown.label, 'Country');
  assert.equal(f.calls.some(([method]) => method === 'Input.dispatchMouseEvent'), false, 'neither the press nor its release reaches the page');
  await f.message({t: 'choose', id: shown.id, value: 'gamma'});
  const set = f.calls.filter(([method]) => method === 'Runtime.callFunctionOn').at(-1)[1];
  assert.deepEqual(set.arguments, [{value: 'gamma'}]);
  assert.match(set.functionDeclaration, /dispatchEvent\(new Event\('change'/);
  const before = f.calls.length;
  await f.message({t: 'choose', id: shown.id, value: 'gamma'});
  assert.equal(f.calls.length, before, 'a pick is used once');
});

test('a press anywhere else is the person\'s press on the page', async () => {
  const f = fakes({nodeAt: at(select)});
  await attachLive(f.channel, f.cdp);
  await f.message({t: 'mouse', type: 'mousePressed', x: 5, y: 5, button: 'left', clickCount: 1, buttons: 1});
  assert.equal(f.sent.some(message => message.kind === 'select'), false);
  assert.ok(f.calls.some(([method]) => method === 'Input.dispatchMouseEvent'));
});

// Run 50726006330 (continue, 21 Dec 2026): the person's press on the file box asked for no file. The app sends a press and its release without waiting between them (liveInput), and a press
// first asks the page what is under it.
test('a release never overtakes its press while the page is still saying what is under the press', async () => {
  const f = fakes(), answers = [], own = f.cdp.send;
  f.cdp.send = (method, params) => (method === 'DOM.getNodeForLocation' ? new Promise(done => { answers.push(() => done({})); }) : own(method, params));
  await attachLive(f.channel, f.cdp);
  const mouse = type => f.message({t: 'mouse', type, x: 10, y: 20, button: 'left', clickCount: 1, buttons: type === 'mousePressed' ? 1 : 0});
  const said = [mouse('mousePressed'), mouse('mouseReleased'), f.message({t: 'key', key: 'a', text: 'a'})];
  await new Promise(setImmediate);   // whatever does not wait for the answer has gone by now
  answers.shift()();
  await Promise.all(said);
  assert.deepEqual(f.calls.filter(([method]) => method.startsWith('Input.')).map(([, params]) => params.type), ['mousePressed', 'mouseReleased', 'keyDown']);
});

test('a page that never says what is under a press holds nothing back for good; its late answer changes nothing', async t => {
  const f = fakes({nodeAt: at(select)}), late = [], own = f.cdp.send;
  f.cdp.send = (method, params) => (method === 'DOM.getNodeForLocation' && !late.length ? new Promise(done => { late.push(() => done({backendNodeId: 7})); }) : own(method, params));
  await attachLive(f.channel, f.cdp);
  t.mock.timers.enable({apis: ['setTimeout']});
  const mouse = type => f.message({t: 'mouse', type, x: 50, y: 30, button: 'left', clickCount: 1});
  const inputs = () => f.calls.filter(([method]) => method.startsWith('Input.')).map(([, params]) => params.type);
  const said = [mouse('mousePressed'), mouse('mouseReleased'), f.message({t: 'key', key: 'a', text: 'a'})];
  await new Promise(setImmediate);
  assert.deepEqual(inputs(), []);
  t.mock.timers.tick(2000);
  await Promise.all(said);
  assert.deepEqual(inputs(), ['mousePressed', 'mouseReleased', 'keyDown']);
  late[0]();
  await new Promise(setImmediate);
  assert.equal(f.sent.some(message => message.kind === 'select'), false, 'a list that came too late is not drawn');
  await mouse('mousePressed'); await mouse('mouseReleased');
  assert.equal(f.sent.filter(message => message.kind === 'select').length, 1, 'the next press on the dropdown works');
  assert.equal(inputs().length, 3);
});

test('the release of a press on a native dropdown is kept from the page also when it comes before the list', async () => {
  const f = fakes({nodeAt: at(select)});
  await attachLive(f.channel, f.cdp);
  const mouse = type => f.message({t: 'mouse', type, x: 50, y: 30, button: 'left', clickCount: 1});
  await Promise.all([mouse('mousePressed'), mouse('mouseReleased')]);
  assert.deepEqual(f.calls.filter(([method]) => method.startsWith('Input.')), []);
  await mouse('mouseReleased');
  assert.equal(f.calls.filter(([method]) => method.startsWith('Input.')).length, 1, 'only that one release is kept back');
});

test('a file chooser asks the viewer; only a path the app resolves is set, never one the viewer sends', async () => {
  const f = fakes();
  const resolveFile = choice => (choice === 'cv-2' ? '/app/data/cv/Fictional-CV-2.pdf' : null);
  const told = [];
  await attachLive(f.channel, f.cdp, {resolveFile, onFile: (slot, file) => told.push({...slot, file})});
  await f.emit('Page.fileChooserOpened', {backendNodeId: 41, mode: 'selectSingle'});
  const asked = f.sent.find(message => message.kind === 'file');
  assert.equal(asked.multiple, false);
  await f.message({t: 'file', id: asked.id, choice: '/etc/passwd'});
  assert.equal(f.calls.some(([method]) => method === 'DOM.setFileInputFiles'), false);
  await f.emit('Page.fileChooserOpened', {backendNodeId: 41, mode: 'selectSingle'});
  const again = f.sent.filter(message => message.kind === 'file').at(-1);
  await f.message({t: 'file', id: again.id, choice: 'cv-2'});
  const at = f.calls.findIndex(([method]) => method === 'DOM.setFileInputFiles');
  assert.ok(f.calls.findIndex(([, params]) => params?.functionDeclaration === HOLDS) > at, 'the input is marked as holding it, after it went in');
  assert.deepEqual(f.calls.filter(([method]) => method === 'DOM.setFileInputFiles').map(([, params]) => params), [{files: ['/app/data/cv/Fictional-CV-2.pdf'], backendNodeId: 41}]);
  assert.deepEqual(told, [{slot: 'cv', label: 'Upload your CV', alone: false, file: '/app/data/cv/Fictional-CV-2.pdf'}], 'the app hears which slot got it, only for a file that went in');
});

test('closing the channel stops the stream and lets the page go', async () => {
  const f = fakes();
  await attachLive(f.channel, f.cdp);
  f.close();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(f.calls.some(([method]) => method === 'Page.stopScreencast'));
  assert.ok(f.calls.some(([method]) => method === 'detach'));
});

// The page's facts (owner's live view design, 28 Oct 2026): the viewer frames the required fields still empty and counts the fields; the app's Submit stays off while one is left.
const facts = (left = 1) => ({fields: 12, filled: 12 - left, left: Array.from({length: left}, (_, i) => ({label: `Field ${i}`, x: 0.1, y: 0.2 * i, w: 0.8, h: 0.05})), active: ''});
test('the page\'s facts go out on attach, then after frames only when they change, read at most every half second', async () => {
  let now = facts(2), reads = 0;
  const f = fakes({evaluate: expression => { if (/jobadabraHandsSeen/.test(expression)) return {}; reads += 1; return {result: {value: now}}; }});   // the listener for the person's hands reads no facts
  await attachLive(f.channel, f.cdp);
  assert.deepEqual(f.sent.filter(message => message.kind === 'needs').map(message => message.left.length), [2]);
  for (let i = 0; i < 5; i += 1) await f.emit('Page.screencastFrame', {data: `jpeg-${i}`, sessionId: i});
  await new Promise(resolve => setTimeout(resolve, 650));
  assert.equal(reads, 2, 'five frames, one read');
  assert.equal(f.sent.filter(message => message.kind === 'needs').length, 1, 'the same facts are not sent again');
  now = facts(0);
  await f.emit('Page.screencastFrame', {data: 'jpeg-9', sessionId: 9});
  await new Promise(resolve => setTimeout(resolve, 650));
  assert.deepEqual(f.sent.filter(message => message.kind === 'needs').map(message => message.left.length), [2, 0]);
  f.close();
});

test('a page that cannot be read sends no facts, and the facts reader answers null for it', async () => {
  const f = fakes();
  await attachLive(f.channel, f.cdp);
  assert.equal(f.sent.some(message => message.kind === 'needs'), false);
  assert.equal(await pageFacts(f.cdp), null);
});

test('the app\'s Submit is one real press at the centre of the page\'s own button; a missing or covered button is never pressed', async () => {
  const pressed = fakes({evaluate: () => ({result: {value: {ok: true, x: 120, y: 340}}})});
  assert.deepEqual(await pressText(pressed.cdp, 'Envoyer'), {ok: true});
  const mouse = pressed.calls.filter(([method]) => method === 'Input.dispatchMouseEvent').map(([, params]) => [params.type, params.x, params.y]);
  assert.deepEqual(mouse, [['mouseMoved', 120, 340], ['mousePressed', 120, 340], ['mouseReleased', 120, 340]]);
  assert.match(pressed.calls.find(([method]) => method === 'Runtime.evaluate')[1].expression, /"Envoyer"/);
  for (const why of ['not_found', 'covered']) {
    const f = fakes({evaluate: () => ({result: {value: {ok: false, why}}})});
    assert.deepEqual(await pressText(f.cdp, 'Envoyer'), {ok: false, why});
    assert.equal(f.calls.some(([method]) => method === 'Input.dispatchMouseEvent'), false);
  }
});

test('Open in my browser from a hidden tab: the shape ready-handoff keeps, with only the cookies of the page\'s own address', async () => {
  const page = {url: 'https://jobs.example.test/apply/1', origin: 'https://jobs.example.test', local: [{name: 'draft', value: '1'}], session: {step: '2'},
    fields: [{id: 'first', name: 'first', type: 'text', value: 'Ada'}], files: [{slot: 'cv', name: 'Fictional-CV.pdf', size: 10}]};
  const cookie = {name: 'sid', value: 'fictional', domain: 'jobs.example.test', path: '/', secure: true, httpOnly: true, sameSite: 'Lax', expires: -1};
  const f = fakes({evaluate: () => ({result: {value: page}}), cookies: [cookie]});
  const made = await handoffOf(f.cdp);
  assert.deepEqual(made, {url: page.url, storage: {cookies: [cookie], origins: [{origin: page.origin, localStorage: page.local}]}, sessionStorage: {step: '2'}, snapshot: {fields: page.fields, files: page.files}});
  assert.deepEqual(f.calls.find(([method]) => method === 'Network.getCookies')[1], {urls: [page.url]});
  assert.equal(await handoffOf(fakes().cdp), null, 'a page that cannot be read hands nothing off');
});

test('the cloud handoff evaluates the snapshot in the held page and retains its field, file and session data', async () => {
  const url = 'https://jobs.example.test/apply/1', storage = {cookies: [], origins: []};
  const field = {id: 'amount', type: 'number', value: '82', getAttribute: () => 'Amount'};
  const file = {id: 'resume', files: [{name: 'fictional.pdf', size: 5}]};
  const sessionStorage = {stage: 'two'};
  const page = {url: () => url, context: () => ({storageState: async () => storage}),
    evaluate: async expression => runInNewContext(typeof expression === 'function' ? `(${expression})()` : expression, {
      document: {querySelectorAll: selector => selector === 'input[type=file]' ? [file] : [field]},
      location: {href: url, origin: new URL(url).origin}, localStorage: {}, sessionStorage,
    })};
  const kept = await handoff(page);
  assert.deepEqual(JSON.parse(JSON.stringify(kept)), {url, storage, sessionStorage, snapshot: {
    fields: [{id: 'amount', type: 'number', value: '82', label: 'Amount', ours: false, declares: '', shown: ''}], files: [{slot: 'resume', label: '', name: 'fictional.pdf', size: 5}],
  }});
});

test('the edit read keeps an actual required clear and filters rejected or hidden values without reading storage', async () => {
  const control = (id, flags = {}) => ({id, type: 'number', value: '', validity: {valid: false, badInput: false}, getClientRects: () => [1],
    getAttribute: () => null, ...flags});
  const fields = [control('clear'), control('accepted', {value: '8', validity: {valid: true}}), control('bad-number', {validity: {badInput: true}}),
    control('out-of-range', {value: '99'}), control('hidden', {getClientRects: () => []}), control('login-code', {autocomplete: 'one-time-code'}),
    control('read-only', {readOnly: true})];
  const url = 'https://jobs.example.test/apply/1';
  const f = fakes({evaluate: expression => ({result: {value: runInNewContext(expression, {
    document: {querySelectorAll: () => fields}, getComputedStyle: () => ({visibility: 'visible'}), location: {href: url},
  })}})});
  const edit = await handoffOf(f.cdp, {edits: true});
  assert.deepEqual(JSON.parse(JSON.stringify(edit.snapshot.fields.map(({id, value}) => [id, value]))), [['clear', ''], ['accepted', '8']]);
  assert.deepEqual(f.calls.map(([method]) => method), ['Runtime.evaluate']);
});

// B follow-up 3 (28 Oct 2026): fields inside a frame were not counted, so an iframe form read "0 fields" and Submit's floor saw nothing.
function framed({frames, failing = []}) {
  const main = {address: 'x.test/apply', fields: 1, filled: 1, left: [], active: ''};
  const sent = [];
  const cdp = {send: async (method, params = {}) => {
    sent.push(method);
    if (method === 'Page.getFrameTree') return {frameTree: {frame: {id: 'top'}, childFrames: frames.map(id => ({frame: {id}}))}};
    if (method === 'Runtime.evaluate' && params.contextId) return {result: {value: failing.includes(params.contextId) ? undefined : {fields: 3, filled: 1, left: [{label: 'Email', x: 0.1, y: 0.5, w: 0.5, h: 0.1}], active: 'Email'}}};
    if (method === 'Runtime.evaluate') return {result: {value: /innerWidth \|\| 1, innerHeight/.test(params.expression) ? [1000, 800] : main}};
    if (method === 'DOM.getFrameOwner') return {backendNodeId: 5};
    if (method === 'DOM.getBoxModel') return {model: {content: [100, 200, 500, 200, 500, 600, 100, 600]}};
    if (method === 'Page.createIsolatedWorld') return {executionContextId: params.frameId};
    return {};
  }};
  return {cdp, sent};
}

test('a frame\'s fields are added and its empty required boxes are mapped onto the main picture', async () => {
  const {cdp} = framed({frames: ['f1']});
  const facts = await pageFacts(cdp);
  assert.equal(facts.fields, 4);
  assert.equal(facts.filled, 2);
  assert.equal(facts.active, 'Email', 'the frame\'s field being typed in shows when the page has none');
  // frame at (100,200) 400x400 inside a 1000x800 page: x = (100 + .1*400)/1000, y = (200 + .5*400)/800, w = .5*400/1000, h = .1*400/800
  assert.deepEqual(facts.left, [{label: 'Email', x: 0.14, y: 0.5, w: 0.2, h: 0.05}]);
});

test('a frame that cannot be read is skipped, and a page without frames makes no frame call', async () => {
  const skipped = await pageFacts(framed({frames: ['f1', 'f2'], failing: ['f1']}).cdp);
  assert.equal(skipped.fields, 4, 'only the readable frame is added');
  const none = framed({frames: []});
  assert.equal((await pageFacts(none.cdp)).fields, 1);
  assert.equal(none.sent.some(method => /^(DOM|Page\.createIsolatedWorld)/.test(method)), false);
});

// Gitar on #2354 (28 Oct 2026): a world per frame per read piled up in the hidden browser, and an iframe on another site (its own process) was never listed under the page.
test('a frame\'s world is made once and kept across reads; a stale one is made again', async () => {
  const {cdp, sent} = framed({frames: ['f1']});
  const frames = {worlds: new Map()};
  await pageFacts(cdp, frames);
  await pageFacts(cdp, frames);
  assert.equal(sent.filter(method => method === 'Page.createIsolatedWorld').length, 1, 'two reads, one world');
  const stale = framed({frames: ['f1']});
  const real = stale.cdp.send;
  let first = true;
  stale.cdp.send = async (method, params) => { if (method === 'Runtime.evaluate' && params.contextId && first) { first = false; throw new Error('Cannot find context'); } return real(method, params); };
  const worlds = new Map([['f1', 'old-context']]);
  assert.equal((await pageFacts(stale.cdp, {worlds})).fields, 4, 'the stale world is replaced and the read succeeds');
  assert.equal(worlds.get('f1'), 'f1', 'the new world is the one kept');
  const gone = new Map([['f1', 'x'], ['f9', 'y']]);
  await pageFacts(framed({frames: ['f1']}).cdp, {worlds: gone});
  assert.deepEqual([...gone.keys()], ['f1'], 'a frame that left the page loses its world');
});

test('an iframe in its own process is read over its own session and placed by the parent\'s box for it', async () => {
  const {cdp, sent} = framed({frames: []});
  const own = {send: async (method, params) => { assert.equal(method, 'Runtime.evaluate'); assert.equal(params.contextId, undefined, 'its own main world, no isolated world'); return {result: {value: {fields: 2, filled: 0, left: [{label: 'Phone', x: 0, y: 0, w: 1, h: 0.25}], active: ''}}}; }};
  const facts = await pageFacts(cdp, {targets: async () => [{id: 'oopif', cdp: own}]});
  assert.equal(facts.fields, 3);
  assert.deepEqual(facts.left, [{label: 'Phone', x: 0.1, y: 0.25, w: 0.4, h: 0.125}]);
  assert.equal(sent.includes('Page.createIsolatedWorld'), false);
  const broken = await pageFacts(cdp, {targets: async () => [{id: 'oopif', cdp: {send: async () => { throw new Error('gone'); }}}]});
  assert.equal(broken.fields, 1, 'an unreadable iframe is skipped');
});

// Codex and Claude review on #5031: a CV the person removed live was never read (the edit read had no files), and a reload could pass for a removal.
test('a file input that held a file and is empty now says emptied, on the edit read too; a new input says nothing', async () => {
  const url = 'https://jobs.example.test/apply/1', input = {id: 'resume', files: [{name: 'cv.pdf', size: 5}], getAttribute: () => null};
  let inputs = [input];
  const context = {document: {querySelectorAll: selector => (selector === 'input[type=file]' ? inputs : [])}, getComputedStyle: () => ({visibility: 'visible'}), location: {href: url, origin: new URL(url).origin}, localStorage: {}, sessionStorage: {}};
  const f = fakes({evaluate: expression => ({result: {value: runInNewContext(expression, context)}})});
  const files = async () => JSON.parse(JSON.stringify((await handoffOf(f.cdp, {edits: true})).snapshot.files.map(({slot, name, emptied}) => [slot, name, !!emptied])));
  assert.deepEqual(await files(), [['resume', 'cv.pdf', false]]);
  input.files = [];
  assert.deepEqual(await files(), [['resume', '', true]], 'the person removed it');
  assert.deepEqual(await files(), [['resume', '', true]], 'said again: a read that failed loses nothing');
  context.document.body = {innerText: 'Uploaded: cv.pdf'};
  assert.deepEqual(await files(), [['resume', '', false]], 'the site took the file and reset its input');
  delete context.document.body;
  assert.deepEqual(await files(), [['resume', '', true]], 'then the person removes what the page showed');
  const stay = async () => (await handoffOf(f.cdp, {edits: true})).snapshot.files[0].emptied, first = await stay();
  assert.equal(await stay(), first, 'one stay, one id');
  input.files = [{name: 'cv.pdf', size: 5}]; await files(); input.files = [];
  assert.notEqual(await stay(), first, 'a file back in is a new stay');
  input.files = [{name: 'cv.pdf', size: 5}]; await files();
  // Codex on #5031: chosen in the live view and removed as the next action, with no read between.
  const picked = {id: 'resume', files: [{name: 'mine.pdf', size: 5}], getAttribute: () => null};
  inputs = [picked];
  runInNewContext(`(${HOLDS})`, context).call(picked);
  picked.files = [];
  assert.deepEqual(await files(), [['resume', '', true]], 'chosen, then removed at once');
  inputs = [{id: 'resume', files: [], getAttribute: () => null}];
  assert.deepEqual(await files(), [['resume', '', false]], 'a page that loaded again has a new input');
});

test('a chosen file\'s slot says whether its id is the only one on the page', () => {
  const inputs = [{id: 'cv'}, {name: 'files[]'}, {name: 'files[]'}, {}], document = {querySelectorAll: () => inputs};
  const slotOf = runInNewContext(`(${SLOT_OF})`, {});
  assert.deepEqual(inputs.map(input => slotOf.call(Object.assign(input, {ownerDocument: document})).alone), [true, false, false, false]);
});

// Why (A170, safety, 0.9.93): the page scrolled after the picture the person pressed on, and the press hit Submit. The press says where its picture was; a page that is elsewhere takes nothing.
test('a press on a picture the page has since scrolled away from never reaches the page, nor does its release', async () => {
  const f = fakes(), at = {t: 'mouse', x: 10, y: 20, button: 'left', clickCount: 1, buttons: 1};
  const send = f.cdp.send;
  let pageY = 300;
  f.cdp.send = async (method, params) => (method === 'Page.getLayoutMetrics' ? {cssVisualViewport: {pageX: 0, pageY, clientWidth: 800, clientHeight: 600}} : send(method, params));
  await attachLive(f.channel, f.cdp);
  const mice = () => f.calls.filter(([method]) => method === 'Input.dispatchMouseEvent').length;
  const settle = () => new Promise(resolve => setImmediate(resolve));
  f.message({...at, type: 'mousePressed', sx: 0, sy: 0}); f.message({...at, type: 'mouseReleased'});
  for (let i = 0; i < 50; i++) await settle();
  assert.equal(mice(), 0, 'the page scrolled 300 px since that picture');
  assert.deepEqual(f.sent.filter(m => m.kind === 'moved').length, 1, 'the viewer is told');
  f.message({...at, type: 'mousePressed', sx: 0, sy: 300}); f.message({...at, type: 'mouseReleased'});
  for (let i = 0; i < 50; i++) await settle();
  assert.equal(mice(), 2, 'a press on the page as it stands goes through');
});

// A226 (owner's app.log, 23 Dec 2026): every press after a scroll was dropped while fresh pictures arrived, and the log held neither of the two places. A drop now says both, and the viewer gets a
// fresh picture that carries the place the guard reads, at once.
test('A226: a dropped press says where its picture and the page stood, and a fresh picture follows at once', async () => {
  const f = fakes(), at = {t: 'mouse', x: 10, y: 20, button: 'left', clickCount: 1, buttons: 1}, said = [];
  const send = f.cdp.send;
  f.cdp.send = async (method, params) => (method === 'Page.getLayoutMetrics' ? {cssVisualViewport: {pageX: 0, pageY: 2137, clientWidth: 800, clientHeight: 600}}
    : method === 'Page.captureScreenshot' ? {data: 'now'} : send(method, params));
  await attachLive(f.channel, f.cdp, {watchPress: () => (why, place) => said.push([why, place])});
  const before = f.sent.filter(m => m.kind === 'first').length;
  f.message({...at, type: 'mousePressed', sx: 0, sy: 2041}); f.message({...at, type: 'mouseReleased'});
  for (let i = 0; i < 50; i++) await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(said, [['page-scrolled', {pictureX: 0, pictureY: 2041, pageX: 0, pageY: 2137}]]);
  const fresh = f.sent.filter(m => m.kind === 'first').slice(before);
  assert.deepEqual(fresh.map(m => [m.data, m.sy]), [['now', 2137]]);
  assert.equal(f.calls.filter(([method]) => method === 'Input.dispatchMouseEvent').length, 0, 'the press still never reaches the page');
});

// A226 (23 Dec 2026): the screencast says scroll 0 while the page stands at 900. A picture's place is the page's own reading, the same before and after its capture; else null, and a press on it goes nowhere.
test('A226: a picture’s place is the page’s reading around its capture, and a scroll in between proves none', async () => {
  const f = fakes(), at = {t: 'mouse', x: 10, y: 20, button: 'left', clickCount: 1, buttons: 1}, said = [];
  const send = f.cdp.send;
  let pageY = 0, scrollDuringShot = 0;
  f.cdp.send = async (method, params) => {
    if (method === 'Page.getLayoutMetrics') return {cssVisualViewport: {pageX: 0, pageY, clientWidth: 800, clientHeight: 600}};
    if (method === 'Page.captureScreenshot') { pageY += scrollDuringShot; return {data: 'shot'}; }
    return send(method, params);
  };
  await attachLive(f.channel, f.cdp, {watchPress: () => why => said.push(why || 'sent')});
  const frame = () => f.emit('Page.screencastFrame', {data: 'x', sessionId: 1, metadata: {scrollOffsetY: 0, timestamp: Date.now() / 1000 + 1}});
  const last = () => f.sent.filter(m => m.kind === 'frame' || m.kind === 'first').at(-1);
  const turns = async () => { for (let i = 0; i < 50; i++) await new Promise(resolve => setImmediate(resolve)); };
  pageY = 900;
  await frame();
  assert.deepEqual([last().sy], [null], 'the page moved since the last reading: no place for this frame');
  await frame();
  assert.deepEqual([last().sy], [900], 'still, read before and after: the page’s own place, not the screencast’s 0');
  await f.emit('Page.screencastFrame', {data: 'old', sessionId: 2, metadata: {timestamp: 1}});
  assert.equal(last().sy, null, 'captured before the reading it would borrow');
  scrollDuringShot = 100;
  f.message({...at, type: 'mousePressed', sx: null, sy: null}); f.message({...at, type: 'mouseReleased'});
  await turns();
  assert.deepEqual(said, ['picture-unsettled']);
  assert.equal(last().sy, null, 'a scroll while the fresh picture was taken: it carries no place');
  f.message({...at, type: 'mousePressed', sx: 0, sy: 900}); f.message({...at, type: 'mouseReleased'});
  await turns();
  assert.equal(f.calls.filter(([method]) => method === 'Input.dispatchMouseEvent').length, 0, 'neither press reached the page');
  f.close();
});

// A170: a press is held against where the page stands; a page that cannot say takes nothing, however good the picture was.
test('A226: a press on a proven picture is not sent when the page cannot say where it is', async () => {
  const f = fakes(), at = {t: 'mouse', x: 10, y: 20, button: 'left', clickCount: 1, buttons: 1}, said = [];
  const send = f.cdp.send;
  let fails = false;
  f.cdp.send = async (method, params) => { if (method === 'Page.getLayoutMetrics' && fails) throw new Error('gone'); return send(method, params); };
  await attachLive(f.channel, f.cdp, {watchPress: () => why => said.push(why || 'sent')});
  fails = true;
  f.message({...at, type: 'mousePressed', sx: 0, sy: 0}); f.message({...at, type: 'mouseReleased'});
  for (let i = 0; i < 50; i++) await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(said, ['page-unread']);
  assert.equal(f.calls.filter(([method]) => method === 'Input.dispatchMouseEvent').length, 0);
  f.close();
});

