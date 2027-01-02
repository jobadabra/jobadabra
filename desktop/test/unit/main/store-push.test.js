// The push to the account's copy on our servers (lib/store-push.js), against a fake server that keeps the route's rules: only with the yes, only the named fields,
// only what changed, the same opId again after being offline, deletes, and two computers.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {WORDS_VERSION} from '../../../lib/store-consent.js';
import {phoneLists} from '../../../lib/phone-lists.js';
import {createStoreRun} from '../../../lib/store-run.js';
import {LIST_FIELDS, OPS_MAX, pushStore as push, recordsOf, STATE_FILE} from '../../../lib/store-push.js';

// The site's answer about the yes, as it stands on this computer unless a test says otherwise.
const pushStore = (storage, options) => push(storage, {ask: async () => ({open: true}), ...options});

// Applies ops the way shared/store/sync.js does: a repeated opId does nothing again, a field is merged when the server still holds `was`.
function server() {
  const records = new Map(), ops = new Map(), requests = [];
  let rev = 0;
  const key = op => `${op.table}/${op.table === 'matches' ? op.urlKey : op.id}`;
  const apply = op => {
    if (ops.has(op.opId)) return ops.get(op.opId);
    const held = records.get(key(op));
    let result;
    if (op.delete) {
      if (held && held.rev !== op.base) result = {status: 'refused', why: 'newer'};
      else { records.delete(key(op)); result = {status: 'ok', rev: ++rev}; }
    } else if (!held && op.base > 0) result = {status: 'gone'};
    else {
      const data = op.table === 'lists' ? {} : {...held?.data};
      for (const [field, value] of Object.entries(op.set)) if (!held || op.table === 'lists' || held.rev === op.base || data[field] === op.was?.[field]) data[field] = value;
      records.set(key(op), {rev: ++rev, data});
      result = {status: 'ok', rev, id: op.id};
    }
    ops.set(op.opId, result);
    return result;
  };
  const post = async batch => { requests.push(batch); return {ok: true, results: batch.map(op => ({opId: op.opId, ...apply(op)}))}; };
  return {records, requests, post, apply};
}

const computer = (yes = '2026-12-31T10:00:00Z') => {
  const files = {}, settings = yes ? {storeConsent: {yes: {version: WORDS_VERSION, at: yes}}} : {};
  return {files, settings: () => settings, saveSettings: change => Object.assign(settings, change), readText: name => files[name] || '', writeText: (name, text) => { files[name] = text; }};
};
const on = fn => async () => {
  process.env.JOBADABRA_SERVER_STORE = '1';
  try { await fn(); } finally { delete process.env.JOBADABRA_SERVER_STORE; }
};
const job = (id, more = {}) => ({id, url: `https://jobs.example/${id}`, url_key: `https://jobs.example/${id}`, title: 'Nurse', stage: 'Saved', ...more});
const tables = (...applications) => ({applications, matches: []});

test('nothing leaves without the switch and the stored yes', async () => {
  const site = server();
  try {
    process.env.JOBADABRA_SERVER_STORE = '0';
    assert.deepEqual(await pushStore(computer(), {tables: tables(job('a')), post: site.post}), {ok: false, reason: 'no consent', sent: 0});
    process.env.JOBADABRA_SERVER_STORE = '1';
    assert.equal((await pushStore(computer(null), {tables: tables(job('a')), post: site.post})).reason, 'no consent');
  } finally { delete process.env.JOBADABRA_SERVER_STORE; }
  assert.equal(site.requests.length, 0);
});

test('only the named fields leave: never notes, letters, answers, contacts or what was said', on(async () => {
  const site = server();
  await pushStore(computer(), {tables: tables(job('a', {notes: 'SECRET', cover_letter: 'SECRET', answers_captured: 'SECRET', questions: 'SECRET', contact: 'SECRET', employer_feedback: 'SECRET', kit_inputs: 'SECRET'})), post: site.post});
  assert.ok(site.requests.length && !JSON.stringify(site.requests).includes('SECRET'));
}));

