// What "Moving your data" shows while it runs: how far the whole move is, its three steps with what each part came to, the part it works on, and the time (renderer/move-data.js puts it in the window).
// Why (2 Jan 2027, the owner's first real move): "seems stuck or at least not providing enough live updates", then "looks like process started from scratch".
// Invariants: the line under the bar is never empty; a result is said only from counts the engine gave ("all the same" needs both), an unknown total is left out. The numbers come from lib/move-story.js. Guard: test/unit/renderer/move-progress.test.js.
import '../i18n/screens-pages.js';
import {number} from '../i18n/format.js';
import {t} from '../i18n/index.js';
import {el} from './components.js';
import {icon} from './icons.js';

const say = (key, values) => t(`pagesMoveData.${key}`, values);
const STEPS = ['stepCopy', 'stepFiles', 'stepLast'];   // lib/move-story.js STEPS
const MARKS = {done: 'check-circle', now: 'refresh', waiting: 'clock'};
const QUIET_MS = 20_000, SILENT_MS = 60_000;   // no new count for so long: the last answer is told; no answer either: that is told

/** "Step 2 of 3", beside the window's title. */
export const stepCount = story => say('stepOf', {step: (story?.step || 0) + 1, count: STEPS.length});

/** What it works on, in one line, from the moment a part's reading starts. */
export function stepWords(story) {
  const {verb = '', part: name = ''} = story || {}, done = number(story?.done || 0), total = story?.total && number(story.total);   // null: it began, nothing was told yet
  if (verb === 'waits') return say('waits');
  if (!name) return say('ready');
  const part = say(name);
  if (verb === 'sending') return total ? say('sendingOf', {part, done, total}) : say('sending', {part});
  if (verb === 'moving') return total ? say('steps', {part, done, total}) : part;
  return total ? say('readingOf', {part, done, total}) : story.done ? say('reading', {part, done}) : say('readingStart', {part});
}

/** 3:07, or 1:03:07: the same in every language. */
export function lasted(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000)), two = n => String(n).padStart(2, '0'), hours = Math.floor(seconds / 3600), minutes = Math.floor(seconds / 60) % 60;
  return hours ? `${hours}:${two(minutes)}:${two(seconds % 60)}` : `${minutes}:${two(seconds % 60)}`;
}

/** What one part of the running step came to, or where it stands: {state: 'done' | 'now' | 'waiting', done, total, checked, changed}. `last`: in the last check; `reading`: a part that is only being read there is not checked yet, so its count stays in the line under the bar. */
export function partWords({name, state, done = 0, total = 0, checked = null, changed = null}, last = false, reading = false) {
  if (state === 'done' && checked && changed !== null) return changed ? say('changed', {checked: number(checked), count: changed, shown: number(changed)}) : say('allSame', {checked: number(checked)});
  if (state === 'done' && !last && done && name !== 'texts') return number(done);
  if (state === 'now' && last && total && !reading) return say('checkedOf', {done: number(done), total: number(total)});
  return say(`part_${state}`);
}

/** The small line: the minutes left for this part where its pace says so, else, when no count moved for a while, when the last answer came. */
export function noteWords(story, now) {
  if (!story || story.verb === 'waits') return '';
  if (now - story.aliveAt >= SILENT_MS) return say('silent', {time: lasted(now - story.aliveAt)});
  if (now - story.movedAt >= QUIET_MS) return say('alive', {time: lasted(now - story.aliveAt)});
  const minutes = Math.round((story.dueAt - now) / 60_000);
  return story.dueAt && minutes >= 1 ? say('left', {count: minutes}) : '';
}

