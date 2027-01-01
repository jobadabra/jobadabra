/* global document */
// The job drawer's Preparation and Submitted parts in every state (owner's design, 22 Dec 2026): what is a draft is never shown as sent, and a sent form shows its own fields. Layer 2: the app's demo window.
// Job: serve stored answers
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
const url = key => `https://jobs.tabs.example/${key}`;
const fence = value => `\n\n\`\`\`json\n${JSON.stringify(value)}\n\`\`\``;
const KIT = {version: 1, model: 'claude-sonnet-5-5', eligible: true, eligibility_note: '', check_before_sending: ['Confirm the start date.'], highlights: ['Ran on-call for 40 services'],
  cover_letter: 'Dear team,\n\nHello.', answers: [{question: 'Why us?', answer: 'The work.', needs_review: false}, {question: 'Salary?', answer: '140,000 CHF', needs_review: true}]};
const kit = (over = {}, how = 'No form read.') => `Drafted by claude-sonnet-5-5 for Engineer. ${how} Review before sending; nothing was submitted.\n\n### Machine-readable kit${fence({...KIT, ...over})}`;
const record = over => `Frozen${fence({version: 1, recorded_at: '2026-12-22T09:00:00', job: {title: 'Engineer', company: 'Northwind', applied_on: '2026-12-22', ats: 'ashby'}, run: {agent: 'Extension'}, answers: [], ...over})}`;
const FORM = {answers_captured: 'Form', cv: 'CV Alex Example.pdf', answers: [{question: 'Email', answer: 'alex@example.com', draft: null}, {question: 'Salary?', answer: '150,000 CHF', draft: '140,000 CHF'},
  {question: 'I agree to the Mutual Arbitration Agreement.', answer: 'Yes', draft: null, accepted: 'sent'},
  {question: 'I agree to the terms.', answer: 'Yes', draft: null, accepted: 'filling'}]};
const DRAFTS = {answers_captured: 'Kit draft', cv: 'cv.pdf · 17246d6c88', cover_letter: 'Dear team,\n\nHello.', answers: [{question: 'Why us?', answer: 'The work.', draft: 'The work.'}]};
const K = '📝 Application kit', R = '🗂 Application record';
const page = (sections, applied = '') => ({sections, files: [], app: applied ? {applied_on: applied, stage: 'Applied', channel: 'Direct'} : {}});
const PAGES = {
  draft: page({[K]: kit()}), fromForm: page({[K]: kit({}, 'Form questions read from Greenhouse.')}), notEligible: page({[K]: kit({eligible: false, eligibility_note: 'needs a Swiss permit'})}),
  nothing: page({}), noRecord: page({[K]: kit()}, '2026-12-22'), sent: page({[K]: kit(), [R]: record(FORM)}, '2026-12-22'), drafts: page({[K]: kit(), [R]: record(DRAFTS)}, '2026-12-22'),
  whys: {...page({[R]: record(FORM)}, '2026-12-22'), whys: [{question: 'Email', answer: 'alex@example.com', code: 'whyDetails'}, {question: 'Salary?', answer: 'another value', code: 'whyKit'}]},
  noAnswers: page({[R]: record({answers_captured: 'None'})}, '2026-12-22'),
  older: page({[K]: 'Drafted earlier.\n\n### 💡 Lead with\n\n- Built the platform', '🎤 Interview prep': '### 🎤 Questions to expect\n\n- Tell me about an outage'}),
};
let states;

before(() => {
  if (needsElectron.skip) return;
  states = probeWindow({files: {'job-pages.json': Object.fromEntries(Object.entries(PAGES).map(([key, value]) => [url(key), value]))}, timeout: 120000, script: async kitOf => {
    await kitOf.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    const {openJobPanel} = await import('./pages/job-panel.js');
    const out = {};
    for (const key of ['draft', 'fromForm', 'notEligible', 'nothing', 'noRecord', 'sent', 'whys', 'drafts', 'noAnswers', 'older']) {
      openJobPanel({url: `https://jobs.tabs.example/${key}`, title: `Engineer ${key}`, company: 'Northwind'}, 'application');
      out[key] = {};
      for (const part of ['Preparation', 'Submitted']) {
        const tab = await kitOf.until(() => document.querySelector('.job-drawer')?.innerText.includes(`Engineer ${key}`) && [...document.querySelectorAll('.jd-choice button')].find(node => node.textContent === part), `${key}: the ${part} tab`);
        tab.click();
        const body = await kitOf.until(() => [...document.querySelectorAll('.jd-choice button')].find(node => node.textContent === part && node.classList.contains('is-active')) && document.querySelector('.jd-body'), `${key}: ${part} open`);
        const sign = body.querySelector('.status-sign');
        const ask = part === 'Submitted' && [...body.querySelectorAll('.jd-answer button')].filter(node => node.textContent === 'Why?');
        if (ask?.length) {
          const line = ask[0].closest('.jd-answer').querySelector('.muted.small'), closed = line.hidden;
          ask[0].click();
          out[key].why = {buttons: ask.length, closed, open: !line.hidden, text: line.innerText, said: ask[0].getAttribute('aria-expanded')};
        }
        out[key][part] = {text: body.innerText.replace(/\s+/g, ' '), sign: sign?.className || '', side: body.querySelector('.jd-side')?.innerText.replace(/\s+/g, ' ') || ''};
      }
    }
    return out;
  }}).result;
});

