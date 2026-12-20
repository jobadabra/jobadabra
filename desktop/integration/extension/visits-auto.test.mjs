/* global chrome */
// Integration test (layer 1, owner 1 Nov 2026): "Find jobs using your browser" (7 Oct 2026) as the extension does it in a real Chromium, no app, no Notion, no AI, no real site.
// The REAL extension (a copy that talks to a stand-in app on a free port) reads fixture job lists served over HTTPS under two host names. Moved here from the visitsauto e2e suite,
// which is gone (owner, 1 Nov 2026: "'Find jobs using your browser' this is not critical", "Move all 3 to integration"; J3 left the registry): the extension starts on the stand-in's
// port and never the user's own; a page the app did not mark is left alone; a marked tab waiting on the person says so; a marked tab, once allowed, is read page after page, reported
// as done and closed; a site that redirects by script and drops the mark is still read, reported with its ticket. The rig is lib/visits-auto-rig.mjs. Chrome's one-time "all sites"
// grant cannot be given from a script: a test that needs it stubs the extension's check of it (withGrant) and puts the real check back.
// Why this folder (1 Nov 2026, owner: integration tests live in desktop/integration/<layer>/): CI · Harness tests (npm test in desktop/e2e) runs ../integration/extension/*.test.mjs.
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {ALLOWED, OTHER, startRig, until} from '../../e2e/lib/visits-auto-rig.mjs';
import {CLOSE_MS, at, capOf, clocked, onHang} from '../../e2e/lib/test-clock.mjs';

const LIVE_APP_PORT = 47111;   // lib/server-listen.js DEFAULT_PORT: the owner's own app
let rig;
before(async () => { rig = await startRig(); });
after(async () => { await rig?.close(); });

/** Runs `body` with the extension's check of the one-time "all sites" grant answering yes, then puts the real check back (a test never leaves a stub for the next). */
async function withGrant(body) {
  const {worker} = rig;
  await worker.evaluate(() => { globalThis.__realContains = chrome.permissions.contains; chrome.permissions.contains = async () => true; });
  try { return await body(); } finally { await worker.evaluate(() => { chrome.permissions.contains = globalThis.__realContains; }); }
}
const doneCalls = () => rig.app.calls.filter(call => call.path === '/extension/visit-done');

test('the extension starts and reaches the stand-in app, never the user\'s own (a different port)', async () => {
  assert.notEqual(rig.appPort, LIVE_APP_PORT, 'the test app must not use the live app\'s port');
  const address = await rig.worker.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null)));
  assert.ok(!new RegExp(`(?:127\\.0\\.0\\.1|localhost):${LIVE_APP_PORT}(?!\\d)`).test(address), `the extension's storage holds the live app's address: ${address.slice(0, 300)}`);
});

test('a page the app did not mark is left alone: nothing read, nothing sent', async () => {
  const {app, context, reads} = rig;
  app.calls.length = 0;
  await withGrant(async () => {
    // The unmarked tab loads first; a marked tab is read after it (the positive control: the same extension, the same grant, reads what the app marks). Page 1 + its Next page are
    // the marked tab's two reads; a third read, or any call from the unmarked tab, is the extension reading a page nobody marked.
    const unmarked = await context.newPage();
    await unmarked.goto(`https://${ALLOWED}/list-2.html`, {waitUntil: 'load'});
    const marked = await context.newPage();
    await marked.goto(`https://${ALLOWED}/list-1.html#jp-read`);
    assert.ok(await until(() => doneCalls().length > 0, 60000), `the marked tab was never reported done (the control); calls: ${app.calls.map(call => call.path).join(', ')}`);
    assert.equal(reads().length, doneCalls()[0].payload.pages, `${reads().length} pages were read, the marked tab read ${doneCalls()[0].payload.pages}: a page nobody marked was read`);
    assert.ok(!unmarked.isClosed(), 'the unmarked tab was closed by the extension');
    await unmarked.close();
  });
});