test("only numbers of why a job scored leave, and no unknown nested key of any field", on(async () => {
  const fit_detail = {strengths: 'CV-SENTENCE', gaps: 'CV-SENTENCE', parts: {role_fit: 80, growth: null, new_part: 'CV-SENTENCE'}, evidence: {requirements: [{evidence: 'CV-SENTENCE'}]}, other: 'CV-SENTENCE'};
  const row = {id: 'm1', url: 'https://example.com/1', url_key: 'https://example.com/1', title: 'Nurse', reason: 'CV-SENTENCE', fit_detail, salary: {note: 'CV-SENTENCE'}, languages: ['German +', {note: 'CV-SENTENCE'}], technologies: 'Excel'};
  const site = server(), mac = computer();
  await pushStore(mac, {tables: {applications: [], matches: [row]}, post: site.post});
  const {set} = site.requests[0][0];
  assert.deepEqual([set.fit_detail, set.languages, set.technologies, 'salary' in set], [{parts: {role_fit: 80}}, ['German +'], 'Excel', false]);
  assert.doesNotMatch(JSON.stringify([site.requests, mac.files]), /CV-SENTENCE/);
}));

test('a private answer, or one not yet judged, is never in a push: not from an application, a match, a list item or prepare_inputs', on(async () => {
  const site = server(), mac = computer();
  const held = {answers: 'PRIVATE', answers_captured: 'PRIVATE', questions: [{q: 'Religion?', a: 'PRIVATE'}], prepare_inputs: {answers: {Health: 'PRIVATE'}, private: null}, profile: 'PRIVATE', settings: {prepare_inputs: 'PRIVATE'}};
  const item = {id: 'a', title: 'Nurse', ...held};
  await pushStore(mac, {tables: {applications: [job('a', held)], matches: [{id: 'm', url: 'https://jobs.example/m', url_key: 'https://jobs.example/m', title: 'Nurse', ...held}], ...held}, lists: {focus: [item], applying: [item]}, made: 'T1', post: site.post});
  const ops = site.requests.flat();
  assert.ok(ops.length && !JSON.stringify(ops).includes('PRIVATE'), JSON.stringify(ops));
  assert.deepEqual([...new Set(ops.map(op => op.table))].sort(), ['applications', 'lists', 'matches'], 'no texts and no settings table is sent at all');
}));

test('a list row carries only what the phone copy does (lib/phone-lists.js), and one without an id is left here', on(async () => {
  const {focus, applying} = phoneLists({focus: [{headline: 'Call', place: 'up_next'}], applying: [{id: 'a', stage: 'ready', count: 1}], now: Date.parse('2026-12-31T10:00:00Z')});
  assert.deepEqual(LIST_FIELDS.focus, Object.keys(focus[0]));
  assert.ok(LIST_FIELDS.applying.every(name => name === 'urlKey' || name in applying[0]));   // urlKey is the job's, found by the row's link
  // The contract's own example (the site's server-store design): the row carries the link key its job's record is sent with.
  const jobs = {matches: [{id: 'm3', url: 'https://jobs.example/3', url_key: 'jobs.example/3', title: 'Role 3', company: 'Example'}]};
  const records = recordsOf(jobs, {focus: [...focus, {...focus[0], id: 'f1'}], applying: [{...applying[0], url: 'https://jobs.example/3'}, {...applying[0], id: 'nowhere', url: 'https://jobs.example/none'}]});
  assert.deepEqual([...records.keys()], ['matches/m3', 'lists/focus:f1', 'lists/applying:a']);
  assert.deepEqual(records.get('lists/applying:a').data, {urlKey: records.get('matches/m3').urlKey, step: 'ready', section: '', mark: '', form: '', count: 1, order: 0});
}));

test('a second push sends nothing; a change sends only that field; a job gone here is deleted there', on(async () => {
  const site = server(), mac = computer();
  await pushStore(mac, {tables: tables(job('a'), job('b')), post: site.post});
  assert.deepEqual(await pushStore(mac, {tables: tables(job('a'), job('b')), post: site.post}), {ok: true, sent: 0});
  await pushStore(mac, {tables: tables(job('a', {stage: 'Applied'})), post: site.post});
  const [changed, gone] = site.requests.at(-1);
  assert.deepEqual([changed.set, changed.was, gone.delete, gone.id], [{stage: 'Applied'}, {stage: 'Saved'}, true, 'b']);
  assert.deepEqual([...site.records.keys()], ['applications/a']);
}));

