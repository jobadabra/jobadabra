// The pop-up shown when the person quits while something works (owner, 13 Dec 2026: pictures approved; "one button, one action": turning Always on on never quits). The main side is lib/quit-popup-handlers.js.
// States: ask (the offer, or Always on already on) → turning → on | not on | unknown | on without the profile; and waiting ("Quit when done") → slow | work failed. Keep working and the quit button work in every one.
// Invariants: the first focus is Keep working ("Stay open" when nothing runs any more) and Escape is that too; "Always on is on" is drawn only after the site confirmed it (an answer later than LIMIT_MS is asked about, never guessed); nothing here quits but the two
// quit buttons and the work being done. Guard: test/unit/renderer/quit-popup.test.js, integration/extension/quit-popup-keys.test.mjs.
import {t} from '../../i18n/quit-popup.js';
import {el, pill} from '../components.js';
import {icon} from '../icons.js';
import {emailField} from '../hosted-step-parts.js';
import {validEmail} from '../hosted-suggestion.js';
import {LIMIT_MS, turnOn} from '../quit-turn-on.js';

const word = (key, values) => t(`quitPopup.${key}`, values);

const button = (className, text, press) => { const node = el('button', className, text); node.type = 'button'; node.onclick = press; return node; };
const NOTICES = {refused: ['failedTitle', 'refusedText', 'warn'], failed: ['failedTitle', 'failedText', 'bad'], unknown: ['unknownTitle', 'unknownText', 'warn'], profile: ['profileTitle', 'profileText', 'warn'],
  slow: ['slowTitle', 'slowText', 'warn']};

function notice({name, text}) {
  const [title, body, tone] = NOTICES[name] || [];
  if (!title) return null;
  const words = el('div'); words.append(el('b', '', word(title)), el('p', '', text || word(body)));
  const box = el('div', `alert tone-${tone}`, icon('alert')); box.setAttribute('role', 'alert'); box.append(words);
  return box;
}

// The first that holds gives the title and its sign.
const TITLES = [['waiting', 'waitTitle', 'clock'], ['idle', 'doneTitle', 'clock'], ['safe', 'safeTitle', 'cloud'], ['selling', 'offTitle', 'cloud'], ['on', 'onTitle', 'cloud'], ['finishOne', 'finishOne', 'clock'], ['finishMany', 'finishMany', 'clock'], ['pausing', 'pauseTitle', 'clock']];
const titleOf = said => TITLES.find(([when]) => said[when])?.slice(1) || ['workingTitle', 'clock'];
function leadOf({waiting, selling, on}, offer, every) {
  if (waiting) return word('waitText');
  if (selling) return word(offer.kind === 'setup' ? 'setupText' : 'offText', {every, days: offer.days});
  return on ? word('onText', {days: offer.days}) : '';
}

