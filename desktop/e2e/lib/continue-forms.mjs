// The practice form of the continue test (suites/continue.mjs; owner, 20 Dec 2026, via coordinator 27: "We should only continue from that state if possible"): three steps on one page,
// 11 required fields. The kit covers every field but a box only the person can tick and a salary nobody gave, so a fill stops at step 2 with 8 of 11 done. Served by the journey's own
// routes (lib/journey-forms.mjs), on the fixture host: never an employer, never the person's app. A reload starts at step 1 with every field empty, as a real form does.
// Job: run the backbone

export const CONTINUE_HOST = 'e2e.recruitee.com', NEXT = 'Save and continue', SALARY = 'salary', BOX = 'office_days';
const KIT = [
  {field: 'question_6001', question: 'Years of experience with Terraform', answer: '7', needs_review: false},
  {field: 'question_6002', question: 'Notice period', answer: '3 months', needs_review: false},
  {field: 'question_6003', question: 'Current company', answer: 'Acme Infrastructure AG', needs_review: false},
  {field: 'question_6004', question: 'LinkedIn URL', answer: 'https://www.linkedin.com/in/ada-tester', needs_review: false},
];
/** What the person does at step 2: one answer edited, one cleared, the box ticked, another CV picked by hand. */
export const EDITED = {field: 'question_6002', value: '2 months'}, CLEARED = 'question_6003', OWN_CV = 'ada-own-cv.pdf';
/** The entries back into an application, each its own job so they share no state. */
export const ENTRIES = ['refill'];
const jobOf = (mode, entry, n, shape = '') => ({title: `Site Reliability Engineer ${n}`, company: 'E2E Continue Works', host: CONTINUE_HOST, path: `/o/continue-${mode}-${entry}`, url: `https://${CONTINUE_HOST}/o/continue-${mode}-${entry}`, kit: KIT, steps: 3, shape});
/** One mode's jobs ('fill' Background, 'auto' Full automation), by entry. */
export const continueJobs = mode => Object.fromEntries(ENTRIES.map((entry, n) => [entry, jobOf(mode, entry, n + 1)]));
/**
 * The Full automation sends (coordinator 27, 21 Dec 2026: "Full automation, a form with kit answers, sends by itself, receipt read, job in Sent, exactly one send"; and a reopened form that
 * must really send): `kit`, a form without the box and the salary, which the kit and the details answer whole; `reopened`, the form whose cleared answer is optional, so it can go.
 */
export const SENDS = {kit: jobOf('auto', 'kit', 8, 'kit'), reopened: jobOf('auto', 'reopened', 9, 'optional')};
export const CONTINUE_JOBS = [...['fill', 'auto'].flatMap(mode => Object.values(continueJobs(mode))), ...Object.values(SENDS)];

const esc = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const input = (id, label, type = 'text', required = true) => `<div class="field"><label for="${id}">${esc(label)}${required ? ' *' : ''}</label><input id="${id}" name="${id}" type="${type}"${required ? ' required' : ''}></div>`;
const asked = ({field, question}, type, required) => input(field, question, type, required);

/** The page of one continue job; `sent`: the employer's receipt above it. */
export function continuePage(form, {sent = false} = {}) {
  const steps = [
    [input('first_name', 'First name'), input('last_name', 'Last name'), input('email', 'Email', 'email'), input('phone', 'Phone', 'tel')],
    [input('resume', 'Resume/CV', 'file'), asked(KIT[0], 'number'), asked(KIT[1]), asked(KIT[2], 'text', form.shape !== 'optional'),
      ...(form.shape === 'kit' ? [] : [`<div class="field"><input id="${BOX}" name="${BOX}" type="checkbox" required><label for="${BOX}" style="display:inline">I can work from the London office two days a week *</label></div>`, input(SALARY, 'Expected annual salary (GBP)', 'number')])],
    [asked(KIT[3], 'url'), '<div class="field"><button type="submit" id="submit_app">Submit Application</button></div>'],
  ];
  const section = (fields, n) => `<section data-step="${n + 1}"${n ? ' hidden' : ''}><h2>Step ${n + 1} of 3</h2>${fields.join('\n')}${n < 2 ? `<div class="field"><button type="button" class="next">${NEXT}</button></div>` : ''}</section>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(form.title)} at ${esc(form.company)}</title>
<style>body{font:15px/1.4 system-ui,sans-serif;max-width:640px;margin:24px auto;padding:0 16px}.field{margin:14px 0}label{display:block;margin-bottom:4px}input:not([type=checkbox]){width:100%;padding:6px;box-sizing:border-box}</style></head>
<body><h1>${esc(form.title)}</h1><p>${esc(form.company)} · London, United Kingdom</p>
${sent ? '<p id="done" style="padding:8px;background:#e6f4ea">Your application has been successfully submitted. Thank you, we have received your application.</p>' : ''}
<form id="application_form" method="post" enctype="multipart/form-data" action="${esc(form.path)}">${steps.map(section).join('\n')}</form>
<script>for (const next of document.querySelectorAll('.next')) next.addEventListener('click', () => {
  const here = next.closest('section');
  if ([...here.querySelectorAll('input')].some(box => !box.reportValidity())) return;
  here.hidden = true; here.nextElementSibling.hidden = false;
});</script></body></html>`;
}

/**
 * The form judge's stand-in for a form of several steps: the one-page stand-in's word (`judge`), but a filled step whose button goes on is a middle step, as a model that reads the
 * button says. Every other ask is answered by `judge` as it is.
 */
export const withSteps = judge => async body => {
  const said = await judge(body), content = body?.messages?.[0]?.content;
  const text = typeof content === 'string' ? content : (content || []).map(part => part.text || '').join('');
  if (typeof said !== 'string' || !said.includes('"submit_control"') || !text.includes(NEXT)) return said;
  const verdict = JSON.parse(said);
  return verdict.answer === 'ready' ? JSON.stringify({...verdict, step: 'middle', next_control: NEXT, submit_control: ''}) : said;
};
