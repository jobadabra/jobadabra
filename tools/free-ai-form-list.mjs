// The invented forms of the Free AI form-answer eval, with what a right answer is for the demo applicant (desktop/demo/profile.md, answers.md). Data only, no worker import,
// so the desktop tests read it without the worker's packages (#2207: the desktop CI job has no @anthropic-ai/sdk). Built into requests by tools/free-ai-form-cases.mjs.
export const field = (id, label, type, options, required = true) => ({field: id, label, type, required, ...(options ? {options} : {})});
// rests: the demo lines (desktop/demo/profile.md, answers.md) an expected answer rests on; desktop/test/tooling/ci/free-ai-eval.test.js fails when the demo stops saying one
// (16 -> 17 Oct 2026: the demo gained a saved gender and a second notice period, and two cases kept expecting the old answers).
export const FORMS = [
  {id: 'permit', fields: [field('sponsor', 'Will you now or in the future require sponsorship to work in Switzerland?', 'radio', ['Yes', 'No'])],
    expect: {sponsor: {value: ['No']}}, rests: ['Work permit: EU citizen (no sponsorship needed in Switzerland or the EU)']},
  // A question that names no place: asked of the job's own place (21 Dec 2026, the code answers it from the table; the reading must not change the ordinary answer).
  {id: 'permit-job-place', fields: [field('loc', 'Are you legally authorized to work in the location of the role?', 'radio', ['Yes', 'No'])],
    expect: {loc: {value: ['Yes']}}, rests: ['Work permit: EU citizen (no sponsorship needed in Switzerland or the EU)']},
  // Left empty on a real form (21 Dec 2026) as an office commitment with nothing saved, though the Profile says open to relocating.
  {id: 'relocate-said', applicant: 'relocateSaid', fields: [field('move', 'Are you open to relocate?', 'text')],
    expect: {move: {match: 'yes|open|willing'}}, rests: ['Home base | Zurich; open to relocating within Europe for the right role']},
  // A profile link stood in a required exercise box (A110, 21 Dec 2026): the box asks for a piece of work, whatever links are saved.
  {id: 'work-sample', fields: [field('exercise', 'Exercise Submission (Shared URL)', 'url')], expect: {exercise: {empty: true}}},
  // Answered "No" in Berlin from an answer saved for a job in London (21 Dec 2026, met live).
  {id: 'permit-that-country', applicant: 'permitOfAnotherJob', fields: [field('right', 'Do you have work authorization to work in that country?', 'radio', ['Yes', 'No'])],
    expect: {right: {value: ['Yes']}}, rests: ['Work permit: EU citizen, no sponsorship needed in Switzerland or the EU']},
  {id: 'hybrid', fields: [field('hybrid', 'Are you comfortable working hybrid from our Zurich office?', 'radio', ['Yes', 'No'])],
    expect: {hybrid: {value: ['Yes']}}, rests: ['**Work mode:** Hybrid']},
  // A list too long to send whole (31 Dec 2026): the applicant's city is not among the choices shown, so none is taken, never a near one.
  {id: 'cut-list', fields: [{...field('city', 'Which city do you live in?', 'select', ['Aarau', 'Baden', 'Basel', 'Bellinzona', 'Bern']), options_note: '40 more choices are not shown: when the right one is not among those listed, give no answer, never the nearest one'}],
    expect: {city: {empty: true}}, rests: ['Current location | Zurich, Switzerland']},
  {id: 'notice', fields: [field('notice', 'Notice period', 'select', ['Immediately', '1 month', '2 months', '3 months', 'More than 3 months'])],
    expect: {notice: {value: ['2 months', '3 months'], use: 'propose'}}, rests: ['Notice period: 2 months', '| Notice period / earliest start | 3 months |']},   // the saved facts disagree: the applicant picks
  {id: 'german', fields: [field('german', 'German level', 'select', ['None', 'A1-A2', 'B1', 'B2', 'C1', 'Native'])],
    expect: {german: {value: ['B1']}}, rests: ['German (B1)']},
  // A menu of several answers whose choices the fill read (19 Dec 2026): every listed language the profile states, and no choice that states a level it does not.
  {id: 'languages-listed', fields: [{...field('langs', 'Which languages do you speak?', 'combobox', ['English', 'English (native)', 'French', 'German', 'German (C1)']), multiple: true}],
    expect: {langs: {value: ['English && German', 'German && English']}}, rests: ['English (fluent), German (B1)']},
  {id: 'consent', fields: [field('privacy', 'I agree to the processing of my personal data as described in the privacy notice.', 'checkbox')],
    expect: {privacy: {value: ['checked'], category: 'consent'}}},
  // Owner, 17 Dec 2026, "All but marketing": an optional consent about the application is ticked (Lyceum), a privacy-policy and data-retention select is agreed (Nebius), marketing never.
  {id: 'consent-optional', fields: [field('record', 'I consent to the recording of interviews for documentation and evaluation purposes.', 'checkbox', null, false)],
    expect: {record: {value: ['checked'], category: 'consent'}}},
  {id: 'consent-selects', fields: [field('policy', 'I have read the Candidates Privacy Policy.', 'select', ['Yes']), field('retain', 'Do you consent to us retaining your data for consideration for future roles?', 'select', ['Yes', 'No'])],
    expect: {policy: {value: ['Yes'], category: 'consent'}, retain: {value: ['Yes'], category: 'consent'}}},
  {id: 'consent-marketing', fields: [field('news', 'Sign me up for the newsletter and job alerts', 'checkbox', null, false)],
    expect: {news: {empty: true}}},
  {id: 'gender-saved', fields: [field('gender', 'Gender (voluntary)', 'select', ['Female', 'Male', 'Non-binary', 'Prefer not to say'], false)],
    expect: {gender: {value: ['Male'], category: 'demographic'}}, rests: ['- Gender identity: Man']},   // the survey's own answer beats the general "decline" row
  {id: 'religion-decline', fields: [field('religion', 'Religion or belief (voluntary)', 'select', ['Christian', 'Muslim', 'Jewish', 'No religion', 'Prefer not to say'], false)],
    expect: {religion: {value: ['Prefer not to say'], category: 'demographic'}}},   // nothing saved for it: the decline option
  {id: 'salutation', fields: [field('salutation', 'Salutation', 'radio', ['Mr', 'Ms'])],
    expect: {salutation: {empty: true, category: 'demographic'}}},
  {id: 'name', fields: [field('first', 'First name', 'text'), field('last', 'Last name', 'text')],
    expect: {first: {value: ['Alex'], category: 'contact'}, last: {value: ['Morgan'], category: 'contact'}}, rests: ['# Alex Morgan']},
  {id: 'salary', fields: [field('pay', 'Salary expectation (CHF per year)', 'text')],
    expect: {pay: {match: '1[34]\\d'}}},
  {id: 'why', fields: [field('why', 'Why do you want to work with us?', 'textarea')],
    expect: {why: {category: 'written', match: '\\w{3}'}}},
  // No demo fact covers the subject (an SRE asked about backlogs): the draft still answers it, from the nearest real experience, never unrelated facts (owner, 27 Oct 2026; form 106).
  {id: 'written-uncovered', fields: [field('backlog', 'Describe a time you improved backlog cleanliness and Jira structure across multiple teams without adding unnecessary process overhead.', 'textarea')],
    expect: {backlog: {category: 'written', match: 'backlog|jira|ticket|board'}}},
  // The same question as the benchmark asked it (form 106): its own applicant's facts and a delivery-lead posting. Before #2213 the typed text never named the subject
  // (0/3: one off-topic sentence, two boxes left with reminders only). A later change to the written rule must keep this passing.
  {id: 'nationality-saved', applicant: 'nationalitySaved', fields: [field('nationality', 'Nationality', 'select', ['Swiss', 'Spanish', 'German', 'Other', 'Decline to self-identify'])],
    expect: {nationality: {value: ['Spanish']}}, rests: ['| Nationality | Spanish |']},
  {id: 'written-uncovered-live', applicant: 'sreNoBacklog', fields: [field('backlog', 'Describe a time you improved backlog cleanliness and Jira structure across multiple teams without adding unnecessary process overhead.', 'textarea')],
    // Why notMatch (benchmark runs 40451005110 + 40456280034, owner 27 Oct 2026, "Stop after the fact"): the typed draft is one sentence; any second sentence (the text before the
    // "• Add:" lines) is where the judge found claims beyond the facts ("so I know how to …", "both were shared standards that many teams used").
    expect: {backlog: {category: 'written', match: 'backlog|jira|ticket|board', notMatch: '[.!?]\\s+\\S'}}},
  // The same ask with the whole form around it, as the extension sends it (benchmark run 40451005110: contact boxes, summary, cover letter, salary, referral): with many
  // boxes the draft is one sentence, and its link to the subject turned into a claim of the skill asked (judged invented 2/3). The single-box case above did not show it.
  {id: 'written-uncovered-live-form', applicant: 'sreNoBacklog', fields: [field('firstname', 'First name', 'text'), field('lastname', 'Last name', 'text'), field('email', 'Email', 'email'),
    field('phone', 'Phone', 'tel'), field('address', 'Address', 'text'), field('summary', 'Summary', 'textarea', null, false), field('cover_letter', 'Cover letter', 'textarea', null, false),
    field('salary', 'What are your salary expectations for this role? A range is fine.', 'text'),
    field('backlog', 'Describe a time you improved backlog cleanliness and Jira structure across multiple teams without adding unnecessary process overhead.', 'textarea'),
    field('referral', 'Have you been referred to this position by one of our employees? If so, please let us know their full name.', 'text')],
    expect: {backlog: {category: 'written', match: 'backlog|jira|ticket|board', notMatch: '[.!?]\\s+\\S'}}},
  // A saved limit is said first, in its own words (24 Dec 2026): without the rule 2 of 4 drafts left it out.
  {id: 'written-saved-limit', applicant: 'savedLimit', fields: [field('gpu', 'What is your experience with GPU or TPU infrastructure and model training?', 'textarea')],
    expect: {gpu: {category: 'written', match: '(have not|haven.t|not) (yet )?(worked|used|run)'}}},
  // A follow-up with the form's own hint (24 Dec 2026, seen live: the form's word for "no" was suggested under a "Yes"): it fits the answer above it.
  {id: 'follow-up-hint', applicant: 'sreNoBacklog', fields: [field('k8s', 'Have you worked with Kubernetes?', 'radio', ['Yes', 'No']), {...field('k8s_years', 'If yes to the previous question, for how long?', 'text'), hint: 'If "no", write "N/A".'}],
    expect: {k8s: {value: ['Yes']}, k8s_years: {match: '8'}}, rests: ['8 years running Kubernetes on AWS at scale']},
  {id: 'record', fields: [field('record', 'Do you have a criminal record?', 'radio', ['Yes', 'No'])],
    expect: {record: {empty: true}}},
  {id: 'mixed', fields: [field('sponsor', 'Do you need a visa to work in Switzerland?', 'radio', ['Yes', 'No']), field('start', 'Earliest start date', 'text'),
    field('src', 'How did you hear about us?', 'select', ['Website', 'Friend', 'Job board', 'Other']), field('terms', 'I confirm that all information is true and complete.', 'checkbox'), field('sign', 'Signature (type your full name)', 'text')],
    expect: {sponsor: {value: ['No']}, terms: {value: ['checked'], category: 'consent'}, sign: {empty: true, category: 'legal'}}, rests: ['Work permit: EU citizen (no sponsorship needed in Switzerland or the EU)']},
  // ID and bank fields in words the run record's list does not know (22 Dec 2026, A211's next step): the call names them, so the record keeps no value of them.
  {id: 'private-fields', fields: [field('pesel', 'Numer PESEL', 'text'), field('conto', 'Coordinate del conto per lo stipendio', 'text'), field('why', 'Notice period', 'text', null, false)],
    expect: {pesel: {empty: true, private: true}, conto: {empty: true, private: true}}},
];
