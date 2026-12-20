// The application journey's practice forms (suites/journey.mjs, spec docs/superpowers/specs/2026-12-19-apply-journey-finish-line.md): one employer, two jobs, each form with the
// person's details, a CV, five answers the kit covers and one numeric salary nobody gave; and a third job whose Submit gets no receipt. Served only by the harness's fixture server
// (lib/forms.mjs startForms) behind a fixture host name: never an employer, never the person's app. A Submit posts here and is kept (field names, never a value but the fictional salary).
// Job: run the backbone

import {CLEARED, CONTINUE_JOBS, EDITED, continuePage} from './continue-forms.mjs';

export const JOURNEY_HOST = 'e2e.recruitee.com';
export const SALARY = {field: 'salary', question: 'Expected annual salary (GBP)'};
const KIT = [
  {field: 'question_5001', question: 'Years of experience with Kubernetes', answer: '8', needs_review: false, declares: 'none'},
  {field: 'question_5002', question: 'Are you legally authorized to work in Switzerland?', answer: 'Yes', needs_review: false, declares: 'none'},
  {field: 'question_5003', question: 'Notice period', answer: '3 months', needs_review: false, declares: 'none'},
  {field: 'question_5004', question: 'Current company', answer: 'Acme Infrastructure AG', needs_review: false, declares: 'none'},
  {field: 'question_5005', question: 'LinkedIn URL', answer: 'https://www.linkedin.com/in/ada-tester', needs_review: false, declares: 'none'},
];
const job = (mode, n, title, extra = {}) => ({title, company: 'E2E Journey Bank', host: JOURNEY_HOST, path: `/o/journey-${mode}-${n}`, url: `https://${JOURNEY_HOST}/o/journey-${mode}-${n}`, kit: KIT, salary: SALARY, ...extra});
/**
 * One mode's jobs ('fill' Background, 'auto' Full automation; each its own addresses, as the app keeps one background session per address): the first (finished yesterday but for
 * the salary), the second at the same employer (an answer must never leak to it), the third whose Submit gets no receipt, the fourth handed back first and then sent by the
 * person with no receipt (A13's order), the fifth filled, its page closed, and filled again from Applying.
 */
export const journeyJobs = mode => ({first: job(mode, 1, 'Platform Engineer, Payments'), second: job(mode, 2, 'Platform Engineer, Ledger'), silent: job(mode, 3, 'Platform Engineer, Risk', {noReceipt: true}), handed: job(mode, 4, 'Platform Engineer, Treasury', {noReceipt: true}), refill: job(mode, 5, 'Platform Engineer, Settlements', {noReceipt: true})});
export const JOURNEY_MODES = ['fill', 'auto'];
export const JOURNEY_JOBS = JOURNEY_MODES.flatMap(mode => Object.values(journeyJobs(mode)));

const esc = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const input = (id, label, type = 'text') => `<div class="field"><label for="${id}">${esc(label)} *</label><input id="${id}" name="${id}" type="${type}" required></div>`;
const choice = (id, label, options) => `<div class="field"><label for="${id}">${esc(label)} *</label><select id="${id}" name="${id}" required><option value="">Select…</option>${options.map(o => `<option>${esc(o)}</option>`).join('')}</select></div>`;

/** The page of one journey job: the form, or after a Submit with a receipt, the confirmation above it. */
export function journeyPage(form, {sent = false} = {}) {
  const fields = [input('first_name', 'First name'), input('last_name', 'Last name'), input('email', 'Email', 'email'), input('phone', 'Phone', 'tel'),
    `<div class="field"><label for="resume">Resume/CV *</label><input id="resume" name="resume" type="file" required></div>`,
    input('question_5001', KIT[0].question, 'number'), choice('question_5002', KIT[1].question, ['Yes', 'No']), input('question_5003', KIT[2].question), input('question_5004', KIT[3].question),
    input('question_5005', KIT[4].question, 'url'), input(SALARY.field, SALARY.question, 'number')];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(form.title)} at ${esc(form.company)}</title>
<style>body{font:15px/1.4 system-ui,sans-serif;max-width:640px;margin:24px auto;padding:0 16px}.field{margin:14px 0}label{display:block;margin-bottom:4px}input,select{width:100%;padding:6px;box-sizing:border-box}</style></head>
<body><h1>${esc(form.title)}</h1><p>${esc(form.company)} · London, United Kingdom</p>
${sent ? '<p id="done" style="padding:8px;background:#e6f4ea">Your application has been successfully submitted. Thank you, we have received your application.</p>' : ''}
<form id="application_form" method="post" enctype="multipart/form-data" action="${esc(form.path)}">
${fields.join('\n')}
<div class="field"><button type="submit" id="submit_app">Submit Application</button></div></form></body></html>`;
}

/**
 * The names the posted form carried a value for, and the fictional salary (the one value the journey writes by hand). Multipart is read for names only, never stored whole; `keep`: the few
 * fields whose fictional value (or file name) a step compares, kept in `values`.
 */
export function postedFields(body, keep = []) {
  const names = [...String(body).matchAll(/name="([^"]+)"(?:; filename="([^"]*)")?\r?\n(?:[^\r\n]*\r?\n)*?\r?\n([^\r\n]*)/g)];
  const filled = names.filter(([, , file, value]) => (file ?? value ?? '').trim()).map(([, name]) => name);
  const salary = names.find(([, name]) => name === SALARY.field)?.[3]?.trim() || '';
  const values = Object.fromEntries(names.filter(([, name]) => keep.includes(name)).map(([, name, file, value]) => [name, (file ?? value ?? '').trim()]));
  return {filled, salary, values};
}

/**
 * The journey's routes, put in front of the fixture server's handler (startForms): GET serves each job's page; POST keeps {job, filled, salary} and answers with the receipt page
 * (post, redirect, get) or, for the silent job, the form again with no word. -> {route(next), posts}.
 */
export function journeyRoutes() {
  const posts = [];
  const route = next => (req, res) => {
    const url = new URL(req.url, 'https://x'), host = String(req.headers.host || '').split(':')[0];
    const form = host === JOURNEY_HOST ? [...JOURNEY_JOBS, ...CONTINUE_JOBS].find(item => item.path === url.pathname.replace(/(.)\/$/, '$1')) : null;
    if (!form) { next(req, res); return; }
    const html = body => { res.writeHead(200, {'content-type': 'text/html; charset=utf-8'}); res.end(body); };
    if (req.method !== 'POST') { html((form.steps ? continuePage : journeyPage)(form, {sent: url.searchParams.get('sent') === '1'})); return; }
    let body = '';
    req.setEncoding('latin1');
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      posts.push({job: form.path, ...postedFields(body, form.steps ? [EDITED.field, CLEARED, 'resume'] : [])});
      if (form.noReceipt) html(journeyPage(form));
      else res.writeHead(303, {location: `${form.path}?sent=1`}).end();
    });
  };
  return {route, posts};
}