test('Preparation before a Send: a draft, how it was written, the checks, the answers; never the model\'s name', live, () => {
  const {draft, fromForm, notEligible, nothing} = states;
  assert.match(draft.Preparation.text, /Draft, not submitted Written without reading the application form/);
  assert.match(draft.Preparation.sign, /is-warn/);
  assert.match(fromForm.Preparation.text, /Written from the form's own questions/);
  assert.match(draft.Preparation.text, /Check before sending Confirm the start date\..*Form answers Copy all.*Why us\? Copy The work\..*Salary\? Check this Copy 140,000 CHF/);
  assert.match(draft.Preparation.side, /Lead with Ran on-call for 40 services Details Role Engineer draft Company Northwind/);
  for (const one of Object.values(states)) assert.doesNotMatch(one.Preparation.text + one.Submitted.text, /claude-sonnet|17246d6c88|\p{Emoji_Presentation}/u);
  assert.match(notEligible.Preparation.text, /Not eligible: needs a Swiss permit/);
  assert.match(nothing.Preparation.text, /Not prepared Apply prepares it/);
  assert.match(draft.Submitted.text, /Not submitted yet/);
});

test('a sent job: Submitted shows the form\'s own fields, and Preparation says where to find them', live, () => {
  const {Preparation, Submitted} = states.sent;
  assert.match(Submitted.text, /Submitted 22 Dec( 2026)? This is a snapshot/);   // the screen adds the year once it is not this year (renderer/date.js)
  assert.match(Submitted.sign, /is-good/);
  assert.match(Submitted.text, /Accepted for you Jobadabra accepted these while filling the form, because Consent boxes is on in Settings → Apply\. I agree to the Mutual Arbitration Agreement\. Ticked while filling .* could not read whether they were still ticked when the form was sent\. I agree to the terms\./);
  assert.match(Submitted.text, /Email Copy alex@example\.com.*Salary\? Copy 150,000 CHF Edited from the draft/);
  assert.doesNotMatch(Submitted.text, /Cover letter|Why us/, 'a letter or answer the form never held is not shown as sent');
  assert.match(Submitted.side, /CV CV Alex Example\.pdf.*Filled by Extension/);
  assert.match(Preparation.text, /Draft What was sent is under Submitted/);
});

test('"Why?" says where a sent answer came from: closed until asked, and only for exactly the answer that was sent', live, () => {
  assert.deepEqual(states.whys.why, {buttons: 1, closed: true, open: true, text: 'From your saved details.', said: 'true'}, 'the salary sent is not the one this computer knows about: no Why?');
  assert.equal(states.sent.why, undefined, 'no record on this computer: no Why?');
});

test('when only drafts are known, both parts say so', live, () => {
  assert.match(states.drafts.Submitted.text, /What was sent was not recorded.*Drafted answers.*Drafted cover letter/);
  assert.match(states.drafts.Submitted.sign, /is-warn/);
  for (const key of ['drafts', 'noRecord']) {
    assert.match(states[key].Preparation.text, /Draft What was sent was not recorded/, key);
    assert.doesNotMatch(states[key].Preparation.text, /not submitted|is under Submitted/, key);
  }
  assert.match(states.noRecord.Submitted.text, /No application snapshot captured/);
  assert.match(states.noAnswers.Submitted.text, /No answers were captured/);
});

test('an older kit without structured data and the interview preparation still show', live, () => {
  assert.match(states.older.Preparation.text, /Lead with Built the platform.*Questions to expect Tell me about an outage/);
});
