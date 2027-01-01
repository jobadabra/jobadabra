// "Moving your data": the window of the move from Notion to our servers (lib/home-move.js does it), and its button and line in Settings → Always on (pages/always-on-choice.js #hosted-move, #hosted-move-line).
// Invariants: before the person presses Start nothing moves; closing the window never stops a move; while it checks, the app is paused, so the window stays; what the move says is shown as it is:
// "done" only when it answered {ok: true}. Guard: test/unit/renderer/move-data.test.js.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {el} from './components.js';
import {askConsent} from './consent-ask.js';
import {icon} from './icons.js';

const say = (key, values) => t(`pagesMoveData.${key}`, values);
const PARTS = ['texts', 'applications', 'matches', 'events', 'interviews', 'insights', 'employers', 'agent_runs', 'cron_runs', 'files'];   // the order the engine reports them in (src/stores/move.py ENTITIES, then the files)
const NAMED = ['texts', 'applications', 'matches', 'files'];
const FACTS = [['close', 'alert', 'warn'], ['time', 'clock', 'info']], BACK_FACTS = [['backOnly', 'alert', 'warn'], ['backPause', 'clock', 'info']];
const toward = back => key => say(back ? `back${key[0].toUpperCase()}${key.slice(1)}` : key);   // the same window for the way there and the way back

/** The question before the move: everything goes, private answers and recorded calls too. Words version 4 (lib/store-consent.js WHOLE_WORDS); changed words go back to the owner, a changed meaning is a new version. */
export const wholeWords = () => ({title: say('askTitle'), lines: [say('askJobs'), say('askPrivate'), say('askCalls')], text: [say('askRead'), say('askDelete')], yes: say('askYes'), no: say('askNo')});

/** How far a step is, 0 to 100: each part counts the same. */
export function percentOf(step) {
  const {entity, done = 0, total = 0} = step || {};   // null: it began, nothing was reported yet
  const at = PARTS.indexOf(entity);
  return at < 0 ? 0 : Math.min(99, Math.floor((at + (total ? done / total : 1)) / PARTS.length * 100));   // 100 is said by the answer only
}

const button = (words, tone, press) => { const node = el('button', tone, words); node.type = 'button'; node.addEventListener('click', press); return node; };
function facts(back) {
  const list = el('ul', 'aon-measures');
  for (const [key, glyph, tone] of back ? BACK_FACTS : FACTS) {
    const head = el('div', 'aon-measure-head', el('b', '', say(key))), row = el('li', `aon-measure tone-${tone}`, head);
    head.append(icon(glyph)); row.append(el('p', 'muted', say(`${key}Text`))); list.append(row);
  }
  return list;
}
function bar(step) {
  const percent = percentOf(step), track = el('div', 'move-bar'), fill = el('span');
  for (const [name, value] of [['role', 'progressbar'], ['aria-valuemin', 0], ['aria-valuemax', 100], ['aria-valuenow', percent], ['aria-label', say('title')]]) track.setAttribute(name, String(value));
  fill.style.width = `${percent}%`; track.append(fill);
  return track;
}
const named = names => { const list = el('ul', 'consent-lines'); list.append(...names.map(name => el('li', '', name))); return list; };
const stepWords = step => (step?.entity ? say('steps', {part: say(NAMED.includes(step.entity) ? step.entity : 'other'), done: step.done, total: step.total}) : '');

/** What the window shows for `now`: {state: 'start' | 'copying' | 'checking' | 'done' | 'stopped', step, files, back}. -> {title, body: [nodes], foot: [[word key, tone, what it does]], stays} */
export function viewOf({state, step = null, files = [], back = false}) {
  const word = toward(back);
  if (state === 'copying' || state === 'checking') {
    return {title: word('title'), stays: state === 'checking', body: [el('p', '', state === 'copying' ? word('copying') : say('checking')), bar(state === 'checking' ? {entity: 'files', done: 0, total: 1, ...step} : step), el('p', 'muted small move-step', stepWords(step))],
      foot: state === 'checking' ? [] : [['hide', 'secondary', 'close']]};
  }
  if (state === 'done') return {title: word('doneTitle'), body: [el('p', '', word('done'))], foot: [['closeWindow', 'primary', 'close']]};
  if (state === 'stopped') return {title: say('stoppedTitle'), body: [el('p', '', word('stopped')), ...(files.length ? [el('p', '', say('big')), named(files)] : [])], foot: [['closeWindow', 'secondary', 'close'], ['retry', 'primary', 'start']]};
  return {title: word('title'), body: [el('p', '', word('lead')), facts(back)], foot: [['cancel', 'secondary', 'close'], ['start', 'primary', 'start']]};
}