test('a marked tab waiting on the person says so: the Allow page opens beside it and the app is told it waits, nothing is read', async () => {
  const {app, context, worker, reads} = rig;
  app.calls.length = 0;
  const tab = await context.newPage();
  const waiting = () => worker.evaluate(async () => Object.keys(await chrome.storage.session.get(null)).filter(key => key.startsWith('waiting:')));
  try {
    await tab.goto(`https://${OTHER}/list-1.html#jp-read`);
    assert.ok(await until(async () => (await waiting()).length > 0, 10000), 'the tab is not waiting for the permission');
    assert.ok(await until(() => context.pages().some(page => /\/allow\.html$/.test(page.url())), 10000), 'no Allow page opened: the person would not know they must act');
    assert.ok(await until(() => app.calls.some(call => call.path === '/extension/visit-waiting' && call.payload.url === `https://${OTHER}/list-1.html`), 10000), 'the app was not told the site waits on the person');
    assert.equal(reads().length, 0, 'a page was read before the person allowed it');
  } finally {
    for (const page of context.pages().filter(page => /\/allow\.html$/.test(page.url()))) await page.close();
    await tab.close();
    await worker.evaluate(async () => { const all = await chrome.storage.session.get(null); await chrome.storage.session.remove(Object.keys(all).filter(key => key.startsWith('waiting:'))); });
  }
});

test('a marked tab, once allowed, is read by itself over its pages, reported to the app as done, and closed', async () => {
  const {app, context} = rig;
  app.calls.length = 0;
  await withGrant(async () => {
    const tab = await context.newPage();
    await tab.goto(`https://${ALLOWED}/list-1.html#jp-read`);
    assert.ok(await until(() => doneCalls().length > 0, 60000), `no done report; calls: ${app.calls.map(call => call.path).join(', ')}`);
    const report = doneCalls()[0].payload;
    assert.equal(report.url, `https://${ALLOWED}/list-1.html`, 'reported for another address than the one marked');
    assert.deepEqual([report.pages, report.jobs], [2, 3], 'pages and jobs read');
    assert.ok(await until(() => tab.isClosed(), 10000), 'the tab stayed open: the app could not open the next site in its place');
  });
});

test('a marked tab whose site redirects by script and drops the mark is still read by itself, reported with its ticket', async () => {
  const {app, context} = rig;
  app.calls.length = 0;
  await withGrant(async () => {
    const tab = await context.newPage();
    await tab.goto(`https://${ALLOWED}/redirect.html#jp-read-c0ffee12`);
    const reported = await until(() => doneCalls().length > 0, 60000);
    assert.ok(reported, `no done report after the redirect; the tab is at ${tab.isClosed() ? '(closed)' : tab.url()}; calls: ${app.calls.map(call => call.path).join(', ')}`);
    const report = doneCalls()[0].payload;
    assert.equal(report.ticket, 'c0ffee12', 'the app could not match the report to the run');
    assert.equal(report.jobs, 3);
  });
});

// Why (Gitar on #4254, rule B): one clock for the whole test, so a hang names its stage instead of Node's bare "test timed out".
const LOOP_MS = 40000, LOOP_CAP = {timeout: LOOP_MS + CLOSE_MS + 5000};
test('a marked tab whose site redirects in a loop is reported at once as a redirect loop, with its ticket, and closed', LOOP_CAP, clocked(LOOP_MS, async () => {
  const {app, context} = rig;
  app.calls.length = 0;
  await withGrant(async () => {
    const tab = await context.newPage();
    onHang(() => tab.close());
    at('open the looping site');
    await assert.rejects(tab.goto(`https://${ALLOWED}/loop-0#jp-read-10095eed`), /ERR_TOO_MANY_REDIRECTS/, 'the stand-in site did not loop (the control)');
    at('wait for the report to the app');
    const reported = await until(() => doneCalls().length > 0, capOf(20000));
    assert.ok(reported, `no done report after a redirect loop (the app would wait 30 s on "waiting for the page to load"); calls: ${app.calls.map(call => call.path).join(', ')}`);
    const report = doneCalls()[0].payload;
    assert.equal(report.ticket, '10095eed', 'the app could not match the report to the run');
    assert.equal(report.unreachable, 'TOO_MANY_REDIRECTS', 'the app cannot tell a redirect loop (a sign-in no longer accepted) from any other stop');
    assert.match(report.stopped, /redirect/);
    at('wait for the tab to close');
    assert.ok(await until(() => tab.isClosed(), capOf(10000)), 'the tab stayed open');
  });
}));

