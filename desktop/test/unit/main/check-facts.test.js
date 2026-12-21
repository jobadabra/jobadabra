// The form check's look-up of an open question in what the person saved (lib/check-facts.js, A76): what the AI gets, which of its answers count, when it is asked again, and what the check then says.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {FACT_RULE} from '../../../shared/app-core/answer-facts.js';
import {completeHistory, lookUp, mayLookUp} from '../../../lib/check-facts.js';
import {factsLookedUp, startFactCounts} from '../../../lib/check-facts-counts.js';
import {createStorage} from '../../../lib/storage.js';
import {createReadiness, pack} from '../../../lib/apply-readiness.js';
import * as engine from '../../../lib/store/engine.js';
import {compareReads, matchReads} from '../../../lib/triage-match.js';

const PROFILE = '## Languages\n- English: C1\n- Romanian: native\n- Salary expectation, UK (GBP): 90000 GBP/year\n## Experience\nPlatform Engineer at Acme, a SaaS company: Python and Go';
const CV = {jobs: [{company: 'Acme', roles: [{title: 'Engineer', period: '2020 - Present'}]}]};
const GIVEN = {profile: PROFILE, standard: '- Willing to relocate: Yes', cvFacts: 'Jobs, most recent first:\nemployer: Acme | period: 2020 - Present', cv: CV};
const URL = 'https://jobs.example/1', at = label => ({url: URL, label}), key = label => `${URL}|${label}`;

