// One sticky save bar per page (Profile, Strategy) for every edited field on it (owner, 18 Oct 2026, UI redesign D2): it counts the drafts of every card on
// every tab, says where they are ("3 unsaved changes in Your details and Experience"), marks those tabs with a dot, and its two buttons act on all of them:
// "Discard all" (asks first when drafts sit on more than one tab) and "Save all changes" (saveLabel: a page's own scope, e.g. Strategy's "Save strategy changes"). A field that fails its check names its tab and field and nothing is
// saved; a save that fails part-way keeps the failed drafts and names them, never a blanket "Saved". Leaving the page or closing the window with drafts asks
// first (leave() for nav.js guardLeave; beforeunload + lib/unsaved-guard.js for the window). Actions with their own button (read the CV again, an AI review)
// are not drafts and never go through here. Cards register a source; the card shell is card-shell.js. Guarded by test/unit/renderer/save-bar.test.js.
import '../i18n/screens-helpers.js';
import {t} from '../i18n/index.js';
import {el} from './components.js';
import {settingRefused} from './setting-save.js';

// "Your details", "Your details and Experience", "CV, Your details and Experience".
export function scopeText(labels) {
  const list = [...new Set(labels.filter(Boolean))];
  return list.length < 2 ? list[0] || '' : t('helperState.andList', {first: list.slice(0, -1).join(', '), last: list.at(-1)});
}
/** Format the unsaved-change count using locale plural rules; this never changes or saves the draft. */
export const countText = n => t('helperState.unsaved', {count: n});

const bars = new Set();
export const anyUnsaved = () => [...bars].some(bar => bar.count() > 0);
let unloadHooked = false;
function hookUnload() {   // the window's close or reload: held while a bar has drafts; the main process asks (lib/unsaved-guard.js)
  if (unloadHooked) return;
  unloadHooked = true;
  window.addEventListener?.('beforeunload', event => { if (!anyUnsaved()) return; event.preventDefault?.(); event.returnValue = ''; });
}

// Checks every draft, then saves them one by one; one bad field saves nothing. -> {invalid, failed: [{source, result}], saved: how many}
async function saveEach(open) {
  const invalid = [];
  for (const source of open) {
    const check = source.validate ? await Promise.resolve().then(source.validate).catch(error => ({ok: false, error: error.message})) : {ok: true};
    if (check && check.ok === false) invalid.push({source, result: check});
  }
  if (invalid.length) return {invalid, failed: invalid, saved: 0};
  const failed = [];
  for (const source of open) {
    const result = await Promise.resolve().then(source.save).catch(error => ({ok: false, error: error.message}));
    if (!result?.ok) failed.push({source, result: result || {}});
  }
  return {invalid, failed, saved: open.length - failed.length};
}

