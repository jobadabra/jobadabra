// "Moving your data": the window of the move from Notion to our servers (lib/home-move.js does it), and its button and line in Settings → Data & backup (index.html #hosted-move, #hosted-move-line).
// Invariants: before the person presses Start nothing moves; closing the window never stops a move; while it checks, the app is paused, so the window stays; what the move says is shown as it is:
// "done" only when it answered {ok: true}. Guard: test/unit/renderer/move-data.test.js.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {el} from './components.js';
import {askConsent, askPart} from './consent-ask.js';
import {icon} from './icons.js';

const say = (key, values) => t(`pagesMoveData.${key}`, values);
const PARTS = ['applications', 'matches', 'events', 'interviews', 'insights', 'employers', 'agent_runs', 'cron_runs', 'texts', 'files'];   // the order the engine reports them in (src/stores/move.py: ENTITIES with the texts last, then the files)
const NAMED = ['texts', 'applications', 'matches', 'files'];
const FACTS = [['elsewhere', 'alert'], ['time', 'clock']], BACK_FACTS = [['backOnly', 'alert'], ['backPause', 'clock']];
const MARKS = {copying: ['database', 'signal'], checking: ['refresh', 'info'], stopped: ['alert', 'warn'], done: ['check-circle', 'good']};   // the icon beside the title says the state before the words do
const toward = back => key => say(back ? `back${key[0].toUpperCase()}${key.slice(1)}` : key);   // the same window for the way there and the way back

/** The question before the move: everything goes, private answers and recorded calls too. Words version 4 (lib/store-consent.js WHOLE_WORDS); changed words go back to the owner, a changed meaning is a new version.
 * `parts`: the same sentences under three names (owner, 2 Jan 2027), so the question is read at a glance. */
export const wholeWords = () => ({title: say('askTitle'), lines: [say('askJobs'), say('askPrivate'), say('askCalls')], text: [say('askRead'), say('askDelete')],
  parts: [{glyph: 'database', name: t('pagesSettingsPlaces.keep'), lines: [say('askJobs'), say('askPrivate'), say('askCalls')]}, {glyph: 'shield', name: t('pagesSettingsPlaces.protect'), text: say('askRead')}, {glyph: 'trash', name: t('pagesSettingsPlaces.remove'), text: say('askDelete')}], yes: say('askYes'), no: say('askNo')});

/** How far a step is, 0 to 100: each part counts the same, and moves on as its records are written: while it is only read (`reading`), it stands at the part's start. */
export function percentOf(step) {
  const {entity, done = 0, total = 0, reading = false} = step || {};   // null: it began, nothing was reported yet
  const at = PARTS.indexOf(entity);
  return at < 0 ? 0 : Math.min(99, Math.floor((at + (reading ? 0 : total ? done / total : 1)) / PARTS.length * 100));   // 100 is said by the answer only
}

const button = (words, tone, press) => { const node = el('button', tone, words); node.type = 'button'; node.addEventListener('click', press); return node; };
const facts = back => { const parts = el('div', 'dialog-parts'); parts.append(...(back ? BACK_FACTS : FACTS).map(([key, glyph]) => askPart(glyph, say(key), el('p', '', say(`${key}Text`))))); return parts; };
function bar(step) {
  const percent = percentOf(step), track = el('div', 'move-bar'), fill = el('span');
  for (const [name, value] of [['role', 'progressbar'], ['aria-valuemin', 0], ['aria-valuemax', 100], ['aria-valuenow', percent], ['aria-label', say('title')]]) track.setAttribute(name, String(value));
  fill.style.width = `${percent}%`; track.append(fill);
  return track;
}
const progress = step => [el('p', 'move-percent', `${percentOf(step)}%`), bar(step)];
const named = names => { const list = el('ul', 'consent-lines'); list.append(...names.map(name => el('li', '', name))); return list; };
const stepWords = step => (step?.entity && step.total ? say('steps', {part: say(NAMED.includes(step.entity) ? step.entity : 'other'), done: step.done, total: step.total}) : '');

