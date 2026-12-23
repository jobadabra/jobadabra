// Background Apply browser ownership: create an unfocused normal window in the hidden browser and reveal the same persisted session for manual handoff.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundSession} from '../../../../extension/background-session.mjs';

const parseMark = url => new URL(url).hash.match(/(?:^#|&)jobpilotto-fill=([^&]+)/)?.[1] || '';

function browser() {
  let next = 1, stored = {}, shown = [];
  const windows = new Map(), tabs = new Map();
  const chrome = {
    storage: {local: {get: async key => ({[key]: stored[key]}), set: async value => { stored = {...stored, ...value}; }}},
    tabs: {query: async () => [...tabs.values()], get: async id => tabs.get(id) || null},
    windows: {
      create: async options => {
        // Why (2026-10-28, measured): a minimized headless tab repainted 2 of 5 page changes, a normal unfocused one all 5; the live view needs every frame.
        assert.notEqual(options.state, 'minimized');
        assert.equal(options.focused, false);
        const id = next++, tab = {id: next++, windowId: id, url: options.url};
        tabs.set(tab.id, tab);
        const win = {id, state: options.state, tabs: [tab]}; windows.set(id, win); return win;
      },
      get: async id => windows.get(id),
      update: async (id, options) => { shown.push({id, ...options}); return windows.get(id) || null;},
    },
  };
  return {chrome, shown, windows, tabs};
}

test('Background and Full automation create one unfocused session and reveal that same session on request', async () => {
  for (const mode of ['fill', 'auto']) {
    const fake = browser(), run = createBackgroundSession({chrome: fake.chrome, parseMark});
    const created = await run.start({session: `s-${mode}`, url: `https://jobs.example.test/app#jobpilotto-fill=s-${mode}`, mode});
    assert.equal(created.ok, true);
    assert.equal(created.reused, false);
    assert.equal(await run.start({session: `s-${mode}`, url: `https://jobs.example.test/app#jobpilotto-fill=s-${mode}`, mode}).then(result => result.reused), true);
    assert.equal(await run.reveal(`s-${mode}`), true);
    assert.deepEqual(fake.shown, [{id: created.window, state: 'normal', focused: true}]);
  }
});

test('manual override survives runner recreation and challenge resolution cannot resume automation', async () => {
  const fake = browser(), args = {session: 'captcha-job', url: 'https://jobs.example.test/app#jobpilotto-fill=captcha-job', mode: 'auto'};
  let run = createBackgroundSession({chrome: fake.chrome, parseMark});
  await run.start(args);
  assert.equal(await run.mayContinue(args.session), true);
  assert.equal(await run.requireManual(args.session, 'captcha'), true);
  run = createBackgroundSession({chrome: fake.chrome, parseMark});
  assert.equal(await run.start(args).then(result => result.manualRequired), true);
  assert.equal(await run.mayContinue(args.session), false);
  assert.equal(await run.reveal(args.session), true);
});

test('invalid mode or session mark fails closed before creating a browser window', async () => {
  const fake = browser(), run = createBackgroundSession({chrome: fake.chrome, parseMark});
  assert.equal((await run.start({session: 's1', url: 'https://jobs.example.test/app#jobpilotto-fill=s1', mode: 'check'})).ok, false);
  assert.equal((await run.start({session: 's1', url: 'https://jobs.example.test/app#jobpilotto-fill=s2', mode: 'fill'})).ok, false);
  assert.equal(fake.windows.size, 0);
});

test('two concurrent extension polls cannot create two windows for the same marked application', async () => {
  const fake = browser(), run = createBackgroundSession({chrome: fake.chrome, parseMark});
  const command = {session: 'race', url: 'https://jobs.example.test/app#jobpilotto-fill=race', mode: 'fill'};
  await Promise.all([run.start(command), run.start(command)]);
  assert.equal(fake.windows.size, 1);
});

test('a challenge after any observed form is runtime even when its new page has no form; unexpected accounts hand off before filling', async () => {
  const fake = browser(), run = createBackgroundSession({chrome: fake.chrome, parseMark});
  const args = {session: 'phase', url: 'https://jobs.example.test/app#jobpilotto-fill=phase', mode: 'auto'};
  await run.start(args);
  assert.equal(await run.observe('phase', 'no-form', true), 'captcha_preflight');
  assert.equal(await run.observe('phase', 'form', false), '');
  const restarted = createBackgroundSession({chrome: fake.chrome, parseMark});
  assert.equal(await restarted.observe('phase', 'no-form', true), 'captcha_runtime');
  assert.equal(await restarted.observe('phase', 'account', false), 'sign_in_required');
});

test('cancel never closes a recycled tab id belonging to another application', async () => {
  const fake = browser(), run = createBackgroundSession({chrome: fake.chrome, parseMark});
  const created = await run.start({session: 'close', url: 'https://jobs.example.test/app#jobpilotto-fill=close', mode: 'fill'});
  let closed = false;
  fake.chrome.tabs.remove = async () => { closed = true; };
  fake.tabs.get(created.tab).url = 'https://jobs.example.test/other#jobpilotto-fill=other';
  assert.equal(await run.closeSession('close'), false);
  assert.equal(closed, false);
  assert.equal(await run.mayContinue('close'), false);
});

test('cancel closes a read whose page has not committed: the mark is only in pendingUrl', async () => {
  const fake = browser(), run = createBackgroundSession({chrome: fake.chrome, parseMark});
  fake.chrome.tabs.remove = async id => { fake.tabs.delete(id); };
  const created = await run.start({session: 'held', url: 'https://jobs.example.test/read#jobpilotto-fill=held', mode: 'read'});
  Object.assign(fake.tabs.get(created.tab), {url: '', pendingUrl: 'https://jobs.example.test/read#jobpilotto-fill=held'});
  assert.equal(await run.closeSession('held'), true);
  assert.equal(fake.tabs.size, 0, 'the held read tab is gone');
});

test('a triage read opens its own unfocused session in mode read and closes the tab when asked', async () => {
  const fake = browser(), run = createBackgroundSession({chrome: fake.chrome, parseMark});
  fake.chrome.tabs.remove = async id => { fake.tabs.delete(id); };
  const created = await run.start({session: 'tr1', url: 'https://jobs.example.test/read#jobpilotto-fill=tr1', mode: 'read'});
  assert.equal(created.ok, true);
  assert.equal((await run.inspect('tr1')).mode, 'read');
  assert.equal(await run.closeSession('tr1'), true);
  assert.equal(fake.tabs.size, 0, 'the read tab is gone');
  assert.equal((await run.start({session: 'x', url: 'https://jobs.example.test/x#jobpilotto-fill=x', mode: 'bogus'})).ok, false, 'an unknown mode is still refused');
});

test('a tab whose redirect took the mark is still its session\'s: shown and closed; one let go or bound to another session is not', async () => {
  for (const [kept, mine] of [[{session: 'moved', armed: true}, true], [{session: 'moved'}, false], [{session: 'other', armed: true}, false], [{}, false]]) {
    const fake = browser(), run = createBackgroundSession({chrome: fake.chrome, parseMark});
    const {tab} = await run.start({session: 'moved', url: 'https://jobs.example.test/job#jobpilotto-fill=moved', mode: 'read'});
    fake.chrome.tabs.remove = async id => { fake.tabs.delete(id); };
    fake.chrome.storage.session = {get: async () => Object.fromEntries(Object.entries(kept).map(([key, value]) => [`${key}:${tab}`, value]))};
    fake.tabs.get(tab).url = 'https://hub.example.test/job#from=jobs';
    assert.equal(await run.reveal('moved'), mine, JSON.stringify(kept));
    assert.equal(await run.closeSession('moved'), mine, JSON.stringify(kept));
    assert.equal(fake.tabs.size, mine ? 0 : 1);
  }
});

// Why (14 Dec 2026, a user on 0.9.52, two jobs): the app names a job it is filling again at every poll. After "Redirecting…" the mark was gone, so the second naming said the tab had closed and the form was handed over a second after it
// opened (browser_session_unavailable). The test above asked only a read; this is the application itself.
test('an application whose Apply button redirects and drops the mark goes on when the app names it again', async () => {
  for (const mode of ['fill', 'auto']) {
    const fake = browser(), kept = {}, run = createBackgroundSession({chrome: fake.chrome, parseMark}), command = {session: 'apply', url: 'https://jobs.example.test/job#jobpilotto-fill=apply', mode};
    fake.chrome.storage.session = {get: async () => kept};
    const {tab} = await run.start(command);
    Object.assign(kept, {[`session:${tab}`]: 'apply', [`armed:${tab}`]: true});
    fake.tabs.get(tab).url = 'https://board.example.test/apply#form';
    const again = await run.start(command);
    assert.deepEqual([again.ok, again.reused, again.tab, fake.windows.size], [true, true, tab, 1], mode);
  }
});

// Owner, 18 Dec 2026 (kept forms): a form the app reopened after a restart opens afresh, though this profile still holds the row of its dead tab; any other session whose tab is gone still fails closed.
test('a reopened form opens afresh over its dead tab\'s row; without restored a dead tab still fails closed', async () => {
  const fake = browser(), url = 'https://jobs.example.test/apply#jobpilotto-fill=s1';
  const first = await createBackgroundSession({chrome: fake.chrome, parseMark}).start({session: 's1', url, mode: 'fill'});
  fake.tabs.delete(first.tab);   // the browser ended with the app
  const run = createBackgroundSession({chrome: fake.chrome, parseMark});
  assert.equal((await run.start({session: 's1', url, mode: 'fill'})).ok, false, 'positive control: a dead tab is not reopened by itself');
  const again = await run.start({session: 's1', url, mode: 'fill', restored: true});
  assert.equal(again.ok, true);
  assert.notEqual(again.tab, first.tab, 'a new tab');
  assert.equal((await run.inspect('s1')).reopened, true, 'the fill puts the person\'s own boxes back only on a reopened form (fill-tab-inputs.js theirsOf)');
  assert.equal(fake.windows.size, 2);
});

test('an update-resumed row keeps its consent restriction even when a later poll reuses the tab', async () => {
  const fake = browser(), run = createBackgroundSession({chrome: fake.chrome, parseMark});
  const command = {session: 's1', url: 'https://jobs.example.test/apply#jobpilotto-fill=s1', mode: 'auto'};
  await run.start(command);
  assert.equal((await run.start({...command, restored: true, resumed: true})).reused, true);
  await run.start(command);
  assert.deepEqual([(await run.inspect('s1')).mode, (await run.inspect('s1')).resumed], ['auto', true]);
});

test('an update preserves a possible press or manual gate saved only in the browser row', async () => {
  for (const reason of ['submission_outcome_unknown', 'captcha_runtime']) {
    const fake = browser(), run = createBackgroundSession({chrome: fake.chrome, parseMark});
    const command = {session: 's1', url: 'https://jobs.example.test/apply#jobpilotto-fill=s1', mode: 'auto'};
    const {tab} = await run.start(command);
    if (reason === 'submission_outcome_unknown') await run.patch('s1', {attempt: 'earlier-permit'});
    else await run.requireManual('s1', reason);
    fake.tabs.delete(tab);
    assert.deepEqual(await run.start({...command, restored: true, resumed: true}), {ok: false, reason});
    assert.equal(fake.windows.size, 1);
  }
});

// Why (21 Dec 2026, Codex on #5035): a form that had gone on once, then was held at a question, was refused after the next restart and handed back with its page closed.
test('a held form the app opens again by itself starts afresh, never over a possible press or a bot check', async () => {
  for (const [reason, refused] of [['incomplete_or_uncertain', false], ['needs_user', false], ['captcha_runtime', true], ['bot_check_unknown', true], ['stopped', true], ['cancelled', true], ['sign_in_required', true], ['opened_in_browser', true], ['judgment_unavailable', false], ['page_unavailable', false], ['submission_outcome_unknown', true]]) {
    for (const resumed of [false, true]) {
      const fake = browser(), run = createBackgroundSession({chrome: fake.chrome, parseMark});
      const command = {session: 's1', url: 'https://jobs.example.test/apply#jobpilotto-fill=s1', mode: 'auto'};
      const {tab} = await run.start(command);
      if (reason === 'submission_outcome_unknown') await run.patch('s1', {attempt: 'earlier-permit'}); else await run.requireManual('s1', reason);
      fake.tabs.delete(tab);
      const again = await run.start({...command, restored: true, held: true, ...(resumed ? {resumed} : {})});
      if (refused) { assert.deepEqual(again, {ok: false, reason}); assert.equal(fake.windows.size, 1); continue; }
      assert.equal(again.ok, true, reason);
      const row = await run.inspect('s1');
      assert.deepEqual([row.manualRequired, row.reopened, !!row.resumed], [false, true, resumed], 'open again; consent stays the person\'s when it went on once before');
    }
  }
});

test('revealing a held field focuses its unique document in the same owned tab', async () => {
  const fake = browser(), run = createBackgroundSession({chrome: fake.chrome, parseMark}), asked = [];
  const {tab} = await run.start({session: 'held', url: 'https://jobs.example.test/app#jobpilotto-fill=held', mode: 'fill'});
  const other = await run.start({session: 'other', url: 'https://jobs.example.test/app#jobpilotto-fill=other', mode: 'fill'});
  const field = {label: 'Work location', el: {}}, flashes = [];
  let matches = [{documentId: 'outer', result: 0}, {documentId: 'held-frame', result: 1}];
  fake.chrome.scripting = {executeScript: async ({target, func, args}) => {
    asked.push({target, args});
    if (target.allFrames) return matches;
    globalThis.__jobadabraPanelForm = {clean: label => label.trim(), fields: () => [field], flash: (...parts) => flashes.push(parts)};
    try { return [{result: func(...args)}]; } finally { delete globalThis.__jobadabraPanelForm; }
  }};

  assert.deepEqual(await run.reveal('held', 'Work location'), {ok: true, found: true});
  assert.deepEqual(asked, [
    {target: {tabId: tab, allFrames: true}, args: ['Work location', {}, 'label', false]},
    {target: {tabId: tab, documentIds: ['held-frame']}, args: ['Work location', {}, 'label', true]},
  ]);
  assert.equal(flashes.length, 1);
  assert.deepEqual(flashes[0], [field.el, {nearest: true}]);
  assert.notEqual(tab, other.tab);

  matches = [{documentId: 'outer', result: 1}, {documentId: 'held-frame', result: 1}];
  assert.deepEqual(await run.reveal('held', 'Work location'), {ok: true, found: false});
  assert.equal(flashes.length, 1, 'an ambiguous label never focuses either control');
  fake.tabs.get(tab).url = 'https://jobs.example.test/other#jobpilotto-fill=other';
  assert.deepEqual(await run.reveal('held', 'Work location'), {ok: false, found: null});
  assert.equal(asked.length, 3, 'the recycled tab is never sent a focus request');
});

test('a redirected held tab can still supply its live-view target, but a lost binding cannot', async () => {
  const fake = browser(), run = createBackgroundSession({chrome: fake.chrome, parseMark});
  const {tab} = await run.start({session: 'held', url: 'https://jobs.example.test/app#jobpilotto-fill=held', mode: 'fill'});
  fake.tabs.get(tab).url = 'https://jobs.example.test/form#question';
  fake.chrome.debugger = {getTargets: async () => [{tabId: tab, type: 'page', id: 'live-target'}]};
  fake.chrome.storage.session = {get: async () => ({[`session:${tab}`]: 'held', [`armed:${tab}`]: true})};
  assert.deepEqual(await run.targetsFor(['held', 'other']), [['held', 'live-target']]);
  fake.chrome.storage.session.get = async () => ({[`session:${tab}`]: 'other', [`armed:${tab}`]: true});
  assert.deepEqual(await run.targetsFor(['held']), []);
});

// Owner, 18 Dec 2026, via coordinator 27 (A01): Continue filling on a held Background form lifts its question hand-over so the page is judged again; every other hand-over stays the person's.
test('only a question hand-over (Background or Full automation) is lifted after the person answered it; a bot check, a press or a read stays manual', async () => {
  const cases = [['fill', 'incomplete_or_uncertain', {}, true], ['fill', 'captcha_runtime', {}, false], ['fill', 'incomplete_or_uncertain', {attempt: 'a1'}, false],
    ['auto', 'incomplete_or_uncertain', {}, true], ['auto', 'captcha_runtime', {}, false], ['auto', 'incomplete_or_uncertain', {attempt: 'a1'}, false], ['read', 'incomplete_or_uncertain', {}, false]];
  for (const [mode, reason, extra, lifted] of cases) {
    const fake = browser(), run = createBackgroundSession({chrome: fake.chrome, parseMark}), session = `s-${mode}-${reason}`;
    await run.start({session, url: `https://jobs.example.test/app#jobpilotto-fill=${session}`, mode});
    await run.requireManual(session, reason);
    if (extra.attempt) await fake.chrome.storage.local.set({backgroundApplySessions: {...(await run.all()), [session]: {...(await run.inspect(session)), attempt: extra.attempt}}});
    assert.equal(await run.resumeAfterAnswer(session), lifted, `${mode} ${reason} ${JSON.stringify(extra)}`);
    assert.equal((await run.inspect(session)).manualRequired, !lifted);
  }
  const fake = browser(), run = createBackgroundSession({chrome: fake.chrome, parseMark});
  await run.start({session: 's-open', url: 'https://jobs.example.test/app#jobpilotto-fill=s-open', mode: 'fill'});
  assert.equal(await run.resumeAfterAnswer('s-open'), false, 'nothing to lift on a run not handed over');
  assert.equal(await run.fieldIn('s-open', 'Notice period'), null, 'no scripting in this fake: no field is guessed');
});

// Codex on #4935: the writer (page/propose.js find) matches a field's whole label; a question longer than 120 characters was found here but refused there.
test('the one field found gives back its whole label, so a long question reaches the writer as the page names it', async () => {
  const fake = browser(), run = createBackgroundSession({chrome: fake.chrome, parseMark});
  await run.start({session: 's-long', url: 'https://jobs.example.test/app#jobpilotto-fill=s-long', mode: 'fill'});
  const whole = `Please describe a project where you ${'improved reliability and cut costs, '.repeat(6)}and what you learned`;
  fake.chrome.scripting = {executeScript: async ({func, args}) => {
    globalThis.__jobadabraPanelForm = {clean: text => String(text).replace(/\s+/g, ' ').trim(), fields: () => [{label: whole, el: {}}, {label: 'Notice period', el: {}}], flash() {}};
    try { return [{result: func(...args), documentId: 'doc-1', frameId: 0}]; } finally { delete globalThis.__jobadabraPanelForm; }
  }};
  const at = await run.fieldIn('s-long', whole.slice(0, 120));
  assert.ok(whole.length > 120);
  assert.deepEqual(at && [at.documentId, at.frameId, at.label], ['doc-1', 0, whole]);
});

// Coordinator 27, 21 Dec 2026: two CI reds (#5027, main 51a89162). Measured in the real extension: a new tab has neither `url` nor `pendingUrl` for a moment while it takes its first address, and a second poll then
// handed 5 of 24 healthy jobs to the person as "no longer open".
test('a second poll while the new tab has no address yet keeps the job; a tab that is gone or shows another application still fails closed', async () => {
  const fake = browser(), run = createBackgroundSession({chrome: fake.chrome, parseMark}), command = {session: 's-new', url: 'https://jobs.example.test/app#jobpilotto-fill=s-new', mode: 'fill'};
  const {tab} = await run.start(command), shows = address => fake.tabs.set(tab, {id: tab, windowId: 1, ...address});
  for (const [why, address, ok] of [['no address yet', {url: '', pendingUrl: ''}, true], ['its first address on the way', {url: '', pendingUrl: command.url}, true], ['its address', {url: command.url}, true],
    ['another application', {url: 'https://jobs.example.test/app#jobpilotto-fill=s-other'}, false], ['an empty tab of someone else', {url: 'about:blank'}, false]]) {
    shows(address);
    const again = await run.start(command);
    assert.deepEqual([again.ok, fake.windows.size], [ok, 1], why);
  }
  shows({url: ''});
  assert.equal(await run.closeSession('s-new'), false, 'no address is never taken as proof for closing it');
  fake.tabs.delete(tab);
  assert.equal((await run.start(command)).ok, false, 'gone');
});