// host: where the bar sits (the end of the page; it sticks to the bottom, above Application sessions). tabs: {key: label} of the page's tabs; tabButton(key):
// the tab's button (gets .has-drafts); openTab(key): shows a tab (a failed field's tab opens). words: the muted line ("The extension uses them from the next form").
// target: the page a click on the "Not saved" toast opens (targets.js).
export function pageSaveBar({host, tabs = {}, tabButton = () => null, openTab = () => {}, words = '', savedWords = t('helpers.saved'), area = t('helperState.thisPage'), saveLabel = t('helperState.saveAll'), target = null}) {
  const sources = [];
  let running = null, onward = null, holding = null, brokenShown = false;   // running: the save in flight; onward: the move that waits for it
  const node = el('div', 'save-bar page-save-bar');
  node.setAttribute('role', 'region');
  node.setAttribute('aria-label', t('helperState.unsavedLabel'));
  node.hidden = true;
  const title = el('b', 'save-bar-title', '');
  const lead = el('div', 'save-bar-words');
  lead.append(title, el('span', 'muted small', words));
  const note = el('span', 'message');
  note.setAttribute('role', 'status');
  const discard = Object.assign(el('button', 'secondary', t('helperState.discardAll')), {type: 'button'});
  const save = Object.assign(el('button', 'primary', saveLabel), {type: 'button'});
  const actions = el('div', 'save-bar-actions');
  actions.append(note, discard, save);
  node.append(lead, actions);
  host?.append(node);

  // Why (fx, 3 Nov 2026, Windows tester): one card's count() threw (a NodeList has no .map) and every bar action threw with it, so Save all
  // and Discard all went dead and only a reload (drafts lost) recovered. A card that cannot count counts as ONE unsaved change, the bar says so, and its Save still
  // runs through the failure path below (named, kept) while its Discard drops it.
  const broken = new Map(), dropped = new Set();   // dropped: a broken card the person discarded; it counts 0 until its count() works again
  const held = source => {
    try { broken.delete(source); const n = source.count(); dropped.delete(source); return n; } catch (error) {
      if (dropped.has(source)) return 0;
      broken.set(source, error); return 1;
    }
  };
  const pending = () => sources.filter(source => held(source) > 0);
  const count = () => sources.reduce((sum, source) => sum + held(source), 0);
  const tabsWith = list => [...new Set(list.map(source => source.tab).filter(key => key && key in tabs))];
  const where = (source, field = '') => [tabs[source.tab], source.label, field].filter(Boolean).join(' · ');
  const say = (text, tone = '') => { brokenShown = false; note.textContent = text; note.className = `message${tone ? ` ${tone}` : ''}`; };
  function follow() {
    const open = pending(), n = count(), keys = tabsWith(open);
    for (const key of Object.keys(tabs)) tabButton(key)?.classList.toggle('has-drafts', keys.includes(key));
    // Why (#3225, 5 Nov 2026, AI persona tour): the title was rewritten only `if (n)`, so for the 2.5 s "Saved ✓" hold it still read "1 unsaved change in …". The localized title follows the count: empty at 0 (7 Nov 2026, localization).
    title.textContent = n ? keys.length ? t('helperState.scopeCount', {changes: countText(n), scope: scopeText(keys.map(key => tabs[key]))}) : countText(n) : '';
    node.hidden = !n && !holding;
    save.disabled = discard.disabled = !!running || !n;
    if (!broken.size) { if (brokenShown) say(''); return; }
    if (note.textContent && !brokenShown) return;   // a save's own failure line stays; this one only fills a free note
    const [source, error] = [...broken][0];
    say(t('helperState.brokenChanges', {where: where(source), error: error?.message || error}), 'error');
    brokenShown = true;
  }

  // One bad field saves nothing (all drafts stay) and its tab opens on it.
  async function saveDrafts() {
    clearTimeout(holding); holding = null;
    follow(); say(t('helperState.saving'));
    const open = pending();
    const {invalid, failed, saved} = await saveEach(open);
    running = null;
    if (failed.length) {
      const lines = failed.map(({source, result}) => `${where(source, result.field)}: ${result.error || t('helperState.cannotSave')}`);
      say(`${invalid.length ? t('helperState.nothingSaved') : ''}${lines.join(' · ')}${saved ? t(saved === 1 ? 'helperState.otherOneSaved' : 'helperState.otherManySaved') : ''}`, 'error');
      const first = failed[0];
      if (first.source.tab) openTab(first.source.tab);
      first.source.reveal?.(first.result.field);
    } else {
      say(savedWords, 'ok');
      holding = setTimeout(() => { holding = null; say(''); follow(); }, 2500);   // "Saved ✓" a moment, then the bar leaves
    }
    follow();
    return {ok: !failed.length, failed: failed.map(({source, result}) => ({id: source.id, tab: source.tab, field: result.field || '', error: result.error || ''}))};
  }
  // A Save during a save is that same save, with its real answer.
  // Why (14 Dec 2026, owner: "I say yes. And it keeps going in a loop"): a save takes seconds and its drafts count until it ends, so a second ⌘K in that time asked again, and
  // the second "Save" was answered ok at once, before the first had ended: the person left without knowing whether it was saved.
  function saveAll() {
    if (running) return running;
    if (!count()) return Promise.resolve({ok: true, failed: []});
    let done;
    running = new Promise(resolve => { done = resolve; });   // set before the drafts are read: follow() greys the buttons by it
    const started = running;
    saveDrafts().catch(error => { running = null; say(error.message, 'error'); follow(); return {ok: false, failed: []}; }).then(done);
    return started;
  }
  // Leaves once the save in flight is done, to the page asked for last; a refused save keeps the person here and says why in a toast.
  async function leaveSaved(proceed) {
    const first = !onward;
    onward = proceed;
    if (!first) return;
    const {ok} = await saveAll(), go = onward;
    onward = null;
    if (ok) go(); else settingRefused(note.textContent, {target});
  }

  function discardAll({ask = true} = {}) {
    const open = pending(), keys = tabsWith(open);
    if (!open.length) return true;
    if (ask && keys.length > 1 && !globalThis.confirm?.(t('helperState.discardQuestion', {scope: scopeText(keys.map(key => tabs[key]))}))) return false;
    const failed = [];
    for (const source of open) {
      try {
        source.discard();
        if (broken.has(source)) dropped.add(source);   // the person asked for it gone and its discard ran; a new edit of it (changed()) counts again
      } catch (error) { failed.push(`${where(source)}: ${error?.message || error}`); }   // a failed discard keeps the card counted, so the bar and this line stay visible
    }
    say(failed.length ? t('helperState.cannotDiscard', {errors: failed.join(' · ')}) : '', failed.length ? 'error' : '');
    follow();
    return true;
  }

  // nav.js guardLeave(view, bar.leave): true lets the move go; with drafts it asks (Keep editing / Discard all / Save all changes) and calls proceed() after,
  // once the save has ended; asked again meanwhile, it never asks twice.
  let dialog = null;
  function leave(proceed) {
    if (running) { leaveSaved(proceed); return false; }   // already being saved: nothing to ask
    if (!count()) return true;
    if (!dialog) {
      dialog = el('dialog', 'panel-dialog');
      dialog.id = 'unsaved-changes';   // its name in the pop-up counts (popup-events.js)
      const form = el('form');
      form.method = 'dialog';
      const foot = el('div', 'dialog-foot');
      for (const [cls, value, label] of [['ghost', 'keep', t('helperState.keepEditing')], ['secondary', 'discard', t('helperState.discardAll')], ['primary', 'save', saveLabel]]) {
        foot.append(Object.assign(el('button', cls, label), {value}));
      }
      form.append(el('h2', '', t('helperState.saveQuestion')), el('p', 'dialog-lead', ''), foot);
      dialog.append(form);
      document.body.append(dialog);
    }
    dialog.querySelector('.dialog-lead').textContent = t('helperState.leaveDrafts', {changes: title.textContent, area});
    dialog.returnValue = '';
    dialog.onclose = () => {
      if (dialog.returnValue === 'discard' && discardAll({ask: false})) proceed();
      if (dialog.returnValue === 'save') leaveSaved(proceed);
    };
    dialog.showModal?.();
    return false;
  }

  discard.addEventListener('click', () => discardAll());
  save.addEventListener('click', () => saveAll());
  const bar = {
    node, count, changed: follow, saveAll, discardAll, leave,
    // A card's drafts: count() how many it holds now; save() writes them and clears them on success → {ok, error, field}; discard() drops them and redraws
    // the card's read view; validate() (optional) → {ok:false, field, error} before anything is saved; reveal(field) (optional) shows and focuses the field.
    register(source) {
      for (const need of ['id', 'count', 'save', 'discard']) if (!source?.[need]) throw new Error(`save-bar source needs ${need}`);
      sources.push(source);
      follow();
      return {changed: () => { dropped.delete(source); follow(); }};
    },
    unsavedIn: () => tabsWith(pending()),
  };
  bars.add(bar);
  hookUnload();
  return bar;
}