test('a table that could not be read deletes nothing', on(async () => {
  const site = server(), mac = computer();
  await pushStore(mac, {tables: tables(job('a')), post: site.post});
  assert.equal((await pushStore(mac, {tables: {matches: []}, post: site.post})).sent, 0);
  assert.equal(site.records.size, 1);
}));

test('offline, and an answer lost on the way, send the same opIds again and nothing happens twice', on(async () => {
  const site = server(), mac = computer();
  assert.equal((await pushStore(mac, {tables: tables(job('a')), post: async () => { throw new Error('no network'); }})).reason, 'offline');
  const lost = await pushStore(mac, {tables: tables(job('a')), post: async ops => { await site.post(ops); return {ok: false, error: 'no answer'}; }});
  assert.equal(lost.reason, 'offline');
  assert.equal((await pushStore(mac, {tables: tables(job('a')), post: site.post})).ok, true);
  assert.equal(site.requests[0][0].opId, site.requests[1][0].opId);
  assert.equal(site.records.get('applications/a').rev, 1);
}));

test('a refusal by the site is handed on by its name, anything else reads as offline', on(async () => {
  for (const [error, reason] of [['not trusted', 'not trusted'], ['taken', 'taken'], ['moved', 'offline']]) {
    const storage = computer(), post = async () => ({ok: false, status: 409, error});
    assert.equal((await pushStore(storage, {tables: tables(job('a')), post})).reason, reason);
  }
}));

const many = count => Array.from({length: count}, (_, i) => job(`j${i}`));

test('a store that comes back empty deletes nothing there, however long it lasts', on(async () => {
  const site = server(), mac = computer();
  await pushStore(mac, {tables: tables(job('a'), job('b')), post: site.post, now: () => 0});
  for (const at of [1, 30 * 24 * 60 * 60_000]) {
    assert.deepEqual(await pushStore(mac, {tables: tables(), post: site.post, now: () => at}), {ok: true, sent: 0, held: 'many gone'});
  }
  assert.equal(site.records.size, 2);
}));

test('another store never deletes what it does not hold', on(async () => {
  const site = server(), mac = computer();
  await pushStore(mac, {tables: {...tables(job('a'), job('b')), store: 'notion:1'}, post: site.post});
  await pushStore(mac, {tables: {...tables(job('c')), store: 'sqlite'}, post: site.post});
  await pushStore(mac, {tables: {...tables(job('c')), store: 'sqlite'}, post: site.post});
  assert.deepEqual([...site.records.keys()].sort(), ['applications/a', 'applications/b', 'applications/c']);
  assert.equal(site.requests.flat().filter(op => op.delete).length, 0);
}));

test('a lost database replaced by an empty one, filled day by day, deletes nothing old', on(async () => {
  const site = server(), mac = computer(), day = 24 * 60 * 60_000, found = [];
  await pushStore(mac, {tables: {...tables(...many(30)), store: 'sqlite:one'}, post: site.post, now: () => 0});
  for (let at = 1; at <= 10; at++) {
    found.push(job(`new${at}`));
    await pushStore(mac, {tables: {...tables(...found), store: 'sqlite:two'}, post: site.post, now: () => at * day});
  }
  assert.equal(site.requests.flat().filter(op => op.delete).length, 0);
  assert.equal(site.records.size, 40);
}));

test('most of a table gone waits a week; a clean-up of a few does not wait', on(async () => {
  const site = server(), mac = computer(), week = 7 * 24 * 60 * 60_000;
  await pushStore(mac, {tables: tables(...many(30)), post: site.post, now: () => 0});
  assert.deepEqual(await pushStore(mac, {tables: tables(...many(29)), post: site.post, now: () => 1}), {ok: true, sent: 1});
  assert.equal((await pushStore(mac, {tables: tables(...many(5)), post: site.post, now: () => 2})).held, 'many gone');
  assert.equal(site.records.size, 29);
  assert.deepEqual(await pushStore(mac, {tables: tables(...many(5)), post: site.post, now: () => 2 + week}), {ok: true, sent: 24});
  assert.equal(site.records.size, 5);
}));

