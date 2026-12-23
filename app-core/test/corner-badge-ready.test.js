// A filled form with an invisible check's corner badge: the extension's own read finds no check to solve, so the app's run is Ready for the person, not held at "Solve the check".
// Why (23 Dec 2026, A221, seen live; owner: "Yes, ignore the badge (Recommended)"): the badge was listed as an unsolved check, and every such form was handed over as captcha_runtime.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {loadJsdom, openPage} from './helpers/page.js';
import {siteCheckIn} from '../../extension/background-submit.js';
import {createBackgroundApplyController} from '../../desktop/lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../../desktop/lib/background-apply-store.js';

const JSDOM = await loadJsdom();
// The recorder drops the badge's frame and its address's query: both are put back as the invisible check draws them.
const recorded = () => fs.readFileSync(new URL('../../desktop/e2e/recorded/chosen-picklist-judged-1/form.html', import.meta.url), 'utf8').replace(/<script[\s\S]*?<\/script>/g, '')
  .replace('<div class="grecaptcha-logo"></div>', '<div class="grecaptcha-logo"><iframe width="256" height="60" src="https://www.recaptcha.net/recaptcha/enterprise/anchor?ar=1&amp;size=invisible"></iframe></div>');

/** What the extension reads on `html`: whether a check of the site's stands unsolved (the flag it sends with `ready`). */
function readCheck(html) {
  const {window} = openPage(JSDOM, html);
  // jsdom lays nothing out: the badge and its frame get the place a 1024 x 768 window draws them at.
  window.Element.prototype.getBoundingClientRect = function () { return this.matches('.grecaptcha-badge') ? {width: 256, height: 60, left: 954, right: 1210, top: 694, bottom: 754} : {width: 256, height: 60, left: 0, right: 256, top: 0, bottom: 60}; };
  try {
    for (const file of ['i18n-format.js', 'panel-i18n.js', 'panel-form.js']) window.eval(fs.readFileSync(new URL(`../../extension/${file}`, import.meta.url), 'utf8'));
    globalThis.__jobadabraPanelForm = window.__jobadabraPanelForm;
    return siteCheckIn();
  } finally { delete globalThis.__jobadabraPanelForm; window.close(); }
}

test('journey: a filled form with only the corner badge is Ready; one with a check in the page is held', async () => {
  const inline = '<form><input required><div><iframe title="check"></iframe><textarea name="g-recaptcha-response" hidden></textarea></div></form>';
  for (const [html, state] of [[recorded(), 'ready_for_review'], [inline, 'manual_submit_required']]) {
    const url = 'https://jobs.example.test/badge', app = {id: 'app', url, stage: 'Kit ready'}, sections = new Map([['📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), events = [], records = new Map();
    const call = async (_, entity, method, args) => ({'applications.get': () => app, 'applications.section': () => sections.get(args.name) || '', 'applications.set_section': () => { sections.set(args.name, args.markdown); },
      'events.list': () => events, 'events.add': () => { events.push(args); }})[`${entity}.${method}`]?.() ?? null;
    const now = () => 1e12, store = createBackgroundApplyStore({}, {call, now, realNow: now, uuid: () => 'attempt'});
    const terminals = {list: () => [...records.values()], byUrl: () => null, record: id => records.get(id), report: () => {}, startForm: item => { const record = {...item, startedAt: new Date(now()).toISOString()}; records.set(item.id, record); return record; }};
    const controller = createBackgroundApplyController({}, {store, now, started: 0, config: () => ({mode: 'fill', chosenAt: 'chosen'}), uuid: () => 's1', terminals,
      browser: {ready: () => true, start: async () => ({owner: 'o1'})}, stop: () => false, reader: {busy: () => false, take: () => null, takeEnded: () => []}, port: 1, token: () => 'fictional', notify: () => {}, log: () => {}});
    await controller.enqueue([app], 'fill');
    await controller.handle({action: 'poll', owner: 'o1'});
    const {proof} = await controller.judgment({background: {session: 's1', owner: 'o1'}, sketch: {url}}, {answer: 'ready', confidence: 1, step: 'final', submitControl: 'Submit', botCheck: false});
    await controller.handle({action: 'ready', owner: 'o1', session: 's1', proof, requiredComplete: true, safe: true, factsOnly: true, siteCheck: readCheck(html)});
    assert.equal((await store.read(url)).state, state);
  }
});