/** One pop-up: {id, rows, offer} from the app. `say(said, more)` answers the app. -> {dialog, tell(state), close()}. */
export function openQuitPopup(view, {pilot = window.pilot, limit = LIMIT_MS, ask} = {}) {
  const {offer} = view, say = (said, more = {}) => Promise.resolve(pilot.quitPopup({id: view.id, said, ...more})).catch(() => null);
  const dialog = el('dialog', 'save-dialog panel-dialog aon-confirm-dialog'); dialog.id = 'quit-dialog'; dialog.setAttribute('aria-labelledby', 'quit-title');
  let rows = view.rows;
  const state = {always: offer.kind, waiting: false, broke: '', busy: false, typing: false, notice: null};
  const field = emailField('quit-email'), email = field.querySelector('input');
  const every = offer.hours === 24 ? word('everyDay') : word('everyHours', {count: offer.hours});
  // A238: one question at a time. What was open before is hidden, never closed (closing would answer it), and is there again after this one.
  const under = [...document.querySelectorAll('dialog[open]')];
  const close = () => { dialog.close(); dialog.remove(); for (const other of under) other.classList.remove('is-behind'); };
  const leave = said => { say(said); close(); };
  const keep = () => leave('keep');

  const turned = result => {
    if (!dialog.isConnected) return;
    Object.assign(state, {busy: false, notice: result});
    if (result.name === 'on' || result.name === 'profile') {
      state.always = result.name === 'on' ? 'turned' : 'sent-later';
      window.dispatchEvent(new Event('hosted-changed'));
      window.dispatchEvent(new Event('always-on-turned-on'));   // its one question (pages/always-on-confirm.js) waits until this pop-up is closed, or for the next start
    }
    paint();
  };
  const press = async () => {
    if (state.busy) return;
    if (offer.kind === 'setup' && !state.typing) { state.typing = true; paint(); email.focus(); return; }
    Object.assign(state, {busy: true, notice: null}); paint();
    turned(await turnOn({pilot, email: offer.kind === 'setup' ? email.value.trim() : '', say, ask, limit, later: turned}));
  };
  const turnButton = () => {
    const node = button('primary', word(offer.kind === 'setup' && !state.typing ? 'setUp' : 'turnOn'), press);
    if (state.busy) { node.setAttribute('aria-busy', 'true'); node.disabled = true; }
    if (state.typing) { const check = () => { node.disabled = state.busy || !validEmail(email.value.trim()); }; email.oninput = check; check(); email.disabled = state.busy; }
    return node;
  };
  // The pop-up stays open and says that the app will close by itself.
  const whenDone = () => { Object.assign(state, {waiting: true, notice: null}); say('done'); paint(); };
  const list = (some, first) => some.map(row => {
    const node = el('div', 'task-row'), words = el('span'); words.append(el('b', '', row.title)); node.append(words);
    if (!state.waiting || !row.waits || row.names) words.append(el('small', '', row.note));   // while the app waits for it, nothing is stopped: only its name
    if (row === first) node.append(button('secondary small-button', word('quitDone'), whenDone));
    if (row === rows.find(each => each.server || each.goesOn)) node.append(button('secondary small-button', word('stopAll'), () => leave('stop')));
    return node;
  });

  // Owner, 23 Dec 2026 (A265): nothing at work is lost by a quit, so Quit is the main button: all of it goes on on our servers (`safe`), or all of it goes on at the next start (`pausing`). Anything that would be lost keeps the old title and order.
  const safe = () => rows.length > 0 && rows.every(row => row.server), pausing = () => rows.length > 0 && rows.every(row => row.goesOn);
  // Owner, 24 Dec 2026 ("Yes, with the 2 texts"): with nothing else open, the question is about the sent applications that wait on a page this quit closes (lib/quit-on-page.js), and the main button opens them. -> 'One', 'Many' or ''.
  const waitsOnPage = () => (!state.waiting && !state.broke && rows.length > 0 && rows.every(row => row.onPage) ? (rows[0].onPage === 1 ? 'One' : 'Many') : '');
  const heading = ({selling}) => {
    if (state.broke) {
      const name = el('h2', '', word('brokeTitle', {what: state.broke})), head = el('div', 'dialog-head', el('span', 'dialog-icon', icon('alert'))); name.id = 'quit-title'; head.append(name);
      return [head, el('p', 'dialog-lead', word('brokeText'))];
    }
    const on = state.always === 'turned', said = {waiting: state.waiting, idle: !rows.length, safe: safe(), selling, on, pausing: pausing(), [`finish${waitsOnPage()}`]: true}, [title, glyph] = titleOf(said);
    const mark = el('span', 'dialog-icon', icon(glyph)), name = el('h2', '', word(title)), head = el('div', 'dialog-head', mark); name.id = 'quit-title'; head.append(name);
    if (on && !state.waiting) head.append(pill(word('on'), 'good'));
    const lead = leadOf(said, offer, every);
    return lead ? [head, el('p', 'dialog-lead', lead)] : [head];
  };
  const work = () => {
    const lead = key => el('p', 'dialog-lead', word(key));
    if (!rows.length) return [];
    const there = rows.filter(row => row.server), goOn = rows.filter(row => row.goesOn), ends = rows.filter(row => !row.goesOn && !row.server);
    const goingOn = [...(there.length ? [lead('onServers'), ...list(there)] : []), ...(goOn.length ? [lead('goesOn'), ...list(goOn)] : [])];
    if (!state.waiting) return [...(ends.length ? [lead('stops'), ...list(ends, ends.find(row => row.waits))] : []), ...goingOn];
    const stops = ends.filter(row => !row.waits);
    return [lead('waitsFor'), ...list(rows.filter(row => row.waits)), ...(stops.length ? [lead('waitStops'), ...list(stops)] : []), ...goingOn];
  };
  const onRow = () => {
    const node = el('div', 'task-row'), words = el('span'); words.append(el('b', '', word('onTitle')), el('small', '', word(state.always === 'github' ? 'onRowGithub' : 'onRow', {days: offer.days, count: offer.days}))); node.append(words, pill(word('on'), 'good'));
    return node;
  };
  // A239: with nothing left to stop (`idle`), Quit is the main button (owner, 23 Dec 2026).
  const footer = ({selling, idle, sure}) => {
    const quitWord = state.waiting ? 'quitNow' : (state.always === 'turned' || !rows.length || sure) && !state.broke ? 'quit' : 'quitAnyway';
    const keepButton = button(selling || idle || sure ? 'secondary' : 'primary', word(idle ? 'stayOpen' : waitsOnPage() ? `open${waitsOnPage()}` : 'keep'), keep), quitButton = button(idle || sure ? 'primary' : 'secondary', word(quitWord), () => leave('quit'));
    keepButton.dataset.quit = 'keep'; quitButton.dataset.quit = 'quit';
    const foot = el('div', 'dialog-foot'); foot.append(...(selling ? [keepButton, quitButton, turnButton()] : idle || sure ? [keepButton, quitButton] : [quitButton, keepButton]));
    return {foot, keepButton, quitButton};
  };
  function paint() {
    const plain = !state.waiting && !state.broke, some = plain && rows.length > 0;
    const selling = some && (offer.kind === 'off' || offer.kind === 'setup') && state.always === offer.kind;
    const held = dialog.contains(document.activeElement) ? document.activeElement.dataset.quit : '', typingNow = document.activeElement === email;
    const {foot, keepButton, quitButton} = footer({selling, idle: plain && !rows.length, sure: plain && !selling && (safe() || pausing())});
    const already = some && !safe() && (state.always === 'on' || state.always === 'github');
    dialog.replaceChildren(...[...heading({selling}), state.notice && notice(state.notice), selling && state.typing && field, ...work(), already && onRow(), foot].filter(Boolean));
    if (typingNow && selling) email.focus();
    else if (document.activeElement !== email) (held === 'quit' ? quitButton : keepButton).focus();   // Enter never turns anything on and never quits unless the person moved there
  }
  dialog.addEventListener('cancel', event => { event.preventDefault(); keep(); });
  document.body.append(dialog);
  for (const other of under) other.classList.add('is-behind');
  dialog.showModal();
  paint();
  say('drawn');
  return {dialog, close, tell(told) {
    if (told.name === 'rows') rows = state.broke ? told.rows.filter(row => !row.waits) : told.rows;   // A239: what is at work now
    else if (told.name === 'broke') { Object.assign(state, {waiting: false, broke: told.what, notice: null}); rows = rows.filter(row => !row.waits); }   // what it waited for has ended: only what still runs is listed, and nothing is left to wait for
    else state.notice = told;
    paint();
  }};
}

/** Listens for the app's quit question; a new one replaces the one on screen, `null` closes it. */
export function init(pilot = window.pilot) {
  let open = null;
  pilot.onQuitPopup?.(view => {
    if (view?.state) { open?.tell(view.state); return; }
    open?.close();
    open = view ? openQuitPopup(view, {pilot}) : null;
  });
}