function storage() {
  const made = createStorage(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-facts-')), 'x'), {encrypt: v => v, decrypt: v => v});
  made.saveSettings({telemetry: false});   // the shared label meanings are never asked of the live site (test/no-live-site.mjs)
  return made;
}
/** A stand-in AI: `says[question]` = {kind, lines, says}; a question it does not know gets no verdict. */
function ai(says) {
  const calls = [];
  return {calls, messages: {create: async (body, options) => {
    const asked = JSON.parse(body.messages[0].content.match(/<questions>\n(.*)\n<\/questions>/s)[1]);
    calls.push({body, options, asked});
    return {content: [{type: 'text', text: JSON.stringify({verdicts: asked.filter(item => says[item.question]).map(item => ({id: item.id, kind: 'plain', lines: [], ...says[item.question]}))})}], usage: {}};
  }}};
}

test('the AI gets the values, the CV and each job\'s place, with the fill\'s own rule, in one call', async () => {
  const client = ai({});
  await lookUp(storage(), [at('Salary expectations'), at('Which languages do you speak?')], {given: GIVEN, client, jobOf: async () => ({company: 'Fin', title: 'SRE', place: 'London'})});
  assert.equal(client.calls.length, 1);
  const [{body, options, asked}] = client.calls, system = body.system.map(part => part.text).join('\n');
  assert.ok(system.includes(FACT_RULE), 'the fill and the check read one rule');
  for (const saved of ['English: C1', '90000 GBP/year', 'employer: Acme', 'Willing to relocate: Yes']) assert.ok(system.includes(saved), saved);
  assert.deepEqual(asked[0].job, {company: 'Fin', title: 'SRE', place: 'London'});
  assert.equal(options.headers['x-jp-action'], 'check_facts');
});

test('a question counts as answered only on lines that are really saved; an ambiguous one, an unsaved line, a statement only the person can make and no reply stay open', async () => {
  const labels = {languages: 'Which languages do you speak?', main: 'What is your main development language', invented: 'Do you have a licence?', partly: 'French and English?', board: 'Any directorships?', silent: 'Anything else?', bare: 'Do you know Rust?'};
  const client = ai({
    [labels.languages]: {lines: ['English: C1', '- Romanian: native'], says: 'answered'},
    [labels.main]: {lines: ['Platform Engineer at Acme, a SaaS company: Python and Go'], says: 'ambiguous'},
    [labels.invented]: {lines: ['Driving licence: B, since 2015'], says: 'answered'},
    [labels.partly]: {lines: ['English: C1', 'French: B2 since school'], says: 'answered'},
    [labels.board]: {kind: 'person', lines: ['Platform Engineer at Acme, a SaaS company: Python and Go'], says: 'answered'},
    [labels.bare]: {lines: [], says: 'answered'},
  });
  const {answered, counts} = await lookUp(storage(), Object.values(labels).map(at), {given: GIVEN, client});
  assert.deepEqual([...answered], [key(labels.languages)]);
  assert.deepEqual(counts, {asked: 7, answered: 1, open: 5, noReply: 1, fromProfile: 1, fromAnswers: 0, fromCv: 0}, 'where the one answer came from is named');
});

test('"worked here before" rests on a complete work history: a CV with a job that names no period or employer, or no CV, still asks', async () => {
  const label = 'Have you ever been employed by Fin before?', says = {[label]: {kind: 'worked_here', says: 'answered'}};
  const withCv = async cv => [...(await lookUp(storage(), [at(label)], {given: {...GIVEN, cv}, client: ai(says)})).answered];
  assert.deepEqual(await withCv(CV), [key(label)]);
  assert.deepEqual(await withCv({jobs: [...CV.jobs, {company: 'Old', roles: [{title: 'Dev', period: ''}]}]}), []);
  assert.deepEqual(await withCv({jobs: [{company: '', roles: [{period: '2019'}]}]}), []);
  assert.deepEqual(await withCv(null), []);
  assert.equal(completeHistory({jobs: [{company: 'Acme', roles: []}]}), false);
});

test('a consent, a private trait, a statement only the person can make, a work permit and "only this job" are never looked up', () => {
  const item = {kind: 'answer', label: 'Q', asked: 'Q'}, plain = {reuse: 'reusable', sensitive: false};
  assert.equal(mayLookUp(item, plain), true);
  assert.equal(mayLookUp(item, {...plain, reuse: 'one_job'}), true);
  for (const verdict of [{...plain, reuse: 'consent'}, {...plain, sensitive: true}, {reuse: 'reusable'}, {...plain, person_only: true}, {...plain, asks: 'work_right'}, {...plain, asks: 'sponsorship'}, {...plain, onlyJob: true}, undefined]) assert.equal(mayLookUp(item, verdict), false);
  assert.equal(mayLookUp({...item, kind: 'detail'}, plain), false, 'an empty line of Your details is asked as that line');
});

test('nothing is asked again while the saved facts are unchanged; a change asks again, since a new line may make an answer ambiguous (Codex review on #5114)', async () => {
  const kept = storage(), client = ai({'Languages?': {lines: ['English: C1'], says: 'answered'}, 'Main language?': {says: 'open'}}), both = [at('Languages?'), at('Main language?')];
  const run = (given, asks = client) => lookUp(kept, both, {given, client: asks});
  await run(GIVEN);
  assert.deepEqual([...(await run(GIVEN)).answered], [key('Languages?')]);
  assert.equal(client.calls.length, 1, 'opening the job again costs nothing');
  await run({...GIVEN, standard: '- Willing to relocate: No'});
  assert.deepEqual(client.calls[1].asked.map(item => item.question), ['Languages?', 'Main language?']);
  const gone = await run({...GIVEN, profile: PROFILE.replace('- English: C1\n', '')}, null);
  assert.deepEqual([...gone.answered], [], 'something changed and the AI is off: no longer answered');
  const text = JSON.stringify(kept.settings().checkFacts);
  for (const secret of ['English', 'jobs.example', 'Languages']) assert.ok(!text.includes(secret), 'only keys and hashes are kept');
});

test('a busy AI, a cut or unreadable reply leaves every question open and is asked again', async () => {
  const kept = storage(), said = [];
  for (const create of [async () => { throw new Error('busy'); }, async () => ({stop_reason: 'max_tokens', content: []}), async () => ({content: [{type: 'text', text: 'no'}]})]) {
    const {answered, counts} = await lookUp(kept, [at('Q?')], {given: GIVEN, client: {messages: {create}}, log: (...args) => said.push(args)});
    assert.deepEqual([[...answered], counts], [[], {asked: 1, answered: 0, open: 0, noReply: 1, fromProfile: 0, fromAnswers: 0, fromCv: 0}]);
  }
  assert.ok(said.some(([, words]) => words.includes('failed')));
  assert.equal(kept.settings().checkFacts, undefined);
});

test('at most two calls for a check, however many questions are open', async () => {
  const client = ai({});
  await lookUp(storage(), Array.from({length: 65}, (_, i) => at(`Q${i}?`)), {given: GIVEN, client});
  assert.deepEqual(client.calls.map(call => call.asked.length), [20, 20]);
});

// The owner's jobs (21 Dec 2026): salary alone (one job), languages + worked here (another). Both said "needs your answer" with everything saved.
const verdict = (label, fields) => ({label, verdict: 'reusable', covered_by: '', value: '', topic: 'x', fact: '', asks: '', country: '', sensitive: false, person_only: false, market_pay: false, ...fields});
const reuse = {messages: {create: async () => ({content: [{type: 'text', text: JSON.stringify({verdicts: [verdict('Salary Expectations'), verdict('Which languages do you speak?'), verdict('Do you agree?', {verdict: 'consent'}), verdict('Main language?')]})}], usage: {}})}};
test('the check no longer calls a question missing that the saved facts answer, and keeps the others, on a fresh check and on a stored one', async () => {
  const kept = storage(), looked = [], reads = [{url: URL, questions: ['Salary Expectations', 'Which languages do you speak?', 'Do you agree?', 'Main language?'], picks: [1, 2, 3]}];
  const savedFacts = async (_, open) => { looked.push(open.map(item => item.label)); return {answered: new Set([key('Salary Expectations'), key('Which languages do you speak?')]), counts: {}}; };
  const parts = {ai: {client: reuse}, facts: [], answered: [], contactKeys: async () => ({}), savedFacts};
  for (const match of [matchReads, compareReads]) {
    const {missing, unjudged, consents} = (await match(kept, reads, parts))[URL];
    assert.deepEqual([missing.map(item => item.label), unjudged, consents?.length], [['Main language?'], 0, 1], 'the consent stays a fact of its own (#5072)');
  }
  assert.deepEqual(looked[0], ['Salary Expectations', 'Which languages do you speak?', 'Main language?'], 'the consent is not looked up');
  const failed = (await matchReads(kept, reads, {...parts, savedFacts: async () => null}))[URL];
  assert.equal(failed.missing.length, 3, 'a look-up that could not run changes nothing');
});

test('the counts leave as numbers only, and a look-up that asked nothing says nothing', () => {
  const sent = [];
  startFactCounts((...args) => sent.push(args));
  factsLookedUp({asked: 3, answered: 2, open: 1, noReply: 0, label: 'never'});
  factsLookedUp({asked: 0, answered: 0});
  factsLookedUp();
  startFactCounts(() => {});
  assert.deepEqual(sent, [['check_facts', {asked: 3, answered: 2, open: 1, no_reply: 0, from_profile: 0, from_answers: 0, from_cv: 0}]]);
});

test('a check that is ready only because of a saved fact is compared again, so a removed fact brings its question back (Codex review on #5114)', async () => {
  const kept = storage(), url = 'https://jobs.example/ready', question = 'Which languages do you speak?';
  kept.saveSettings({store: 'sqlite', telemetry: false});
  await engine.call(kept, 'applications', 'create', {job: {url, title: 'SRE', company: 'Acme'}, stage: 'Saved'});
  let stated = true;
  const savedFacts = async (_, open) => ({answered: new Set(stated ? open.map(item => `${item.url}|${item.label}`) : []), counts: {}});
  const parts = {ai: {client: reuse}, facts: [], answered: [], contactKeys: async () => ({}), savedFacts};
  const readiness = createReadiness({storage: kept, prepareKit: async () => ({ok: true}), readForm: async () => null, cannotRead: () => '', match: asked => matchReads(kept, asked, parts), compare: asked => compareReads(kept, asked, parts)});
  const read = {eligible: true, simple: true, questions: [question], picks: []};
  const match = (await matchReads(kept, [{url, questions: read.questions, picks: []}], parts))[url];
  assert.deepEqual([match.missing, match.bySaved], [[], true]);
  await engine.call(kept, 'applications', 'update', {app_id: (await engine.call(kept, 'applications', 'get', {url})).id, fields: {apply_readiness: pack({...read, match})}});
  assert.deepEqual((await readiness.storedCheck({url})).match.missing, []);
  stated = false;
  assert.deepEqual((await readiness.storedCheck({url})).match.missing.map(item => item.label), [question], 'the fact is gone');
  assert.deepEqual((await readiness.storedCheck({url})).match.missing.map(item => item.label), [question]);
  stated = true;
  assert.equal(await readiness.compareAgain(), 1, 'and a saved answer settles it again');
  stated = false;
  assert.equal(await readiness.compareAgain(), 1, 'a ready one is compared after a change too');
});

test('a comparison that fails never leaves a fact-settled check ready, and never overwrites a newer one; over the call limit is not judged', async () => {
  const kept = storage(), url = 'https://jobs.example/race', question = 'Which languages do you speak?';
  kept.saveSettings({store: 'sqlite', telemetry: false});
  const id = (await engine.call(kept, 'applications', 'create', {job: {url, title: 'SRE', company: 'Acme'}, stage: 'Saved'})).id;
  const read = {eligible: true, simple: true, questions: [question], picks: []}, ready = {...read, match: {missing: [], unjudged: 0, bySaved: true}};
  const store = async text => engine.call(kept, 'applications', 'update', {app_id: id, fields: {apply_readiness: text}});
  const stored = async () => (await engine.call(kept, 'applications', 'get', {url})).apply_readiness;
  let compare = async () => ({});
  const readiness = createReadiness({storage: kept, prepareKit: async () => ({ok: true}), readForm: async () => null, cannotRead: () => '', match: async () => ({}), compare: asked => compare(asked)});
  await store(pack(ready, {now: new Date('2026-12-21T00:00:00Z')}));
  assert.equal(await readiness.storedCheck({url}), null, 'timed out: not a finished check');
  const newer = pack({...read, match: {missing: [{kind: 'answer', label: 'Q', asked: 'Q'}], unjudged: 0}}, {now: new Date('2026-12-21T01:00:00Z')});
  compare = async () => { await store(newer); return {[url]: {missing: [], unjudged: 0}}; };
  await readiness.compareAgain();
  assert.equal(JSON.parse(await stored()).at, JSON.parse(newer).at, 'the newer check stays');
  assert.equal(pack({...ready, questions: ['x'.repeat(3000)]}), '', 'a fact-settled check without its questions is not stored');
  const many = Array.from({length: 41}, (_, i) => at(`Q${i}?`));
  const done = await lookUp(storage(), many, {given: GIVEN, client: ai(Object.fromEntries(many.map(item => [item.label, {says: 'open'}])))});
  assert.equal(done.left.size, 1);
});
