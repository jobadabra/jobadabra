// A sensitive question the person answered themselves stops blocking its job (owner, 18 Dec 2026: "Yes, your saved answer counts": a job still said "needs your answer" after its sensitive question was
// saved). Plays the real path: the job's gap queued (lib/queue-job-missing.js), answered with the drawer's own save
// (lib/question-answer.js answerKey) into a real store, then the readiness match (lib/triage-match.js missingOf) with what the answers page answers now (lib/questions.js answeredKeys).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createStorage} from '../../../lib/storage.js';
import * as questions from '../../../lib/questions.js';
import * as verdicts from '../../../lib/question-verdicts.js';
import {queueMissing} from '../../../lib/queue-job-missing.js';
import {openShown} from '../../../lib/question-lists.js';
import {answerKey} from '../../../lib/question-answer.js';
import {keyOf} from '../../../renderer/question-filter.js';
import {compareReads, missingOf} from '../../../lib/triage-match.js';

const ASKED = 'Do you consider yourself to have a disability?';
const JOB = {url: 'https://jobs.example/sre', company: 'Example Health'};
const noAi = {client: {messages: {create: async () => ({content: [{type: 'text', text: '{}'}]})}}, apiKey: 'test'};   // answers nothing: no spend, no new verdict
const fresh = judged => { const s = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-sensitive-')), {encrypt: v => v, decrypt: v => v}); s.saveSettings({store: 'sqlite', telemetry: false, questionVerdicts: judged}); return s; };
const matchNow = async s => missingOf([ASKED], verdicts.cached(s), [], () => '', await questions.answeredKeys(s)).missing;
const ofAsked = list => (list || []).filter(row => row.question === ASKED).map(row => row.key);

for (const flag of ['sensitive', 'person_only']) {
  test(`a ${flag} question blocks until the person saves an answer${flag === 'sensitive' ? '; then it is covered and leaves the answers queue' : ', and stays theirs on each form even then'}`, async () => {
    const s = fresh({[keyOf(ASKED)]: {reuse: 'reusable', covered_by: '', sensitive: flag === 'sensitive', person_only: flag === 'person_only', question: ASKED, asked: 1, v: 9}});
    assert.deepEqual((await matchNow(s)).map(item => item.kind), ['answer'], 'nothing saved: only the person can answer it');
    const queued = await queueMissing(s, JOB, {check: async () => ({questions: [ASKED], match: {missing: await matchNow(s), unjudged: 0, unnamed: 0}}), questions, verdicts});
    assert.equal(queued.added, 1);
    const [key] = ofAsked((await openShown(s, {ai: noAi})).learned);
    assert.ok(key, 'the drawer offers it');
    assert.equal((await answerKey(s, key, 'No', {mark: {kind: 'choice', options: ['Yes', 'No']}, ai: noAi})).ok, true);
    assert.deepEqual(ofAsked((await openShown(s, {ai: noAi})).learned), [], 'answered: the drawer no longer offers it');
    if (flag === 'sensitive') assert.deepEqual(await matchNow(s), [], 'the person\'s own saved answer covers it: the job stops asking');
    else assert.deepEqual((await matchNow(s)).map(item => item.kind), ['answer'], 'an own-words consent or in-person question is never ticked for them (owner, 14 Nov 2026)');
    const compared = (await compareReads(s, [{url: JOB.url, questions: [ASKED]}], {ai: noAi, facts: [], contactKeys: async () => ({})}))[JOB.url];   // what a Save runs on every stored check (lib/apply-readiness.js compareAgain)
    assert.equal(compared.missing.length, flag === 'sensitive' ? 0 : 1, 'the stored check compared again after the Save: the Needs you first row follows it');
  });
}