// A stop the person can do something about says what; the way there, refused before it began, keeps its own words for the sign-in and the yes.
const STOPS = {claude: 'claudeOpen', account: 'otherAccount', empty: 'emptyCopy', 'signed out': 'signedOut', consent: 'consentAgain'};
// The way there says each stop's own reason. `FINAL`: trying again cannot help, so there is no button for it.
const REASONS = {offline: 'stopOffline', busy: 'stopBusy', differs: 'stopDiffers', consent: 'stopConsent', 'signed out': 'stopSignedOut', other: 'stopOtherMoving', moved: 'stopMoved', 'notion ids': 'stopNoId'};
const FINAL = ['other', 'moved', 'notion ids'];
const stoppedWords = (reason, back) => {
  if (!back && REASONS[reason]) return say(REASONS[reason]);
  return STOPS[reason] && (back || ['claude', 'account', 'empty'].includes(reason)) ? say(STOPS[reason]) : toward(back)('stopped');
};

// A record our servers would not take (src/stores/move_fit.py `refused`): its own sentence, with the record named.
const refusedWords = ([first] = []) => (!first ? '' : first.word ? say('stopWord', {word: first.word, record: first.record}) : first.long ? say('stopLong', {record: first.record}) : '');

/** The view of a move that stopped: why, what can be done, and "Cancel the move" on the way there. */
function stoppedView({files, names, back, reason, records = [], cancel, failed, only, tick}) {
  const cancels = cancel && !back;
  return {title: say('stoppedTitle'), body: [el('p', '', refusedWords(records) || stoppedWords(reason, back)), ...(records.length ? [named(records.map(each => each.record))] : []), ...(cancels && failed ? [el('p', '', say('cancelFailed'))] : []), ...(names.length ? [named(names)] : []), ...(files.length ? [el('p', '', say('big')), named(files)] : [])], tick: only ? '' : tick, foot: [['closeWindow', 'secondary', 'close'], ...(cancels ? [['cancelMove', 'secondary', 'drop']] : []), ...(only || (!back && FINAL.includes(reason)) ? [] : [['retry', 'primary', 'start']])]};
}

/** What the window shows for `now`: {state: 'start' | 'copying' | 'checking' | 'done' | 'stopped', step, files, back}. -> {title, body: [nodes], foot: [[word key, tone, what it does]], stays} */
export function viewOf({state, step = null, files = [], names = [], back = false, reason = '', records = [], refused = false, cancel = false, failed = false, only = false, unconfirmed = false}) {
  const tick = back ? '' : 'elsewhereBox';   // every time a move starts or goes on: another computer may have been started since
  const word = toward(back);
  if (state === 'copying' || state === 'checking') {
    return {title: word('title'), stays: state === 'checking', body: [el('p', '', state === 'copying' ? word('copying') : say('checking')), ...progress(state === 'checking' ? {entity: 'files', done: 0, total: 1, ...step} : step), el('p', 'muted small move-step', stepWords(step)), ...(state === 'checking' && !back ? [el('p', 'muted small', say('quitSafe'))] : [])],
      foot: state === 'checking' ? [] : [['hide', 'secondary', 'close']]};
  }
  const own = back && refused ? say('backRefusedLead') : '';   // a refused move: the copy on our servers goes, so the way back's usual words are not true
  if (state === 'done' && unconfirmed && !back) return {title: say('unconfirmedTitle'), body: [el('p', '', say('unconfirmed'))], foot: [['closeWindow', 'primary', 'close']]};
  if (state === 'done') return {title: word('doneTitle'), body: [el('p', '', own || word('done'))], foot: [['closeWindow', 'primary', 'close']]};
  if (state === 'cancelled') return {title: word('title'), body: [el('p', '', say('cancelled'))], foot: [['closeWindow', 'primary', 'close']]};
  if (state === 'stopped') return stoppedView({files, names, back, reason, records, cancel, failed, only, tick});
  return {title: word('title'), body: [el('p', '', own || word('lead')), facts(back)], tick, foot: [['cancel', 'secondary', 'close'], ['start', 'primary', 'start']]};
}

