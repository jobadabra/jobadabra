// A form that needs the person is said once (lib/background-apply-controller.js): the real store and controller, a stand-in browser, and the extension's reports as it sends them.
// Why (14 Dec 2026, a user's report on 0.9.52: "After hitting the apply button it spams my notifications with messages like 'Review and submit this application yourself'"): the extension reports the hand-over
// again at every change of a page that is already the person's, and each report was a notification.
import assert from 'node:assert/strict';
import test from 'node:test';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';

const URL_ = 'https://jobs.example.test/1', NOW = Date.parse('2026-12-14T09:00:00Z');
async function rig(mode = 'auto', log = () => {}) {
  const sections = new Map([['📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), records = new Map(), notices = [], titles = [], away = [];
  const call = async (_storage, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return {id: 'app', url: URL_, stage: 'Kit ready'};
    if (entity === 'applications' && method === 'section') return sections.get(args.name) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(args.name, args.markdown); return null; }
    return [];
  };
  const terminals = {list: () => [...records.values()], record: id => records.get(id) || null, byUrl: url => [...records.values()].find(item => item.url === url) || null, remove: id => records.delete(id), report: () => {},
    startForm: item => { records.set(item.id, {...item, startedAt: new Date(NOW).toISOString()}); return records.get(item.id); }};
  const controller = createBackgroundApplyController({}, {store: createBackgroundApplyStore({}, {call, now: () => NOW, stopped: () => false}), terminals, now: () => NOW, started: NOW - 1000, uuid: () => 'session1-0000', stop: () => false,
    browser: {ready: () => true, start: async () => ({owner: 'o1'}), wake: async () => true, pageSocket: async () => null, closeSession: async () => true, reveal: async () => true}, waiting: {add: item => away.push(item.id)},
    config: () => ({mode, chosenAt: 'c1', autoConfirmedAt: '2026-12-01T00:00:00Z', auto: {waitMin: 0}}), token: () => 't', notify: (title, body) => { titles.push(title); notices.push(body); }, log});
  assert.equal((await controller.enqueue([{url: URL_, title: 'Nurse', company: 'Demo Klinik'}], mode)).ok, true);
  await controller.handle({action: 'poll', owner: 'o1'});
  const id = [...records.keys()][0];
  return {controller, notices, titles, away, id, manual: reason => controller.handle({action: 'manual', owner: 'o1', session: id, reason})};
}

test('a form handed to the person is said once, however often its page reports it again and whatever reason it names', async () => {
  const r = await rig();
  for (const reason of ['needs_user', 'needs_user', 'page_changed_or_incomplete', 'captcha_runtime', 'needs_user']) assert.equal((await r.manual(reason)).manual, true, 'the extension still hears that it is the person\'s');
  await r.controller.handle({action: 'poll', owner: 'o1'});
  assert.equal(r.notices.length, 1);
  assert.deepEqual(r.away, [r.id], 'the e-mail and Telegram hear it once too');
});

test('what the person just did themselves is never a notification: Review, Open in my browser, Cancel', async () => {
  for (const act of ['reveal', 'handOver', 'cancel']) {
    const r = await rig();
    await r.controller[act](r.id, async () => null);
    assert.deepEqual([r.notices, r.away], [[], []], act);
  }
});

test('a filled form that waits for the person\'s Submit is said once, though its page is judged again', async () => {
  const r = await rig('fill'), sketch = {url: URL_};
  for (let time = 0; time < 3; time++) {
    const {proof} = await r.controller.judgment({background: {session: r.id, owner: 'o1'}, sketch}, {answer: 'ready', confidence: 1, step: 'final', submitControl: 'Send'});
    assert.equal((await r.controller.handle({action: 'ready', owner: 'o1', session: r.id, proof, requiredComplete: true, safe: true, factsOnly: true})).review, true);
  }
  assert.equal(r.notices.length, 1);
});

// A220: the Submit gate's own hand-over was silent, so the only voice was the fill notice, which cannot know the step.
test('A220: a form the page judgment hands to the person is said once, by the run itself', async () => {
  for (const [botCheck, requiredComplete] of [[false, false], [true, true]]) {
    const r = await rig('auto');
    const {proof} = await r.controller.judgment({background: {session: r.id, owner: 'o1'}, sketch: {url: URL_}}, {answer: 'needs_person', botCheck, confidence: 0.9, step: 'final'});
    assert.equal((await r.controller.handle({action: 'ready', owner: 'o1', session: r.id, proof, requiredComplete, safe: true, factsOnly: true})).manual, true);
    await r.manual('needs_user');
    assert.equal(r.notices.length, 1, botCheck ? 'the check' : 'answers');
    assert.match(r.titles[0], botCheck ? /check/i : /answers needed/);
  }
});

// Why (23 Dec 2026, A221): a filled form was handed over as `captcha_runtime` while the judge's own answer said no bot check, and no line said which of the two had reported it.
test('a check reported at Ready says who saw it: the page\'s own read, the judge, or both', async () => {
  for (const [siteCheck, botCheck, by] of [[true, false, 'page'], [false, true, 'judge'], [true, true, 'both']]) {
    const lines = [], r = await rig('fill', (_, words, fields) => lines.push([words, fields]));
    const {proof} = await r.controller.judgment({background: {session: r.id, owner: 'o1'}, sketch: {url: URL_}}, {answer: 'ready', confidence: 1, step: 'final', submitControl: 'Send', botCheck});
    const answer = await r.controller.handle({action: 'ready', owner: 'o1', session: r.id, proof, requiredComplete: true, safe: true, factsOnly: true, siteCheck});
    assert.equal(answer.reason, 'captcha_runtime');
    assert.deepEqual(lines.filter(([words]) => words === 'a site check was reported at Ready').map(([, fields]) => fields), [{session: r.id, by}]);
  }
});

// Why (24 Dec 2026, #5408's journey, apply-4of8): after a restart the app filled a form held at a check again by itself, the drawer still open on it looked for the check by itself
// (pages/session-live.js checkOpens), and that look made the form the person's ("review_requested"), 1.5 s into the fill: it never reached its check.
test('a look for the site\'s check never takes a form the app is filling; a field the person asks for does', async () => {
  const said = [], r = await rig('fill', (area, text, fields) => said.push([text, fields?.reason]));
  const handed = () => said.filter(([text]) => text === 'background application handed to the person').map(([, reason]) => reason);
  assert.equal((await r.controller.reveal(r.id, '', 'check')).ok, false, 'nothing to show: no check is the person\'s yet');
  assert.deepEqual(handed(), [], 'the fill goes on as the app\'s own');
  assert.equal((await r.controller.reveal(r.id, 'Notice period')).ok, true);
  assert.deepEqual(handed(), ['review_requested'], 'their own press on a field takes it, as before');
  assert.equal((await r.controller.reveal(r.id, '', 'check')).ok, true, 'once it is theirs, the check is shown');
});
