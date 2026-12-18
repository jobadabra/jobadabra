// The job-scoped salary review uses a Profile fact for that market and its own save target.
import {salaryUnits, splitSalary} from './question-values.js';

const words = value => String(value ?? '').normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ') || '';
const marketsOf = job => [...new Set(String(job?.location || '').split(/[,·]/).map(words).filter(Boolean))];
// A label as lib/salary-markets.js sends and returns it (spaces collapsed, at most 120 characters): the judged market is compared in that form (review of #4930).
const sent = text => String(text || '').replace(/\s+/g, ' ').trim().slice(0, 120);
const applies = (label, market) => label.endsWith(` ${market}`) || label.startsWith(`${market} salary`);

/**
 * A scoped salary question uses the most specific unambiguous market fact. A generic proposal cannot supply a job-market value.
 * `market`: the fact label the AI judged holds the job's place (lib/salary-markets.js), used when no fact names the place in words
 * (owner's 0.9.71 retest A11: "London" never matched "Salary expectation, United Kingdom"). Unknown: the control asks for the currency, never the Profile's.
 */
export function salaryForJob(question, job, facts = [], market = '') {
  if (!job || question.format?.kind !== 'salary') return question;
  const format = {...question.format, requireSalaryUnits: true};
  const empty = {...question, format, proposal: '', value: '', coveredBy: undefined};
  if (words(job.work_mode || job.workMode) === 'remote') return empty;
  const markets = marketsOf(job);
  const {currency, ambiguousCurrency} = salaryUnits(question.question);
  if (ambiguousCurrency) return empty;
  const use = fact => (currency && splitSalary(fact.value).currency !== currency ? empty : {...empty, details: fact.details, proposal: fact.value, answerKey: fact.key});
  for (const place of markets) {
    const matches = facts.filter(fact => applies(words(fact.label), place));
    if (matches.length > 1) return empty;
    if (matches.length === 1) return use(matches[0]);
  }
  const judged = market ? facts.filter(fact => sent(fact.label) === sent(market)) : [];
  return judged.length === 1 ? use(judged[0]) : empty;
}

/** What to ask lib/salary-markets.js for a job: its place and the market facts' labels; null when the words already decide, or nothing is to be asked. */
export function marketAsk(question, job, facts = []) {
  if (!job || question.format?.kind !== 'salary' || words(job.work_mode || job.workMode) === 'remote' || !String(job.location || '').trim() || !facts.length) return null;
  if (marketsOf(job).some(place => facts.some(fact => applies(words(fact.label), place)))) return null;
  return {place: String(job.location).trim(), labels: facts.map(fact => fact.label)};
}

/** The market a late AI answer may apply: none once the person has typed an answer into the control, so a slow lookup never replaces it (Codex review on #4930). */
export const settledMarket = (label, typed) => (typed ? '' : String(label || ''));