/** The window over a move: `start()` begins it and resolves to its answer; `draw(now)` shows where it is. */
export function moveWindow({start, drop}) {
  const dialog = el('dialog', 'save-dialog panel-dialog move-dialog'), heading = el('h2'), body = el('div', 'move-body'), foot = el('div', 'dialog-foot'), head = el('div', 'dialog-head'), mark = el('span');
  heading.id = 'move-data-title'; heading.setAttribute('tabindex', '-1'); heading.setAttribute('autofocus', ''); dialog.setAttribute('aria-labelledby', heading.id); body.setAttribute('role', 'status');
  const cross = button('', 'icon-button', () => dialog.close());
  cross.title = t('pagesCommon.close'); cross.setAttribute('aria-label', t('pagesCommon.close')); cross.append(icon('close'));
  head.append(mark, heading, cross); dialog.append(head, body, foot);
  let stays = false, ticked = false;   // the move there starts and goes on only after the person's tick (owner, 2 Jan 2027): an older or other computer cannot be stopped from here
  // As busy-dialog.js: Chromium can take a second Escape after the first was stopped, so a close that gets through opens it again.
  dialog.addEventListener('cancel', event => { if (stays) event.preventDefault(); });
  dialog.addEventListener('keydown', event => { if (stays && event.key === 'Escape') event.preventDefault(); });
  dialog.addEventListener('close', () => { if (stays) show(); });
  const does = {close: () => dialog.close(), start, drop};
  const show = () => { if (!dialog.parentNode) document.body.append(dialog); if (!dialog.open) dialog.showModal(); };
  const draw = now => {
    const view = viewOf(now);
    ({stays = false} = view);
    if (!view.tick) ticked = false;   // it ran, or ended: the next try asks afresh
    const [glyph, tone] = MARKS[now.state] || MARKS.copying;
    mark.className = `ui-tile tone-${tone}`; mark.replaceChildren(icon(glyph));
    heading.textContent = view.title; cross.hidden = stays;
    body.replaceChildren(...view.body);
    const buttons = view.foot.map(([key, tone, act]) => button(key === 'closeWindow' ? t('pagesCommon.close') : say(key), tone, does[act]));
    if (view.tick) {
      const box = Object.assign(document.createElement('input'), {type: 'checkbox', checked: ticked}), start = buttons.at(-1);
      box.addEventListener('change', () => { ticked = box.checked; start.disabled = !ticked; });
      start.disabled = !ticked;
      const row = el('label', 'check-row move-tick', box);
      row.append(el('span', '', say(view.tick)));
      body.append(row);
    }
    foot.replaceChildren(...buttons);
    foot.hidden = !view.foot.length;
    if (stays) show();   // the check pauses the app: said even when the person had closed the window
  };
  return {dialog, draw, open: now => { ticked = false; draw(now); show(); }};
}

const drawn = new WeakMap();   // per page: how to hear the move's progress and a changed sign-in, subscribed once

function listen(pilot, find, question) {
  let heard = drawn.get(pilot);
  if (heard) return heard;
  drawn.set(pilot, heard = {progress: () => {}});
  pilot.onMoveData?.(next => heard.progress(next));
  // Not while a move runs: its window and row are the ones that hear its answer (Phone app, 2 Jan 2027: a second window left the first saying "Checking…" with no way to close it).
  heard.redraw = () => (heard.running ? void (heard.stale = true) : void mountMove(pilot, find, question).catch(() => {}));
  document.addEventListener('signin-changed', () => heard.redraw());
  return heard;
}

/** Whether a move runs, as this window knows it: then nothing of its row or window is drawn anew. */
export const moveRuns = (pilot = window.pilot) => { const heard = drawn.get(pilot); return !!(heard?.running || heard?.moving); };

