// What "Moving your data" shows while it runs: how far it is, the part it works on with a running count, the time since the start and the list of the parts (renderer/move-data.js puts it in the window).
// Why (2 Jan 2027, the owner's first real move): "seems stuck or at least not providing enough live updates". Only what is known is said: no remaining time.
// Guard: test/unit/renderer/move-progress.test.js.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {el} from './components.js';
import {icon} from './icons.js';

const say = (key, values) => t(`pagesMoveData.${key}`, values);
// The list's parts, each with what the engine calls it, in the order it works through them (src/stores/move.py _rounds).
const GROUPS = [['applications', ['applications']], ['matches', ['matches']], ['other', ['events', 'interviews', 'insights', 'employers', 'agent_runs', 'cron_runs']], ['texts', ['texts']], ['files', ['files']]];
const STAGES = {copying: [0, 60], again: [60, 80], checking: [80, 100]};   // the same parts are gone through at least twice: each look has its own stretch of the bar, so it does not run back to 0
const MARKS = {done: 'check-circle', now: 'refresh', waiting: 'clock'};

const groupOf = entity => GROUPS.findIndex(([, entities]) => entities.includes(entity));

/** How far a move is, 0 to 99: each part of the list counts the same, its reading as its first half. 100 is said by the answer only. */
export function percentOf(step, state = 'copying') {
  const {entity, done = 0, total = 0, reading = false, again = false} = step || {};   // null: it began, nothing was reported yet
  const [from, to] = STAGES[state === 'checking' ? 'checking' : again ? 'again' : 'copying'], at = groupOf(entity);
  if (at < 0) return from;
  const entities = GROUPS[at][1], share = total ? Math.min(1, done / total) : reading ? 0 : 1, inside = (entities.indexOf(entity) + (reading ? share / 2 : .5 + share / 2)) / entities.length;
  return Math.min(99, Math.floor(from + (at + inside) / GROUPS.length * (to - from)));
}

/** The part it works on, in one line: its name from the moment its reading starts, then the count. */
export function stepWords(step) {
  const at = groupOf(step?.entity);
  if (at < 0) return '';
  const part = say(GROUPS[at][0]), {done = 0, total = 0} = step;
  if (!step.reading) return say('steps', {part, done, total});
  return total ? say('readingOf', {part, done, total}) : done ? say('reading', {part, done}) : say('readingStart', {part});
}

/** 3:07, or 1:03:07: the same in every language. */
export function lasted(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000)), two = n => String(n).padStart(2, '0'), hours = Math.floor(seconds / 3600), minutes = Math.floor(seconds / 60) % 60;
  return hours ? `${hours}:${two(minutes)}:${two(seconds % 60)}` : `${minutes}:${two(seconds % 60)}`;
}

/** One window's progress. `nodes` stay the same while it runs, so the moving light and the bar are not begun anew with every record. -> {nodes, draw({step, state, since}), stop()} */
export function progressView({clock = Date.now, every = setInterval, clear = clearInterval} = {}) {
  const percent = el('p', 'move-percent'), track = el('div', 'move-bar'), fill = el('span'), line = el('div', 'move-step'), what = el('span'), time = el('span', 'muted'), again = el('p', 'muted small'), list = el('ul', 'move-parts');
  for (const [name, value] of [['role', 'progressbar'], ['aria-valuemin', 0], ['aria-valuemax', 100], ['aria-label', say('title')]]) track.setAttribute(name, String(value));
  track.append(fill); line.append(what); line.append(time);
  const rows = GROUPS.map(([key]) => { const row = el('li'), mark = el('span', 'move-mark'), word = el('span', 'muted small'); row.append(mark); row.append(el('span', '', say(key))); row.append(word); list.append(row); return {row, mark, word, is: ''}; });
  let began = 0, timer = null;
  const tick = () => { time.textContent = began ? say('lasted', {time: lasted(clock() - began)}) : ''; };
  const stop = () => { if (timer) clear(timer); timer = null; };
  const draw = ({step = null, state = 'copying', since = 0}) => {
    const now = percentOf(step, state), at = groupOf(step?.entity);
    percent.textContent = `${now}%`; track.setAttribute('aria-valuenow', String(now)); fill.style.width = `${now}%`;
    what.textContent = stepWords(step);
    again.textContent = step?.again && state === 'copying' ? say('comparing') : ''; again.hidden = !again.textContent;
    rows.forEach((each, index) => {
      const is = index < at ? 'done' : index === at ? 'now' : 'waiting';
      if (each.is === is) return;
      each.is = is; each.row.className = `is-${is}`; each.mark.replaceChildren(icon(MARKS[is])); each.word.textContent = say(`part_${is}`);
    });
    began = since; tick();
    if (!timer && began) { timer = every(tick, 1000); timer?.unref?.(); }
  };
  return {nodes: [percent, track, line, again, list], draw, stop};
}