test('busy is sent again with the same opId', on(async () => {
  const mac = computer(), seen = [];
  const busy = async ops => { seen.push(...ops); return {ok: true, results: ops.map(op => ({opId: op.opId, status: 'busy'}))}; };
  assert.equal((await pushStore(mac, {tables: tables(job('a')), post: busy})).reason, 'busy');
  await pushStore(mac, {tables: tables(job('a')), post: busy});
  assert.equal(seen[0].opId, seen[1].opId);
}));

test('two computers: each merges its own field, and neither undoes the other', on(async () => {
  const site = server(), mac = computer(), pc = computer();
  await pushStore(mac, {tables: tables(job('a')), post: site.post});
  await pushStore(pc, {tables: tables(job('a')), post: site.post});
  await pushStore(mac, {tables: tables(job('a', {stage: 'Applied'})), post: site.post});
  await pushStore(pc, {tables: tables(job('a', {title: 'Senior nurse'})), post: site.post});
  assert.deepEqual([site.records.get('applications/a').data.stage, site.records.get('applications/a').data.title], ['Applied', 'Senior nurse']);
}));

test('many records go in requests of at most 200', on(async () => {
  const site = server();
  await pushStore(computer(), {tables: tables(...Array.from({length: OPS_MAX + 5}, (_, i) => job(`j${i}`))), post: site.post});
  assert.deepEqual(site.requests.map(batch => batch.length), [OPS_MAX, 5]);
}));

test("a quarter of an hour with nothing new still sends the header's date, and only after a round that read everything", on(async () => {
  const site = server(), mac = computer(), lists = {focus: [{id: 'f1', title: 'Call'}], applying: []}, made = () => site.records.get('lists/lists:meta').data.made;
  const at = (hour, minute = 0) => `2026-12-31T${hour}:${String(minute).padStart(2, '0')}:00.000Z`;
  const round = (when, read = tables(job('a'))) => pushStore(mac, {tables: read, lists, made: when, post: site.post});
  await round(at(10));
  await round(at(10, 9));
  assert.equal(made(), at(10), 'a round soon after sends no date again');
  await round(at(10, 30), {matches: []});
  assert.equal(made(), at(10), 'applications were not read');
  // The app's quarter-hours (lib/store-run.js EVERY_MS), a round a little early or late: each one carries the date, so the phone's is never much older than that.
  for (const [hour, minute] of [[10, 45], [10, 59], [11, 14], [11, 29]]) {
    await round(at(hour, minute));
    assert.equal(made(), at(hour, minute));
  }
}));

test('an Applying row whose link is spelled another way than its job stays on the phone', on(async () => {
  const site = server(), mac = computer(), url = job('a').url;
  const lists = spelled => ({focus: [], applying: [{id: 'a', step: 'ready', url: spelled}], links: {[spelled]: url}});   // job('a') has url_key == url
  await pushStore(mac, {tables: tables(job('a')), lists: lists(url), made: 'T1', post: site.post});
  assert.ok(site.records.has('lists/applying:a'));
  for (const spelled of [`${url}/`, `${url}?utm_source=mail`]) await pushStore(mac, {tables: tables(job('a')), lists: lists(spelled), made: 'T2', post: site.post});
  assert.ok(site.records.has('lists/applying:a'));
}));

test('lists:meta only after the first upload finished, with the locked copy\'s date, and again when any list changed', on(async () => {
  const site = server(), mac = computer();
  const lists = {focus: [{id: 'f1', title: 'Call'}], applying: []};
  await pushStore(mac, {tables: {matches: []}, lists, made: 'T1', post: site.post});
  assert.ok(!site.records.has('lists/lists:meta'), 'applications were not read yet');
  await pushStore(mac, {tables: tables(job('a')), lists, made: 'T2', post: site.post});
  assert.equal(site.records.get('lists/lists:meta').data.made, 'T2');
  await pushStore(mac, {tables: tables(job('a', {stage: 'Applied'})), lists, made: 'T3', post: site.post});
  assert.equal(site.records.get('lists/lists:meta').data.made, 'T2', 'no list changed');
  await pushStore(mac, {tables: tables(job('a', {stage: 'Applied'})), lists: {...lists, applying: [{id: 'a', step: 'ready', url: job('a').url}]}, made: 'T4', post: site.post});
  assert.equal(site.records.get('lists/lists:meta').data.made, 'T4');
}));