for (const shape of ['empty document with a pending script', 'late list in a loaded shell']) {
  test(`#3710 read-only tab keeps the search across a redirect with ${shape}`, LOOP_CAP, clocked(LOOP_MS, async () => {
    const {app, context, worker, reads} = rig;
    app.calls.length = 0;
    const tab = await context.newPage(), origin = `https://${ALLOWED}`;
    onHang(() => tab.close());
    const ticket = 'f00dcafe', pending = shape.startsWith('empty');
    let loads = 0, clicks = 0;
    await worker.evaluate(() => chrome.storage.local.set({backgroundReadsOnly: true}));
    try {
      await context.addCookies([{name: 'fixture', value: 'signed', url: origin}]);
      await tab.exposeFunction('clicked', () => { clicks++; });
      await tab.route('**/search?*', async route => {
        const signed = (await route.request().headerValue('cookie'))?.includes('fixture=signed');
        await route.fulfill({contentType: 'text/html', body: signed ? '<script>location.replace("/results?selected=900001")</script>' : '<input type=password>'});
      });
      await tab.route('**/pending.js', () => {});   // no DOMContentLoaded or complete, even after the list is visible
      await tab.route('**/results?*', route => {
        loads++;
        const cards = Array.from({length: 25}, (_, i) => `<div role="button" data-id="${900001 + i}">${i ? 'Role ' + i : 'Security Check Officer'}<br>Line ${i}</div>`).join('');
        const shell = pending ? '' : '<main>Search results are being prepared for this location</main>';
        return route.fulfill({contentType: 'text/html', body: `<body>${shell}<script>
          document.addEventListener('click', () => window.clicked());
          setTimeout(() => document.body.innerHTML = '<section>${cards}</section><button>Next</button>', 1800);
        </script>${pending ? '<script src="/pending.js"></script>' : ''}`});
      });
      await withGrant(async () => {
        at('open the signed-in search');
        await tab.goto(`${origin}/search?location=Lyon#jp-read-${ticket}`, {waitUntil: 'commit'});
        at('receive the list without reloading or pressing');
        const done = await until(() => doneCalls().length, capOf(LOOP_MS));
        assert.ok(done, `no report, calls: ${app.calls.map(call => call.path).join(', ')}`);
        assert.deepEqual(reads().map(({payload}) => [payload.ticket, payload.cards.length]), [[ticket, 25]]);
        assert.equal(reads()[0].payload.html, '', 'only the visible cards leave a signed-in page');
        assert.deepEqual([doneCalls()[0].payload.jobs, loads, clicks], [25, 1, 0]);
      });
    } finally {
      await tab.close();
      await context.clearCookies();
      await worker.evaluate(() => chrome.storage.local.remove('backgroundReadsOnly'));
    }
  }));
}

test('#3710 a redirect loop after a read-only tab starts waiting ends the same read', LOOP_CAP, clocked(LOOP_MS, async () => {
  const {app, context, worker} = rig;
  app.calls.length = 0;
  const tab = await context.newPage();
  onHang(() => tab.close());
  await worker.evaluate(() => chrome.storage.local.set({backgroundReadsOnly: true}));
  try {
    await withGrant(async () => {
      await tab.route('**/waiting', route => route.fulfill({contentType: 'text/html', body: '<main></main>'}));
      at('wait for the reader in the first document');
      await tab.goto(`https://${ALLOWED}/waiting#jp-read-feed1234`);
      assert.ok(await until(() => app.calls.some(call => call.payload.words === 'waiting for readable job cards'), capOf(LOOP_MS)));
      at('navigate into the loop without a mark');
      await assert.rejects(tab.goto(`https://${ALLOWED}/loop-0`), /ERR_TOO_MANY_REDIRECTS/);
      at('receive the terminal error');
      assert.ok(await until(() => doneCalls().length, capOf(10000)), 'the active reader lost the navigation error');
      assert.deepEqual(doneCalls().map(({payload}) => [payload.ticket, payload.unreachable]), [['feed1234', 'TOO_MANY_REDIRECTS']]);
    });
  } finally {
    await tab.close();
    await worker.evaluate(() => chrome.storage.local.remove('backgroundReadsOnly'));
  }
}));

