// Saved language and experience evidence for the Apply readiness question judgment.
import {createHash} from 'node:crypto';
import {localBundle} from './about-you.js';
import {learningsOf} from './learnings.js';
import {openStore} from './store/index.js';
import {keyOf} from '../renderer/question-filter.js';

const MAX_EVIDENCE = 12000;   // characters of JSON per question-judgment chunk

function add(rows, source, text) {
  if (typeof text === 'string' && text.trim()) rows.push({source, text: text.trim().slice(0, 400)});
}

function cvRowsOf(storage, log) {
  const rows = [];
  try {
    const {cv} = localBundle(storage, 'kit').parts;
    add(rows, 'CV', cv?.languages);
    add(rows, 'CV', cv?.skills);
    add(rows, 'Experience', cv?.extraSkills);
    for (const correction of cv?.corrections || []) add(rows, 'Experience', correction);
    for (const job of cv?.jobs || []) {
      for (const role of job.roles || []) addRole(rows, job.company, role);
    }
  } catch {
    log('apply', 'triage: CV and Experience evidence could not be read');
  }
  return rows;
}

function addRole(rows, company, role) {
  const where = [company, role.title, role.period].filter(Boolean).join(' · ');
  add(rows, 'CV', where);
  if (role.skills) add(rows, 'CV', `${where}: ${role.skills}`);
  for (const [at, bullet] of (role.bullets || []).entries()) {
    add(rows, role.extra?.includes(at) ? 'Experience' : 'CV', `${where}: ${bullet}`);
  }
}

async function learnedRowsOf(storage, known, log) {
  const rows = [];
  try {
    const outline = await openStore(storage).page('answers').outline();
    for (const {item, question, answer} of learningsOf(outline)) {
      const verdict = known[keyOf(question)];
      if (answer && !item.state && verdict?.reuse === 'reusable' && verdict.sensitive === false && !verdict.person_only && !verdict.onlyJob) {
        add(rows, 'What we learned', `${question}: ${answer}`);
      }
    }
  } catch {
    log('apply', 'triage: confirmed learnings could not be read');
  }
  return rows;
}

/** Reads evidence from its existing homes. The classifier receives data rows, never the full Profile or CV. */
export async function readinessEvidence(storage, facts, known, log) {
  const profile = facts.filter(fact => fact.home === 'languages' && fact.value);
  const rows = profile.map(fact => ({source: 'Profile', text: `${fact.label}: ${fact.value}`.slice(0, 400)}));
  rows.push(...await learnedRowsOf(storage, known, log), ...cvRowsOf(storage, log));
  let size = 2;   // JSON array brackets
  const included = [];
  for (const item of rows) {
    const row = {id: included.length + 1, ...item};
    size += JSON.stringify(row).length + (included.length ? 1 : 0);
    if (size > MAX_EVIDENCE) break;
    included.push(row);
  }
  return {rows: included, key: included.length ? createHash('sha256').update(JSON.stringify(included)).digest('hex') : ''};
}
