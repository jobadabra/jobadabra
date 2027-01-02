// What "Moving your data" shows while it runs: how far the whole move is, its three steps with what is finished, the part it works on, and the time (renderer/move-data.js puts it in the window).
// Why (2 Jan 2027, the owner's first real move): "seems stuck or at least not providing enough live updates", then "looks like process started from scratch".
// Invariant: the line under the bar is never empty. The numbers come from lib/move-story.js. Guard: test/unit/renderer/move-progress.test.js.
import '../i18n/screens-pages.js';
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
  const {verb = '', part: name = '', done = 0, total = 0} = story || {};   // null: it began, nothing was told yet
  if (verb === 'waits') return say('waits');
  if (!name) return say('ready');
  const part = say(name);
  if (verb === 'sending') return total ? say('sendingOf', {part, done, total}) : say('sending', {part});
  if (verb === 'moving') return total ? say('steps', {part, done, total}) : part;
  return total ? say('readingOf', {part, done, total}) : done ? say('reading', {part, done}) : say('readingStart', {part});
}

/** 3:07, or 1:03:07: the same in every language. */
export function lasted(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000)), two = n => String(n).padStart(2, '0'), hours = Math.floor(seconds / 3600), minutes = Math.floor(seconds / 60) % 60;
  return hours ? `${hours}:${two(minutes)}:${two(seconds % 60)}` : `${minutes}:${two(seconds % 60)}`;
}

/** The small line: the minutes left for this part where its pace says so, else, when no count moved for a while, when the last answer came. */
export function noteWords(story, now) {
  if (!story || story.verb === 'waits') return '';
  if (now - story.aliveAt >= SILENT_MS) return say('silent', {time: lasted(now - story.aliveAt)});
  if (now - story.movedAt >= QUIET_MS) return say('alive', {time: lasted(now - story.aliveAt)});
  const minutes = Math.round((story.dueAt - now) / 60_000);
  return story.dueAt && minutes >= 1 ? say('left', {count: minutes}) : '';
}

/** One window's progress. `nodes` stay the same while it runs, so the moving light and the bar are not begun anew with every record. -> {nodes, draw({story, since, lead}), stop()} */
export function progressView({clock = Date.now, every = setInterval, clear = clearInterval} = {}) {
  const lead = el('p'), percent = el('p', 'move-percent'), track = el('div', 'move-bar'), fill = el('span'), line = el('div', 'move-step'), what = el('span'), time = el('span', 'muted'), note = el('p', 'muted small move-note'), list = el('ul', 'move-parts');
  for (const [name, value] of [['role', 'progressbar'], ['aria-valuemin', 0], ['aria-valuemax', 100], ['aria-label', say('title')]]) track.setAttribute(name, String(value));
  track.append(fill); line.append(what); line.append(time);
  const rows = STEPS.map(key => {
    const row = el('li'), mark = el('span', 'move-mark'), name = el('span'), word = el('span', 'muted small'), got = el('span', 'muted small move-got');
    name.append(el('span', '', say(key))); name.append(got);
    row.append(mark); row.append(name); row.append(word); list.append(row);
    return {row, mark, word, got, is: ''};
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
    rows.forEach((each, index) => {
      const is = index < at ? 'done' : index === at ? 'now' : 'waiting';
      each.got.textContent = (told?.finished?.[index] || []).map(([name, count]) => (name === 'texts' ? say(name) : `${say(name)} ${count}`)).join(' · ');
      if (each.is === is) return;
      each.is = is; each.row.className = `is-${is}`; each.mark.replaceChildren(icon(MARKS[is])); each.word.textContent = say(`part_${is}`);
    });
    began = since; tick();
    if (!timer && began) { timer = every(tick, 1000); timer?.unref?.(); }
  };
  return {nodes: [lead, percent, track, line, note, list], draw, stop};
}