test('#3710 a navigation error during delivery cannot mark an accepted list unreachable', LOOP_CAP, clocked(LOOP_MS, async () => {
  const {app, context, worker} = rig;
  app.calls.length = 0;
  const tab = await context.newPage();
  onHang(() => tab.close());
  let finish;
  const holdReply = (req, res) => {
    if (req.method !== 'POST' || req.url !== '/extension/visit-read') return;
    const end = res.end.bind(res);
    res.end = (...args) => { finish = () => { finish = null; end(...args); }; };
  };
  app.server.prependListener('request', holdReply);
  await worker.evaluate(() => chrome.storage.local.set({backgroundReadsOnly: true}));
  try {
    await withGrant(async () => {
      at('deliver the list');
      await tab.goto(`https://${ALLOWED}/list-1.html#jp-read-abcd1234`, {waitUntil: 'commit'});
      assert.ok(await until(() => finish, capOf(LOOP_MS)));
      at('lose the connection while the app answers');
      await worker.evaluate(() => {
        globalThis.__lostConnection = false;
        chrome.webNavigation.onErrorOccurred.addListener(function observe(details) {
          if (details.error !== 'net::ERR_CONNECTION_RESET') return;
          chrome.webNavigation.onErrorOccurred.removeListener(observe);
          globalThis.__lostConnection = true;
        });
      });
      await tab.route('**/broken*', route => route.abort('connectionreset'));
      await assert.rejects(tab.goto(`https://${ALLOWED}/broken#jp-read-abcd1234`), /ERR_CONNECTION_RESET/);
      assert.ok(await until(() => worker.evaluate(() => globalThis.__lostConnection), capOf(10000)));
      at('receive the accepted count');
      finish();
      assert.ok(await until(() => doneCalls().length, capOf(10000)));
      assert.deepEqual(doneCalls().map(({payload}) => [payload.jobs, payload.unreachable]), [[2, undefined]]);
    });
  } finally {
    app.server.off('request', holdReply);
    finish?.();
    await tab.close();
    await worker.evaluate(() => { delete globalThis.__lostConnection; return chrome.storage.local.remove('backgroundReadsOnly'); });
  }
}));

const firstCard = '<li><a href="/jobs/view/900001">First role</a></li>';
const batches = `<ul>${firstCard}</ul><script>
  setTimeout(() => document.querySelector('ul').innerHTML = '${Array.from({length: 24}, (_, i) => `<li><a href="/jobs/view/${900002 + i}">Role ${i}</a></li>`).join('')}', 1100);
</script>`;
for (const [name, body, count] of [
  ['cards drawn in batches', batches, 25],
  ['check words in a job title', '<li><a href="/jobs/view/900001">Security Check Officer</a></li>', 1],
  ['a blocking check over the list', firstCard + '<dialog open>Verify you are human</dialog>', 0],
]) {
  test(`#3710 read-only list with ${name}`, LOOP_CAP, clocked(LOOP_MS, async () => {
    const {app, context, worker, reads} = rig;
    app.calls.length = 0;
    const tab = await context.newPage();
    onHang(() => tab.close());
    await worker.evaluate(() => chrome.storage.local.set({backgroundReadsOnly: true}));
    try {
      await withGrant(async () => {
        await tab.route('**/list*', route => route.fulfill({contentType: 'text/html', body}));
        at('read the initial list');
        await tab.goto(`https://${ALLOWED}/list#jp-read-ba7c1234`, {waitUntil: 'commit'});
        assert.ok(await until(() => doneCalls().length, capOf(LOOP_MS)));
        assert.deepEqual(reads().map(call => call.payload.cards.length), count ? [count] : []);
        assert.deepEqual(doneCalls().map(call => call.payload.blocked || ''), [count ? '' : 'check']);
      });
    } finally {
      await tab.close();
      await worker.evaluate(() => chrome.storage.local.remove('backgroundReadsOnly'));
    }
  }));
}