/** The window over a move: `start()` begins it and resolves to its answer; `draw(now)` shows where it is. */
export function moveWindow({start}) {
  const dialog = el('dialog', 'save-dialog panel-dialog move-dialog'), heading = el('h2'), body = el('div', 'move-body'), foot = el('div', 'dialog-foot'), head = el('div', 'dialog-head', el('span', 'dialog-icon', icon('database')));
  heading.id = 'move-data-title'; dialog.setAttribute('aria-labelledby', heading.id); body.setAttribute('role', 'status');
  const cross = button('', 'icon-button', () => dialog.close());
  cross.title = t('pagesCommon.close'); cross.setAttribute('aria-label', t('pagesCommon.close')); cross.append(icon('close'));
  head.append(heading, cross); dialog.append(head, body, foot);
  let stays = false;
  // As busy-dialog.js: Chromium can take a second Escape after the first was stopped, so a close that gets through opens it again.
  dialog.addEventListener('cancel', event => { if (stays) event.preventDefault(); });
  dialog.addEventListener('keydown', event => { if (stays && event.key === 'Escape') event.preventDefault(); });
  dialog.addEventListener('close', () => { if (stays) show(); });
  const does = {close: () => dialog.close(), start};
  const show = () => { if (!dialog.parentNode) document.body.append(dialog); if (!dialog.open) dialog.showModal(); };
  const draw = now => {
    const view = viewOf(now);
    ({stays = false} = view);
    heading.textContent = view.title; cross.hidden = stays;
    body.replaceChildren(...view.body);
    foot.replaceChildren(...view.foot.map(([key, tone, act]) => button(key === 'closeWindow' ? t('pagesCommon.close') : say(key), tone, does[act])));
    foot.hidden = !view.foot.length;
    if (stays) show();   // the check pauses the app: said even when the person had closed the window
  };
  return {dialog, draw, open: now => { draw(now); show(); }};
}

/** Puts the button and the line into the data row when the app offers the move. Before the first move it asks the question above; nothing starts without a yes that our site kept. `pilot`: moveData() -> {offered, ask, now}, moveDataAgree() -> {ok}, moveDataStart() -> the move's answer, onMoveData(now => …). */
export async function mountMove(pilot = window.pilot, find = id => document.getElementById(id), question = askConsent) {
  const place = find('hosted-move'), line = find('hosted-move-line');
  const {offered = false, back = false, ask = false, now = {state: 'start'}, notionChanged = 0} = await pilot.moveData?.().catch(() => ({})) || {};
  if (line && notionChanged) line.textContent = say('notionChanged', {count: notionChanged});
  if (!place || !line || !offered) return null;
  const word = toward(back);
  let at = now, owed = ask;   // owed: the yes is not with our site yet
  const open = async () => {
    if (owed && await question(wholeWords()) !== true) return;
    popup.open({...at, back});
  };
  const press = button('', 'secondary', open);
  const show = next => {
    at = next;
    press.textContent = at.state === 'start' ? word('button') : say(at.state === 'stopped' ? 'again' : 'open');
    line.textContent = at.state === 'copying' || at.state === 'checking' ? say(back ? 'backLineCopying' : 'lineCopying', {percent: percentOf(at.step)}) : at.state === 'stopped' ? word('lineStopped') : notionChanged ? say('notionChanged', {count: notionChanged}) : '';
    place.replaceChildren(...(at.state === 'done' ? [] : [press]));
    popup.draw({...at, back});
  };
  const begin = async () => {
    show({state: 'copying'});
    if (owed) owed = (await pilot.moveDataAgree().catch(() => null))?.ok !== true;
    const answer = owed ? null : await pilot.moveDataStart().catch(() => null);
    show(answer?.ok ? {state: 'done'} : {state: 'stopped', files: answer?.files || []});
  };
  const popup = moveWindow({start: begin});
  pilot.onMoveData?.(next => { if (['copying', 'checking'].includes(at.state)) show({...at, ...next}); });
  show(at);
  return popup;
}