/** One window's progress. `nodes` stay the same while it runs, so the moving light and the bar are not begun anew with every record. -> {nodes, list, draw({story, since, lead}), end({story, endedAt}), stop()}: `end` leaves the list with every step done and its results. */
export function progressView({clock = Date.now, every = setInterval, clear = clearInterval} = {}) {
  const lead = el('p'), percent = el('p', 'move-percent'), track = el('div', 'move-bar'), fill = el('span'), line = el('div', 'move-step'), what = el('span'), time = el('span', 'muted'), note = el('p', 'muted small move-note'), list = el('ul', 'move-parts');
  for (const [name, value] of [['role', 'progressbar'], ['aria-valuemin', 0], ['aria-valuemax', 100], ['aria-label', say('title')]]) track.setAttribute(name, String(value));
  track.append(fill); line.append(what); line.append(time);
  const rows = STEPS.map(key => {
    const row = el('li'), mark = el('span', 'move-mark'), name = el('span'), word = el('span', 'muted small'), got = el('span', 'muted small move-got');
    name.append(el('span', '', say(key))); name.append(got);
    const lines = el('ul', 'move-lines');
    lines.setAttribute('aria-label', say(key));
    row.append(mark); row.append(name); row.append(word); row.append(lines); list.append(row);
    return {row, mark, word, got, lines, is: '', names: '', results: []};
  });
  list.setAttribute('aria-live', 'off');   // the window says how it ended; the whole list is there to be read, not said at once
  // A part's line is made once for its step, so the numbers change and nothing under them moves.
  const drawLines = (each, parts, last, reading) => {
    const names = parts.map(part => part.name).join(' ');
    if (each.names !== names) {
      each.names = names;
      each.results = parts.map(() => el('span'));
      each.lines.replaceChildren(...parts.map((part, at) => { const line = el('li'); line.append(el('span', '', say(part.name))); line.append(each.results[at]); return line; }));
    }
    parts.forEach((part, at) => { each.lines.children[at].className = `is-${part.state}`; each.results[at].textContent = partWords(part, last, reading); });
  };
  const drawRows = (told, at, took) => rows.forEach((each, index) => {
    const is = index < at ? 'done' : index === at ? 'now' : 'waiting', last = index === STEPS.length - 1, ran = is === 'done' && took[index];
    each.got.textContent = is === 'waiting' ? '' : (told?.finished?.[index] || []).filter(([name]) => is === 'done' || !told.parts?.some(part => part.name === name)).map(([name, count]) => (name === 'texts' ? say(name) : `${say(name)}\u00a0${number(count)}`)).join('\u00a0· ');   // a number stays with its name, and the dot at the end of its line
    drawLines(each, index === (told?.step || 0) && (is === 'now' || last) ? told?.parts || [] : [], last, told?.verb === 'reading');
    each.word.textContent = ran ? say('doneIn', {time: lasted(ran)}) : say(`part_${is}`);
    if (each.is === is) return;
    each.is = is; each.row.className = `is-${is}`; each.mark.replaceChildren(icon(MARKS[is]));
  });
  let began = 0, timer = null, story = null;
  const tick = () => { time.textContent = began ? say('lasted', {time: lasted(clock() - began)}) : ''; note.textContent = noteWords(story, clock()); };
  const stop = () => { if (timer) clear(timer); timer = null; };
  const draw = ({story: told = null, since = 0, lead: words = ''}) => {
    const now = told?.percent || 0, at = told?.step || 0;
    story = told;
    lead.textContent = words;
    percent.textContent = `${now}%`; track.setAttribute('aria-valuenow', String(now)); fill.style.width = `${now}%`;
    what.textContent = stepWords(told);
    track.setAttribute('aria-valuetext', `${now}%, ${what.textContent}`);
    drawRows(told, at, told?.took || []);
    began = since; tick();
    if (!timer && began) { timer = every(tick, 1000); timer?.unref?.(); }
  };
  const end = ({story: told, endedAt = 0}) => {
    const took = [...told.took || []], last = STEPS.length - 1;
    if (endedAt && told.stepSince && told.step === last) took[last] = endedAt - told.stepSince;
    drawRows(told, STEPS.length, took);
  };
  return {nodes: [lead, percent, track, line, note, list], list, draw, end, stop};
}
