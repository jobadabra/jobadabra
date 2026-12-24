// Guard: safety — the page browser with its live view on (lib/page-browser/, not wired yet): the app's live view calls pass and its unlisted ones are refused; code presses the page's own
// controls beside another site's frame (every robot check is one) but never into or onto it, also when the frame moves under the point between the aim and the press; the person's own press may.
// A made-up person; the practice pages are this test's own; nothing presses Submit.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createPageBrowser} from '../../lib/page-browser/index.js';
import {createStandIn} from '../../ready-fill/stand-in.mjs';
import {needsElectron} from '../../test/needs-electron.js';
import {PDF, PERSON, own, practiceExtension, practiceSite, until} from './page-browser-site.js';

/** One page browser with the live view on, filling `name`'s practice page; `check(t)` runs while it is open. */
async function withLive(name, check) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-page-live-')), site = await practiceSite(), url = site.at(name), notes = [];
  const answer = body => ({answers: (body?.fields || []).filter(each => /travel/i.test(each.label)).map(each => ({field: each.field, value: 'No'})), usd: 0});
  const standIn = await createStandIn({contact: PERSON, jobs: [{id: 'practice', url, title: 'Practice Engineer', company: 'Practice Company', kit: {answers: []}, cv: PDF}]}, {answer, pageKind: () => ({role: 'form', kind: 'form'}), log: (...said) => notes.push(JSON.stringify(said).slice(0, 300))});
  const browser = createPageBrowser({folder: path.join(folder, 'browser'), ...own(), extensionFrom: practiceExtension(path.join(folder, 'extension')), log: (...said) => notes.push(JSON.stringify(said).slice(0, 300))});
  const evidence = what => () => `${what}\n${JSON.stringify(site.seen)}\n${notes.slice(-25).join('\n')}`;
  try {
    await browser.open({url: `${url}#jobpilotto-fill`, port: standIn.port, token: 'night', live: true});
    await until(() => site.seen.state?.cv && site.seen.state.phone, evidence('the filled fields'));
    await check({browser, site, evidence, notes});
    assert.equal(site.seen.sent, 0, 'nothing may press Submit');
  } finally { await browser.close(); standIn.close?.(); site.close(); fs.rmSync(folder, {recursive: true, force: true, maxRetries: 5}); }
}
const refusedFor = async (browser, why) => (await browser.state()).refused.some(each => each.what === 'input' && each.why.includes(why));

test('beside another site\'s frame, code presses the page\'s own menu, never the frame', needsElectron, () => withLive('with-frame', async ({site, evidence}) => {
  await until(() => site.seen.state.travel === 'No', evidence('the menu\'s press'), 30000);
  assert.equal(site.seen.framePressed, 0, 'code pressed inside another site\'s frame');
}));

test('a frame that moves onto the menu between the aim and the press is not pressed', needsElectron, () => withLive('moving-frame', async ({browser, site, evidence}) => {
  await until(() => refusedFor(browser, 'another site\'s frame'), evidence('the refused press'), 30000);
  assert.equal(site.seen.framePressed, 0, 'code pressed inside another site\'s frame');
  assert.equal(site.seen.state.travel, 'Select…');
}));

test('the live view: its calls and events pass, others are refused, and the person\'s own press reaches the frame', needsElectron, () => withLive('with-frame', async ({browser, site, evidence, notes}) => {
  const pictures = [];
  browser.cdp.on('Page.screencastFrame', frame => { pictures.push(frame.data.length); browser.cdp.send('Page.screencastFrameAck', {sessionId: frame.sessionId}).catch(error => notes.push(`screencastFrameAck failed: ${error.message}`)); });
  await browser.cdp.send('Page.enable');
  await browser.cdp.send('Page.startScreencast', {format: 'jpeg', quality: 60});
  await until(() => pictures.length > 0, evidence('a picture of the page'));
  const {result} = await browser.cdp.send('Runtime.evaluate', {expression: 'document.title', returnByValue: true});
  assert.equal(result.value, 'Practice Engineer · Apply');
  for (const method of ['Target.createTarget', 'Page.navigate', 'Emulation.setUserAgentOverride']) await assert.rejects(browser.cdp.send(method, {url: 'about:blank', userAgent: 'x'}), /not a call of the live view/, method);
  // The person presses the frame through the live view: theirs to press, never code's.
  await browser.cdp.send('Runtime.evaluate', {expression: 'document.getElementById("other").scrollIntoView({block: "center"})'});
  const {frameTree} = await browser.cdp.send('Page.getFrameTree'), frameId = frameTree.childFrames[0].frame.id;
  const {backendNodeId} = await browser.cdp.send('DOM.getFrameOwner', {frameId}), [x, y] = (await browser.cdp.send('DOM.getBoxModel', {backendNodeId})).model.content;
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await browser.cdp.send('Input.dispatchMouseEvent', {type, x: x + 20, y: y + 20, button: 'left', clickCount: 1});
  const hit = await browser.cdp.send('Runtime.evaluate', {expression: `(() => { const e = document.elementFromPoint(${x + 20}, ${y + 20}); return (e?.id || e?.tagName) + ' ' + JSON.stringify(document.getElementById('other').getBoundingClientRect()); })()`, returnByValue: true});
  await until(() => site.seen.framePressed > 0, evidence(`the person's press on the frame at ${x + 20},${y + 20}: ${hit.result.value}`));
}));
