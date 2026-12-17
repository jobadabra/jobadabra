// The sidebar's progressive pages: Interviews and Reports appear when they have something, a "More" row lists the others with when they unlock, and a one-time tour points at the menu. Rules in renderer/menu-reveal.js and menu-tour.js; guarded by test/unit/renderer/menu-reveal.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {icon} from '../icons.js';
import {$} from './core.js';
import {shared} from './shared.js';
import {lastActivity} from './activity.js';
import {openView} from './nav.js';
import * as reveal from '../menu-reveal.js';
import {ACT_MS, STEP_MS, captureRun, cardSpot, leaves, markSeen, nextPresent, seen, setUp, stopsFor} from '../menu-tour.js';
import {moreGroup} from '../more-group.js';
import {showFindMenu, showSample, showSampleRow} from './tour-sample.js';

let menu = reveal.load(window.localStorage);
let more = null;   // the sidebar's More (renderer/more-group.js; its state is kept under jp.menu.more)
export const isRevealed = name => menu.revealed.includes(name);   // Actions hints "after your first week" until Reports is

// Signals from what the app already holds: an application exists (or an interview is booked), a weekly report was made.
const signals = () => ({
  applied: (shared.allJobs || []).some(job => job.status === 'applied' || job.next_interview),
  weeklyReport: (Array.isArray(lastActivity) ? lastActivity : lastActivity?.runs || []).some(run => run?.kind === 'weekly' && !/fail/i.test(run.status || '')),
});

function drawMore() {
  if (!more) return;   // before initMenu
  const locked = reveal.stillLocked(menu);
  more.draw(locked.length);
  $('nav-more-list').replaceChildren(...locked.map(page => {
    const row = Object.assign(document.createElement('button'), {className: 'nav-locked', type: 'button', title: t('pagesShortReady.m234', {"label": page.label, "when": page.when})});
    const words = Object.assign(document.createElement('span'), {className: 'nav-locked-words'});
    words.append(page.label, Object.assign(document.createElement('small'), {textContent: page.when}));
    row.append(icon(page.icon), words);
    row.dataset.locked = page.name;
    row.addEventListener('click', () => openView(page.view));   // the page opens (and joins the menu); its own empty state explains it
    return row;
  }));
}

export function refreshMenu(opened = null) {
  menu = reveal.nextState(menu, signals(), opened);
  reveal.save(window.localStorage, menu);
  for (const name of Object.keys(reveal.PROGRESSIVE)) {
    const {shown, dot} = reveal.looks(menu, name);
    $(`nav-${name}`).hidden = !shown;
    $(`nav-${name}`).querySelector('.nav-dot').hidden = !dot;
  }
  drawMore();
}