test('a new yes after a withdrawal sends everything again', on(async () => {
  const site = server(), mac = computer();
  await pushStore(mac, {tables: tables(job('a')), post: site.post});
  mac.saveSettings({storeConsent: {yes: {version: WORDS_VERSION, at: 'later'}}});
  assert.equal((await pushStore(mac, {tables: tables(job('a')), post: site.post})).sent, 1);
  assert.equal(JSON.parse(mac.files[STATE_FILE]).yes, 'later');
}));

test('a yes withdrawn and given again from another computer sends everything again; no answer sends nothing', on(async () => {
  const site = server(), mac = computer();
  await pushStore(mac, {tables: tables(job('a')), post: site.post});
  assert.equal((await pushStore(mac, {tables: tables(job('a')), post: site.post, ask: async () => ({open: false})})).reason, 'offline');
  site.records.clear();
  const again = async () => { mac.saveSettings({storeConsent: {yes: {version: WORDS_VERSION, at: 'elsewhere'}}}); return {open: true}; };
  assert.equal((await pushStore(mac, {tables: tables(job('a')), post: site.post, ask: again})).sent, 1);
  assert.equal(site.records.size, 1);
  const gone = async () => { mac.saveSettings({storeConsent: {yes: null}}); return {open: true}; };
  assert.equal((await pushStore(mac, {tables: tables(job('a')), post: site.post, ask: gone})).reason, 'no consent');
}));

// The site's own answer when it keeps its value: "ok", with the fields it did not take.
const keeping = (site, fields) => async batch => { const answer = await site.post(batch); return {...answer, results: answer.results.map((result, i) => (batch[i].table === 'applications' && !batch[i].delete ? {...result, kept: fields.filter(field => field in batch[i].set)} : result))}; };

test('the record of what was sent is lost: what the copy does not take is not counted as sent, is written down, and the person\'s next change goes', on(async () => {
  const site = server(), mac = computer(), post = keeping(site, ['stage']);
  await pushStore(mac, {tables: tables(job('a')), post: site.post});
  mac.files[STATE_FILE] = '';   // lost: another Mac's first push, or a damaged file
  const got = await pushStore(mac, {tables: tables(job('a', {stage: 'Dismissed'})), post});
  assert.deepEqual([got.sent, got.differs], [0, 1]);
  assert.deepEqual(JSON.parse(mac.files[STATE_FILE]).sent['applications/a'].kept, ['stage']);
  site.requests.length = 0;
  assert.equal((await pushStore(mac, {tables: tables(job('a', {stage: 'Dismissed'})), post})).differs, 1, 'still said, not asked again');
  assert.deepEqual(site.requests, [[]]);   // only the empty ask
  const later = await pushStore(mac, {tables: tables(job('a', {stage: 'Applied'})), post: site.post});
  assert.deepEqual([later.sent, later.differs], [1, undefined]);
  assert.equal(site.records.get('applications/a').data.stage, 'Applied');
}));

test('a delete the copy refuses is not counted as sent', on(async () => {
  const site = server(), mac = computer();
  await pushStore(mac, {tables: tables(job('a'), job('b')), post: site.post});
  site.records.get('applications/a').rev += 50;   // changed there since
  const got = await pushStore(mac, {tables: tables(job('b')), post: site.post});
  assert.deepEqual([got.sent, got.differs], [0, 1]);
}));

test('a copy deleted and started again by another computer takes nothing from this one, also after its yes is a new date', on(async () => {
  const mac = computer(), bodies = [];
  let id = 'one';
  const post = async ops => { bodies.push(ops.length); const known = mac.settings().storeId; return known && known !== id ? {ok: false, error: 'store changed', store: id} : {ok: true, store: id, results: ops.map(op => ({opId: op.opId, status: 'ok', rev: 1}))}; };
  await pushStore(mac, {tables: tables(job('a')), post});
  assert.equal(mac.settings().storeId, 'one');
  id = 'two';
  mac.saveSettings({storeConsent: {yes: {...mac.settings().storeConsent.yes, at: 'another yes, made elsewhere'}}});
  assert.deepEqual(await pushStore(mac, {tables: tables(job('a')), post}), {ok: false, reason: 'restarted', sent: 0});
  assert.equal(mac.settings().storeId, 'one', 'not adopted');
  assert.deepEqual(bodies, [1, 1], 'one round, refused for the id it named, and nothing after it');
}));

