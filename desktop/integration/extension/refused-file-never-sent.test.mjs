// Guard: safety — Full automation must never send an application whose CV the employer's page refused, and must still send one whose CV it took.
// Why (20 Dec 2026, coordinator 27): an error that names the file ("cv.pdf is larger than 2 MB") read as the CV attached, and an application sent without it cannot be taken back.
// Real: the extension in a headless Chromium, the fill, the check before Submit, the press and the local form that counts what it receives. Stood in: the site and its AI, which always calls the form
// ready (a fooled judge), and reads the words beside the CV field as a true reader would. Every host maps to the local server; no employer, a made-up applicant.
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {CONTACT} from '../../e2e/lib/apply-fixtures.mjs';
import {FORMS, hostRules, startForms} from '../../e2e/lib/forms.mjs';
import {RESUME_FIELDS} from '../../e2e/lib/resume-fields.mjs';
import {runNight} from '../../ready-fill/night.mjs';

const NIGHT_MS = 240000;   // hang guard only: one form fills, is judged and sent in under a minute on the Mac
const FORM = FORMS.submitter, NOW = Date.now();   // clock: relative every item time is minutes or days before this one reading, compared with the night's own clock
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n').toString('base64');
const said = value => ({content: [{type: 'text', text: JSON.stringify(value)}], stop_reason: 'end_turn', usage: {}});
const userText = params => (params.messages || []).map(message => [message.content].flat().map(part => (typeof part === 'string' ? part : part?.text || '')).join('\n')).join('\n');

/** One queued, confirmed Full automation job on the form whose CV field is `name`. -> {fetchImpl, seen} */
function site(name, {fileState}) {
  const url = `https://${FORM.host}${FORM.autoPath}?resume=${name}`, seen = {results: [], asked: []};
  const item = {job: name, url, session: `night-${name}`, state: 'cloud', manualOverride: false, mode: 'auto', chosenAt: new Date(NOW - 86400000).toISOString(), autoConfirmedAt: new Date(NOW - 3600000).toISOString(),
    queuedAt: NOW - 3000000, allowIneligible: false, waitMin: 0};
  const job = {id: name, url, title: FORM.title, company: FORM.company, kit: {answers: []}, cv: PDF, letterPdf: '', item, stage: 'Kit ready', eligible: true};
  const fetchImpl = async (address, options = {}) => {
    const route = new URL(address).pathname.split('/').pop(), body = options.body ? JSON.parse(options.body) : null, reply = value => ({ok: true, status: 200, json: async () => value});
    if (route === 'batch') return reply({ok: true, line: true, task: 'auto', sentAt: new Date(NOW - 600000).toISOString(), contact: CONTACT, jobs: [job], facts: {}});
    if (route === 'progress') return reply({ok: true});
    if (route === 'reserve') return reply({ok: true, attempt: `attempt-${body.job}`});
    if (route === 'result') { seen.results.push(body); return reply({ok: true}); }
    if (route !== 'ai') return reply({});
    if (/JOB APPLICATION form/.test(body.system)) {
      seen.asked.push(/the page wrote beside it/.test(userText(body).split('Buttons and links')[0]) ? 'form, with the words beside the CV' : 'form');
      return reply(said({answer: 'ready', blocked_kind: '', needs: '', needs_kind: '', step: 'final', next_control: '', submit_control: 'Submit Application', bot_check: false, login_wall: false, account_to_create: false, confidence: 0.99, file_state: fileState || 'accepted'}));
    }
    if (/confirmation that an application was submitted/.test(body.system)) return reply(said({confirmation: /successfully submitted/.test(userText(body)), bot_check: false}));
    return reply({error: 'not asked here'});
  };
  return {fetchImpl, seen};
}

let forms;
before(async () => { forms = await startForms(); });
after(async () => { await forms?.close(); });

for (const [name, cv] of Object.entries(RESUME_FIELDS)) {
  test(`${name}: ${cv.sends ? 'the application goes out once' : 'nothing is sent'}`, {timeout: NIGHT_MS}, async () => {
    const s = site(name, cv), before = forms.posts.length;
    await runNight({chromium, site: 'https://site.example', token: 't', task: 'auto', fetchImpl: s.fetchImpl, extraArgs: [`--host-resolver-rules=${hostRules(forms.port)}`, '--ignore-certificate-errors'], launchOptions: {ignoreHTTPSErrors: true}});
    const told = `asked: ${s.seen.asked.join(', ')}; result: ${s.seen.results.map(result => `${result.state} ${result.why}`).join(', ')}`;
    assert.equal(forms.posts.length - before, cv.sends ? 1 : 0, told);
    assert.deepEqual(s.seen.results.map(result => result.state), [cv.sends ? 'submitted' : 'not_submitted'], told);
    assert.ok(s.seen.asked.length, 'the form was never judged: this case proves nothing');
    if (cv.fileState) assert.ok(s.seen.asked.includes('form, with the words beside the CV'), told);
  });
}