/** Puts the button and the line into the data row when the app offers the move. Before the first move it asks the question above; nothing starts without a yes that our site kept. `pilot`: moveData() -> {offered, ask, now}, moveDataAgree() -> {ok}, moveDataStart() -> the move's answer, onMoveData(now => …). */
export async function mountMove(pilot = window.pilot, find = id => document.getElementById(id), question = askConsent) {
  const place = find('hosted-move'), line = find('hosted-move-line'), heard = listen(pilot, find, question);
  if (heard.shown) { place?.replaceChildren(); if (line) line.textContent = ''; heard.progress = () => {}; }   // drawn before: nothing of the other sign-in stays
  heard.shown = true;
  const {offered = false, back = false, ask = false, now = {state: 'start'}, notionChanged, notice = ''} = await pilot.moveData?.().catch(() => ({})) || {};
  // After the move: what Notion got since. `notionChanged` undefined: nothing to say; null: the newest check failed, which is never "nothing changed".
  const since = notionChanged === undefined ? '' : notionChanged === null ? say('notionUnknown') : notionChanged ? say('notionChanged', {count: notionChanged}) : say('notionNone');
  const told = notice ? say(notice) : since;
  if (line && told) line.textContent = told;
  if (!place || !line) return null;
  if (notice === 'consentAgain') {   // the question again, and the move goes on with the yes
    place.replaceChildren(button(say('again'), 'secondary', async () => { if (await question(wholeWords()) === true && (await pilot.moveDataAgree().catch(() => null))?.ok) await mountMove(pilot, find, question); }));
    return null;
  }
  if (!offered) return null;
  const word = toward(back);
  let at = now, owed = ask;   // owed: the yes is not with our site yet
  let again = false;   // our site asked for the yes again: the next try puts the question first
  const open = async () => {
    if (owed && await question(wholeWords()) !== true) return;
    popup.open({...at, back, refused: notice === 'refusedMove'});
  };
  const press = button('', back ? 'secondary' : 'primary', open);
  const show = next => {
    at = next;
    heard.moving = ['copying', 'checking'].includes(at.state);
    press.textContent = at.state === 'start' ? word('button') : say(at.state === 'stopped' ? 'again' : 'open');
    line.textContent = at.state === 'done' && at.unconfirmed && !back ? say('unconfirmed') : at.state === 'copying' || at.state === 'checking' ? say(back ? 'backLineCopying' : 'lineCopying', {percent: percentOf(at.step)}) : at.state === 'stopped' ? word('lineStopped') : told;
    place.replaceChildren(...(at.state === 'done' ? [] : [press]));
    popup.draw({...at, back, refused: notice === 'refusedMove'});
  };
  const begin = async () => {
    if (again) {
      if (await question(wholeWords()) !== true) return;
      [again, owed] = [false, true];
    }
    heard.running = true;
    show({state: 'copying'});
    if (owed) owed = (await pilot.moveDataAgree().catch(() => null))?.ok !== true;
    const answer = owed ? null : await pilot.moveDataStart().catch(() => null);
    show(answer?.ok ? {state: 'done', unconfirmed: answer.unconfirmed} : {state: 'stopped', files: answer?.files || [], names: answer?.names || [], reason: answer?.reason, records: answer?.records || [], cancel: answer?.cancel === true});
    again = answer?.reason === 'consent' && !back;
    if (answer?.ok) document.dispatchEvent(new Event('data-moved'));   // the card's badge and every sentence about Notion say where the data is (pages/data.js)
    heard.running = false;
    if (heard.stale) { heard.stale = false; heard.redraw(); }
  };
  const drop = async () => {
    if (!(await pilot.moveDataCancel().catch(() => null))?.ok) return show({...at, failed: true});
    show({state: 'start'});
    popup.draw({state: 'cancelled', back});
    if (!(await pilot.moveData().catch(() => null))?.offered) place.replaceChildren();   // no longer offered here: no button that only leads to "stopped"
  };
  const popup = moveWindow({start: begin, drop});
  heard.progress = next => {
    if (next.confirmed) { popup.draw({state: 'done', back}); heard.redraw(); }   // asked again since, and our server has answered
    else if (['copying', 'checking'].includes(at.state)) show({...at, ...next});
  };
  show(at);
  return popup;
}
