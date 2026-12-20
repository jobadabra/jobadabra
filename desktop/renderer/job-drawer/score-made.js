// Match tab: how the score is made (the person's fit, minus what their CV leaves out), what tailoring can win back, and what the posting asks for with where the person shows it
// (owner, 12 Dec 2026: "we should explain somwehere how the scoring is being calculated"; design "Job score and CV tailoring", screens 2 and 3). Nothing for a score made without
// a CV to look in. Numbers: src/ai/score_evidence.py through renderer/score-gain.js. Guarded by test/unit/renderer/score-gain.test.js.
import '../../i18n/screens-helpers.js';
import {t} from '../../i18n/index.js';
import {el, pill} from '../components.js';
import {asked, ringGain, scoreGain} from '../score-gain.js';
import {stateCard} from './parts.js';

const FIRST = 5;   // requirements shown before "Show the other N"
const SHOWN = {cv: ['inCv', 'good'], cv_partly: ['partlyInCv', 'neutral'], experience: ['onlyExperience', 'warn'], nowhere: ['notFound', 'neutral']};

function sum(parts) {
  const row = el('div', 'score-sum');
  for (const part of parts) {
    if (typeof part === 'string') { row.append(el('span', 'score-sign', part)); continue; }
    const [label, value, note = '', tone = ''] = part, cell = el('div', 'score-part');
    cell.append(el('span', 'muted small', label), el('b', tone, String(value)));
    if (note) cell.append(el('span', 'muted small', note));
    row.append(cell);
  }
  return row;
}

function requirement(item) {
  const [word, tone] = SHOWN[item.shown_in], row = el('div', 'score-need'), words = el('div', '');
  words.append(el('b', '', item.what));
  const note = item.evidence || (item.shown_in === 'nowhere' ? t('helpers.knowIt') : '');
  if (note) words.append(el('span', 'muted small', note));
  row.append(words, pill(t(`helpers.${word}`), tone));
  return row;
}

/** The Match tab's cards for this job: [] when the score has no list behind it. tailor: the "Tailor CV" button, or null where it has no meaning (no posting). */
export function scoreMade(job, tailor = null) {
  const needs = asked(job);
  if (!needs.length) return [];
  const gain = scoreGain(job), {before, reachable} = job.fit_detail.evidence;
  const cards = [];
  if (job.fit != null) {
    const score = [t('helpers.score'), job.fit, t(before == null ? 'helpers.withMainCv' : 'helpers.withTailoredCv')];
    const allShown = !job.stale && reachable === job.fit && needs.every(item => item.shown_in === 'cv');
    const made = el('section', 'jd-card');
    let parts = [score];
    if (gain?.gained) {
      parts = [[t('helpers.beforeTailoring'), gain.from, t('helpers.withMainCv')], '+', [t('helpers.wonByTailoring'), gain.gained, '', 'is-gain'], '=', score];
    } else if (gain?.possible || allShown) {
      const hidden = needs.filter(item => item.shown_in === 'experience').length;
      const note = gain ? t('helpers.leftOutNote', {count: hidden}) : t('helpers.nothingLeftOut');
      parts = [[t('helpers.yourFit'), gain?.to ?? job.fit, t('helpers.yourFitNote')], '−', [t('helpers.leftOut'), gain?.possible ?? 0, note], '=', score];
    }
    if (gain || allShown) made.append(el('h3', '', t('helpers.scoreMade')));
    made.append(sum(parts));
    cards.push(made);
  }
  if (ringGain(job)?.possible) cards.push(stateCard({icon: 'sparkle', tone: 'warn', title: t('helpers.canReach', {score: gain.to}), text: t('helpers.canReachText'), actions: tailor ? [tailor] : []}));
  const list = el('section', 'jd-card'), rest = needs.slice(FIRST);
  list.append(el('h3', '', t('helpers.whatTheyAsk')), ...needs.slice(0, FIRST).map(requirement));
  if (rest.length) {
    const more = Object.assign(el('button', 'secondary', t('helpers.showOther', {count: rest.length})), {type: 'button'});
    more.addEventListener('click', () => { more.remove(); list.append(...rest.map(requirement)); });
    list.append(more);
  }
  return [...cards, list];
}
