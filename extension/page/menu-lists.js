// Reads the choices of menus that list them only while open (a button or box with role=combobox or aria-haspopup=listbox whose list is drawn in a layer, page/read-back.js customSelects): during a
// fill, before the AI is asked, each such menu is opened once, its choices are read and it is closed again. Nothing is ever picked here, also not in an agreement.
// Why (19 Dec 2026, owner's 0.9.72 test): the closed page never says what such a menu offers, so a yes/no question was asked without "Yes / No" and a languages menu without its languages.
// Invariants: run only by a fill (fill-tab-inputs.js), never by a triage read; a control not proven to be a closed menu is never pressed (openable); nothing opens while the person types; one opening per
// menu, LIST_MS each and TOTAL_MS in all; a dialog, another page address, a menu that stays open or one whose words changed ends the reading. The choices stay on the control
// (data-jobadabra-listed, data-jobadabra-several), so every script world reads the same. Guard: desktop/integration/extension/menu-lists.test.mjs.
(() => {
  if (window.__jobadabraReadMenus) return;
  const LIST_MS = 700, CLOSE_MS = 500, TOTAL_MS = 6000, HANDS_MS = 2500, MAX = 80;
  const D = window.__jobadabraDeep || {all: s => [...document.querySelectorAll(s)]};   // also inside open shadow roots (page/deep-dom.js)
  const wait = ms => new Promise(resolve => { setTimeout(resolve, ms); });
  const visible = el => !!el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
  const words = el => String((el.tagName === 'INPUT' ? el.value : el.textContent) || '').replace(/\s+/g, ' ').trim();
  const isOpen = el => el.getAttribute('aria-expanded') === 'true';

  // The person's own hand on the page: a trusted key or pointer that is not the fill's debugger (input-gap.js marks those).
  let hand = -Infinity;
  for (const kind of ['keydown', 'pointerdown', 'input']) {
    window.addEventListener(kind, event => {
      if (!event.isTrusted || document.documentElement.hasAttribute('data-jobadabra-driving')) return;
      hand = performance.now();
      const box = kind === 'input' ? event.composedPath?.()[0] : null;
      if (box?.dataset) box.dataset.jobadabraHand = '';   // typed by the person: nothing goes on while their cursor is in it (hand-in-field.js)
    }, true);
  // Gone to another place: the mark goes, so a later fill's own focus on that box holds nothing. A window that only lost focus keeps the box active, and keeps the mark.
  window.addEventListener('focusout', event => {
    const box = event.composedPath?.()[0];
    if (box?.dataset?.jobadabraHand !== undefined) setTimeout(() => { if (box.getRootNode().activeElement !== box) delete box.dataset.jobadabraHand; }, 0);
  }, true);
  }
  const EDITABLE = 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=file]), textarea, [contenteditable=true]';
  // Typing: a key or press a moment ago, or the cursor in a box that already holds words the fill did not put there.
  const personBusy = () => {
    if (performance.now() - hand < HANDS_MS) return true;
    const at = document.activeElement;
    return document.hasFocus() && !!at?.matches?.(EDITABLE) && !!String(at.value ?? at.textContent ?? '').trim() && !at.hasAttribute('data-jobadabra-filled');
  };

  // Proven to be a closed menu: it says it is one and that it is closed, it opens a list and nothing else, and pressing it can neither send the form nor follow a link.
  const openable = el => el.getAttribute('aria-expanded') === 'false' && ['', 'listbox', 'true'].includes(el.getAttribute('aria-haspopup') || '')
    && !(el.tagName === 'BUTTON' && el.type !== 'button' && el.form) && !el.closest('a[href]') && !window.__jobadabraControls?.refuses(el);
  const press = el => { globalThis.__jobadabraPress?.(el) || el.click(); };
  // A search box opens its list when the cursor comes in, at the press or at the click: one after the other, so a second one never closes what the first opened.
  const openSearch = async el => {
    if (globalThis.__jobadabraSubmitPress?.refused(el)) return;   // the press floor (page/submit-press.js) holds for the mouse events too, not only the click
    const mouse = kind => el.dispatchEvent(new MouseEvent(kind, {bubbles: true, cancelable: true, composed: true}));
    for (const act of [() => el.focus({preventScroll: true}), () => mouse('mousedown'), () => { mouse('mouseup'); globalThis.__jobadabraPress?.(el) || el.click(); }]) { act(); await wait(30); if (isOpen(el)) return; }
  };
  const leave = el => { if (el.getRootNode().activeElement === el) el.blur(); else for (const kind of ['blur', 'focusout']) el.dispatchEvent(new FocusEvent(kind, {bubbles: kind === 'focusout'})); };
  const dialogs = () => D.all('[role=dialog], [role=alertdialog], [aria-modal=true], dialog[open]').filter(visible);

  // Every choice, whole, or none: a list that says it holds more than it draws, or that scrolls past what it drew, is a list to search in.
  const complete = options => {
    const list = options[0]?.closest('[role=listbox]');
    const said = Math.max(0, ...options.map(option => Number(option.getAttribute('aria-setsize')) || 0));
    if (!options.length || options.length > MAX || said > options.length) return false;
    for (let box = list, up = 0; box && up < 3; box = box.parentElement, up++) {
      const drawn = options.reduce((sum, option) => sum + option.getBoundingClientRect().height, 0);
      if (box.scrollHeight > box.clientHeight + 4 && box.scrollHeight > drawn * 1.3 + 80) return false;
    }
    return true;
  };
  // The open menu's options once their number holds still, or [] when none came in time.
  const optionsIn = async (el, stop) => {
    const until = performance.now() + LIST_MS;
    for (let before = 0; performance.now() < until && !stop();) {
      await wait(40);
      const options = window.__jobadabraReadBack.optionsOf(el).filter(visible);
      if (options.length && options.length === before) return options;
      before = options.length;
    }
    return [];
  };
  const closeMenu = async el => {
    const shut = async () => { for (const until = performance.now() + CLOSE_MS; performance.now() < until && isOpen(el);) await wait(20); return !isOpen(el); };
    if (!isOpen(el)) { if (el.tagName === 'INPUT') leave(el); return true; }
    if (el.tagName !== 'INPUT') { press(el); if (await shut()) return true; }   // a press in a search box opens its list again
    for (const at of new Set([document.activeElement, el])) at?.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', code: 'Escape', bubbles: true, cancelable: true}));
    const closed = await shut();
    if (el.tagName !== 'INPUT') return closed;
    leave(el);   // most search boxes close their list when the cursor leaves them
    document.body.dispatchEvent(new MouseEvent('mousedown', {bubbles: true}));   // others at a press elsewhere
    return shut();
  };

  // Opens one menu, reads it and closes it. -> '' to go on with the next one, else why the reading ends here.
  const readOne = async (el, counts) => {
    const held = words(el), address = location.href, layers = new Set(dialogs());
    el.setAttribute('data-jobadabra-menu-read', '1');
    if (el.tagName === 'INPUT') await openSearch(el); else press(el);
    const strange = () => location.href !== address || !el.isConnected;
    const options = await optionsIn(el, () => strange() || personBusy());
    const layer = !options.length && dialogs().some(item => !layers.has(item));
    if (options.length && complete(options)) {
      window.__jobadabraReadBack.choiceThere(el, options);   // words that name one of its options are a choice the site or the person made
      el.setAttribute('data-jobadabra-listed', JSON.stringify([...new Set(options.map(words).filter(Boolean))]));
      if (window.__jobadabraReadBack.takesSeveral(el, options)) el.setAttribute('data-jobadabra-several', '1');
      counts.listed += 1;
    } else counts.unlisted += 1;
    if (strange()) return 'the page moved on';
    if (!await closeMenu(el)) return 'a menu stayed open';
    if (layer) return 'a dialog opened';
    return words(el) === held ? '' : 'a menu changed';
  };

  /** Open, read and close each unanswered menu whose choices the page does not show. -> {opened, listed, unlisted, ms, stopped: '' or why it ended early}. */
  window.__jobadabraReadMenus = async () => {
    const started = performance.now(), counts = {opened: 0, listed: 0, unlisted: 0, ms: 0, stopped: ''};
    const read = window.__jobadabraReadBack;
    for (const el of [...read.customSelects(visible), ...read.searchLists(visible)]) {
      if (el.hasAttribute('data-jobadabra-menu-read') || words(el) && el.tagName === 'INPUT' || read.answered(el) || read.choicesOf(el).length || !openable(el)) continue;
      counts.stopped = window.__jobadabraStopped ? 'stopped' : personBusy() ? 'the person is typing' : performance.now() - started > TOTAL_MS ? 'out of time' : '';
      if (counts.stopped) break;
      counts.opened += 1;
      counts.stopped = await readOne(el, counts);
      if (counts.stopped) break;
    }
    counts.ms = Math.round(performance.now() - started);
    return counts;
  };
})();