test('with nothing to send the site is still asked, so a computer that lost the right to write learns it', on(async () => {
  const mac = computer(), bodies = [];
  let writer = true;
  const post = async ops => { bodies.push(ops.length); return writer ? {ok: true, store: 'one', results: ops.map(op => ({opId: op.opId, status: 'ok', rev: 1}))} : {ok: false, error: 'taken'}; };
  await pushStore(mac, {tables: tables(job('a')), post});
  bodies.length = 0; writer = false;
  assert.deepEqual(await pushStore(mac, {tables: tables(job('a')), post}), {ok: false, reason: 'taken', sent: 0});
  assert.deepEqual(bodies, [0]);
}));

test('a row answered "busy" stays to be sent, and the round does not count as copied', on(async () => {
  const site = server(), mac = computer();
  const busy = async batch => { const answer = await site.post(batch.filter(op => op.id !== 'b')); return {...answer, results: [...answer.results, ...batch.filter(op => op.id === 'b').map(op => ({opId: op.opId, status: 'busy'}))]}; };
  const run = createStoreRun(mac, {env: {JOBADABRA_SERVER_STORE: '1'}, log: () => {}, lists: async () => null, parts: {agreed: () => true, readTables: async () => tables(job('a'), job('b')), readLinks: async () => ({}), pushStore: (storage, options) => pushStore(storage, {...options, post: busy})}});
  await run.run();
  assert.equal(run.state().copiedAt, null);
  assert.equal(JSON.parse(mac.files[STATE_FILE]).pending.length, 1);
}));

test('a full copy: the round stops and the card keeps the older time, but what was deleted here still goes, and the rest once there is room', on(async () => {
  const site = server(), mac = computer(), many = Array.from({length: OPS_MAX + 5}, (_, i) => job(`n${i}`));
  let full = false;
  const post = async batch => { if (!full) return site.post(batch); site.requests.push(batch); return {ok: true, results: batch.map(op => ({opId: op.opId, ...(op.delete ? site.apply(op) : {status: 'refused', why: 'full'})}))}; };
  const settings = mac.settings(), all = {now: [job('a'), job('b'), job('c')]};
  let clock = Date.parse('2027-01-01T08:00:00Z');
  const copy = createStoreRun(mac, {env: {JOBADABRA_SERVER_STORE: '1'}, now: () => clock, parts: {readTables: async () => tables(...all.now), readLinks: async () => ({}), pushStore: (storage, options) => pushStore(storage, {...options, post})}});
  assert.equal((await copy.run()).ok, true);
  const first = settings.storeCopiedAt;
  full = true; clock += 3600_000; all.now = [job('a'), job('b'), ...many]; site.requests.length = 0;
  assert.deepEqual(await copy.run(), {ok: false, reason: 'full', sent: 1});
  assert.deepEqual([settings.storeCopiedAt, settings.storeStopped], [first, 'full'], 'nothing new was taken: the older time stays, and the card says why');
  assert.equal(site.records.has('applications/c'), false, 'the deleted one is gone there too');
  assert.equal(site.requests.length, 2, 'one refused request, one for the delete');
  full = false; clock += 3600_000;
  assert.equal((await copy.run()).ok, true);
  assert.equal(site.records.size, many.length + 2);
  assert.notEqual(settings.storeCopiedAt, first);
  assert.equal(settings.storeStopped, null);
}));

test('a row the copy cannot take is never counted as sent: reported, told once, and sent again only when it changes', on(async () => {
  const site = server(), mac = computer();
  const post = async batch => { site.requests.push(batch); return {ok: true, results: batch.map(op => ({opId: op.opId, ...(op.set?.title === 'Bad' ? {status: 'invalid'} : site.apply(op))}))}; };
  const go = title => pushStore(mac, {tables: tables(job('a'), job('b', {title})), post});
  assert.deepEqual(await go('Bad'), {ok: true, sent: 1, differs: 1, invalid: 1});
  assert.deepEqual(await go('Bad'), {ok: true, sent: 0, differs: 1}, 'not asked again, and still not called copied');
  assert.deepEqual(await go('Nurse'), {ok: true, sent: 1});
}));
