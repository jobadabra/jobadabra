// The job-scoped salary review uses a Profile fact for that market and its own save target.
import {salaryUnits, splitSalary} from './question-values.js';

const words = value => String(value ?? '').normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ') || '';
const marketsOf = job => [...new Set(String(job?.location || '').split(/[,·]/).map(words).filter(Boolean))];
const applies = (label, market) => label.endsWith(` ${market}`) || label.startsWith(`${market} salary`);

/** A scoped salary question uses the most specific unambiguous market fact. A generic proposal cannot supply a job-market value. */
export function salaryForJob(question, job, facts = []) {
  if (!job || question.format?.kind !== 'salary') return question;
  const format = {...question.format, requireSalaryUnits: true};
  const empty = {...question, format, proposal: '', value: '', coveredBy: undefined};
  if (words(job.work_mode || job.workMode) === 'remote') return empty;
  const markets = marketsOf(job);
  const {currency, ambiguousCurrency} = salaryUnits(question.question);
  if (ambiguousCurrency) return empty;
  for (const market of markets) {
    const matches = facts.filter(fact => applies(words(fact.label), market));
    if (matches.length > 1) return empty;
    if (matches.length === 1) {
      const [fact] = matches;
      if (currency && splitSalary(fact.value).currency !== currency) return empty;
      return {...empty, details: fact.details, proposal: fact.value, answerKey: fact.key};
    }
  }
  return empty;
}