// The tour: a small card by each stop (menu-tour.js STOPS), moving on by itself every few seconds; Skip (or Esc) ends it, and it is never shown again.
/** Shows the first-launch tour once: nothing when it was already seen, in a picture run, or before the app itself is on screen. */
export function tour() {
  if (seen(window.localStorage) || captureRun(window.location.search) || $('app').hidden) return;
  if (document.querySelector('.view:not([hidden])')?.dataset.view !== 'focus' || !$('job-drawer-layer').hidden) return;   // already working somewhere: the tour waits for the next launch
  void Promise.resolve(window.pilot.discovery?.({ask: 'take'})).catch(() => {});   // the day's one unasked thing (popup-slot.js)
  showTour();
}
/** Where a stop puts the card beside its target (menu-tour.js cardSpot): each placement a stop names, false otherwise. */
const placement = stop => Object.fromEntries(['under', 'inside', 'beside', 'before', 'after'].map(how => [how, !!stop[how]]));
/** The tour card's button: Next, then Done on the menu tour's last stop and "Got it" on a mini-tour's (owner via 27, 17 Dec 2026). */
const nextLabel = (last, mini) => (!last ? t('pagesCommon.next') : mini ? t('pagesProfile.gotIt') : t('pagesCommon.done'));
/** Draws the tour now, whether it was seen or not (the picture tool and tests call it through __jp). With `own` stops it is a mini-tour of the page on screen (pages/mini-tours.js): `ended(answer)` hears 'opened' (Done pressed on the last stop) or 'not-now' (Skip, Esc); nothing when the person went on working or the stops ran out by themselves: nobody may have looked. */
export function showTour({own = null, ended = null} = {}) {
  const present = selector => { const node = document.querySelector(selector); return !!node && !node.closest('[hidden]') && node.offsetParent !== null; };
  const stops = own ? own.filter(stop => present(stop.target)) : stopsFor(present, setUp({state: shared.state}));
  if (!stops.length) return;
  const card = document.createElement('div');
  card.className = 'menu-tour'; card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', t('pagesStrategy.menuTour'));
  const title = document.createElement('b'), text = document.createElement('span'), count = document.createElement('small');
  const next = Object.assign(document.createElement('button'), {className: 'primary', textContent: t('pagesCommon.next')});
  const skip = Object.assign(document.createElement('button'), {className: 'link', textContent: t('pagesCommon.skip')});
  const row = document.createElement('div'); row.className = 'menu-tour-row'; row.append(count, skip, next);
  card.append(title, text, row);
  document.body.append(card);
  const page = () => ({view: document.querySelector('.view:not([hidden])')?.dataset.view || 'focus', section: document.querySelector('[data-settings-page]:not([hidden])')?.dataset.settingsPage || ''});
  const home = page();   // where the person was: every stop without a page of its own shows there, and the tour ends there
  const goTo = ({view, section = ''}) => { const here = page(); if (here.view !== view || (view === 'settings' && here.section !== section)) openView(view, {section: view === 'settings' ? section : ''}); };
  let at = -1, timer = null, relight = null, dropSample = null, lit = [];
  const unlight = () => { clearInterval(relight); for (const node of lit) { node.classList.remove('menu-tour-lit'); } lit = []; };
  const light = stop => {
    const now = [stop.target, stop.also].map(selector => selector && document.querySelector(selector)).filter(Boolean);
    if (now.length === lit.length && now.every((node, n) => node === lit[n])) return;
    unlight();
    lit = now;
    for (const node of lit) node.classList.add('menu-tour-lit');
    if (stop.section || own) relight = setInterval(() => light(stop), 250);   // Settings draws its cards again when a live check answers: the new card is lit too; so does a job's panel as its parts arrive
  };
  const clear = () => { unlight(); dropSample?.(); dropSample = null; };
  const end = ({stay = false, answer = ''} = {}) => { clearTimeout(timer); at = stops.length; clear(); card.remove(); for (const type of ['pointerdown', 'keydown']) document.removeEventListener(type, onInput, true); if (own) { if (answer) ended?.(answer); return; } markSeen(window.localStorage); if (!stay) goTo(home); };
  const onInput = event => { const how = leaves({type: event.type, key: event.key, inCard: card.contains(event.target)}); if (!how) return; if (own && how === 'home') event.preventDefault(); end({stay: how === 'stay', answer: how === 'home' ? 'not-now' : ''}); };   // Esc ends a mini-tour, and leaves the job's panel under it open
  let left = home.view;   // the page this tour last showed: another one means the app or the person moved on, so the tour ends there
  const go = async ({pressed = false} = {}) => {
    clearTimeout(timer);
    if (page().view !== left) return end({stay: true});
    clear();
    at = nextPresent(stops, at + 1, present);
    if (at >= stops.length) return end({answer: pressed ? 'opened' : ''});
    const stop = stops[at];
    goTo(stop.view ? stop : home);
    left = page().view;
    if (stop.sample) dropSample = stop.sample === 'row' ? showSampleRow($('jobs-split')) : stop.sample === 'find' ? showFindMenu($('find-more')) : showSample($('job-drawer-layer'), $('job-panel'));
    if (stop.view) {
      await new Promise(resolve => setTimeout(resolve, 80));   // the page draws its cards first
      if (stops[at] !== stop) return undefined;   // skipped, or moved on, meanwhile
      if (!present(stop.target)) return go();
      if (stop.sample !== 'panel') document.querySelector(stop.target).scrollIntoView({block: 'nearest'});
    }
    const target = document.querySelector(stop.target), rect = target.getBoundingClientRect();
    title.textContent = stop.title; text.textContent = stop.text; count.textContent = t('pagesCounts.menuStep', {current: at + 1, total: stops.length});
    next.textContent = nextLabel(at === stops.length - 1, !!own);
    const sidebar = target.closest('.sidebar') || document.querySelector('.sidebar');
    const spot = cardSpot({rect, sidebarRight: sidebar.getBoundingClientRect().right, cardWidth: card.offsetWidth, cardHeight: card.offsetHeight, viewport: {width: window.innerWidth, height: window.innerHeight}, ...placement(stop)});
    card.style.top = `${spot.top}px`;
    card.style.left = `${spot.left}px`;   // beside the menu, not beside a narrow button inside it (Send feedback)
    light(stop);
    timer = setTimeout(go, stop.view || own ? ACT_MS : STEP_MS);
    return undefined;
  };
  next.addEventListener('click', () => go({pressed: true}));
  skip.addEventListener('click', () => end({answer: 'not-now'}));
  for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, onInput, true);
  go();
}

export function initMenu() {
  document.addEventListener('menu:refresh', () => refreshMenu());
  window.addEventListener('activity-updated', () => refreshMenu());   // a weekly report was made
  more = moreGroup({root: $('nav-more'), head: $('nav-more-head'), list: $('nav-more-list'), title: $('nav-more-title'), key: 'jp.menu.more'});
  refreshMenu();
  setTimeout(tour, 2500);   // after the first screen has settled
}
