// Reading a job list in the person's Chrome (owner, 7 Oct 2026): for a site the Jobadabra app cannot read by itself (it refuses automated visitors,
// or a portal with no API: LinkedIn, Indeed, Glassdoor), the app opens it in their own Chrome with a read mark (#jp-read, lib/visits.js) and the
// extension reads it by itself (the popup's own Read buttons were removed on 16 Oct 2026: no control on a tab the app does not manage). It
// reads the page they see, sends it to the app, goes to the next page of the same list, and stops after MAX_PAGES, when a page brings nothing
// new, or at any login wall or "are you human" check (the person deals with it, then clicks again). It never logs in, never solves a check,
// never hides that it is a script, and waits between pages. Filtering is the app's: every job read goes through the same filters and scores.
import {readWords,renderRead,setReadReason,readStateReason,readFilters,readProtocolState,readFilterSummary,readNoCards,readAIWay,readBlockedReason,readEmptyReason,readFailureReason,applyReadReason} from './read-display.js';
import {displayText} from './display-cache.js';
import {api, settings} from './flow.js';
import {ALL_SITES, openAllowPage} from './site-allow.js';
import {closeConsentEverywhere} from './consent.js';
import {anotherWorks} from './one-copy.js';
import {mayAct} from './stop-state.js';
import {moveTab} from './tabs.js';
import {noteMove} from './own-moves.js';

// Canonical diagnostic stays in its existing owner; display builders receive it without changing the protocol words.
const NO_CARDS_AI = ", none of them jobs by Claude's reading";
export const MAX_PAGES = 20;
const PAUSE_MS = [1800, 3200];   // between pages, like a person reading: not to look like one, to be gentle with the site

import {extractPage, pageOutline, cardsByRecipe, nextByRecipe, closeConsent, pageBanner, collectControls, jobFrame, collectWays, applyFilters, goNext, plausible, addressByPress, linklessCards} from './visit-page.js';
export {extractPage, pageOutline, cardsByRecipe, nextByRecipe, closeConsent, pageBanner, collectControls, jobFrame, collectWays, applyFilters, goNext, plausible, addressByPress, linklessCards};
// (the functions that run inside the page are in visit-page.js; the visit itself is here)


const wait = ms => new Promise(done => setTimeout(done, ms));
const pause = () => wait(PAUSE_MS[0] + Math.random() * (PAUSE_MS[1] - PAUSE_MS[0]));
const badge = (tabId, text, title) => {
  chrome.action.setBadgeText({tabId, text}).catch(() => {});   // the tab may already be closed
  if (title) chrome.action.setTitle({tabId, title}).catch(() => {});
};
const run = async (tabId, func, args = [], injectImmediately = false) => (await chrome.scripting.executeScript({target: {tabId}, func, args, injectImmediately}))[0]?.result;
// Template code where an address should be (DHL, 7 Oct 2026: careers.dhl.com/global/${getUrl(linkEle,): never a place to go.
const TEMPLATE = /\$\{|\{\{|%7B/i;
// B of #3710 (owner, 12 Nov 2026: "A first, then B"): cards with no link and no id are pressed one by one, each press like a person's (a gap of 0.5-0.75 s), within this budget a page.
const PRESS = {budgetMs: 20000, gapMs: 500};
/** A page's cards: the ones read with an address, plus the pressable ones given the address the page shows when each is pressed (extension/visit-page.js addressByPress). */
/** A page as the extension sees it (extractPage); when its links give no list, plus the cards drawn with no link (linklessCards, #3710). */
async function readPage(tabId, readOnly = false) {
  const seen = await run(tabId, extractPage, [readOnly], readOnly);
  if (!seen || seen.login || (seen.challenge && !seen.checkLines)) return seen;
  const loose = seen.cards.length < 3 && await run(tabId, linklessCards, [], readOnly).catch(() => null);
  const page = loose ? {...seen, cards: [...seen.cards, ...loose.cards], pressCards: loose.pressCards} : seen;
  if (!seen.checkLines) return page;
  return {...page, challenge: seen.checkLines.some(line => !page.cards.some(card => card.title === line))};
}
// Why (#3710): the first list may arrive in batches, replacing earlier rows. Keep each address once and allow
// two quiet seconds after the last new address, within the same deadline. A redirect starts a fresh list.
function initialList() {
  const cards = new Map();
  let url, changed, stopped = 'the page could not be read';
  return {
    observe(seen) {
      if (!seen) return false;
      stopped = seen.blank ? 'the page stayed blank' : 'no readable job cards appeared';
      if (seen.url !== url) { cards.clear(); url = seen.url; }
      const before = cards.size;
      for (const card of seen.cards) cards.set(card.url, card);
      if (cards.size !== before) changed = Date.now();
      return cards.size && Date.now() - changed >= 2000;
    },
    snapshot: () => cards.size ? {url, cards: [...cards.values()]} : null,
    reason: () => stopped,
  };
}
// Why (#3710): a signed-in list can draw before load or long after it. Only observe the same tab until its cards have
// addresses. Never reload, press a card or pager, dismiss consent, type, or send the signed-in document to the app.
async function readOnlyList(tabId, ticket) {
  const deadline = Date.now() + SITE_MS, config = await settings(), list = initialList();
  const empty = {jobs: 0, pages: 0, added: 0};
  let nextReport = 0;
  while (Date.now() < deadline && mayAct() && !started.get(tabId)) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) return {...empty, stopped: 'the tab was closed'};
    // A redirect can replace the document between the two injections. The next observation belongs to the same ticket.
    const seen = await readPage(tabId, true).catch(() => null);
    if (started.get(tabId)) break;
    if (seen?.login || seen?.challenge) return {...empty, blocked: seen.login ? 'login' : 'check', stopped: readBlockedReason(seen.login).raw};
    if (list.observe(seen)) break;
    if (Date.now() >= nextReport) {
      await api(config, '/extension/visit-state', {method: 'POST', body: JSON.stringify({ticket, words: 'waiting for readable job cards'})});
      nextReport = Date.now() + 10000;
    }
    await wait(Math.min(500, Math.max(0, deadline - Date.now())));
  }
  const page = list.snapshot();
  if (page && mayAct() && !started.get(tabId)) return deliverList(config, tabId, ticket, page);
  return {...empty, stopped: list.reason()};
}

async function deliverList(config, tabId, ticket, seen) {
  const page = {session: `${tabId}-${ticket}`, ticket, url: seen.url.split('#')[0], cards: seen.cards, html: ''};
  const answer = await api(config, '/extension/visit-read', {method: 'POST', body: JSON.stringify(page)});
  if (!answer?.ok || !answer.jobs) return {jobs: 0, pages: 0, added: 0, stopped: 'the app could not read the job cards'};
  return {pages: 1, jobs: answer.jobs, added: answer.added, stopped: 'read the visible list'};
}

async function withPressed(tabId, seen, say = () => {}) {
  if (!seen?.pressCards?.length) return seen?.cards || [];
  const pressed = await run(tabId, addressByPress, [{keys: seen.pressCards.map(card => card.key), ...PRESS}]).catch(() => null);
  // Why (Gitar on #3866): how many presses placed a card is said in the site's row, so a page whose cards never get an address is not a silent 0.
  await say(readWords(`pressing the cards gave ${Object.keys(pressed?.addresses || {}).length} of ${seen.pressCards.length} an address`, 'read.pressed',
    {placed: Object.keys(pressed?.addresses || {}).length, cards: seen.pressCards.length}));
  if (pressed?.left) { await moveTab(tabId, seen.url); await waitForPage(tabId).catch(() => {}); }   // a press that opened another page: back to the list
  const addresses = pressed?.addresses || {};
  return [...seen.cards, ...seen.pressCards.filter(card => addresses[card.key]).map(({title, lines, key}) => ({title, url: addresses[key], lines}))];
}
export const FILTER_ROUNDS = 3;
export const UNBLOCK_TRIES = 2;   // a page with no job list: at most this many times Claude picks a way on, then the site says why it stopped   // filter panels open more filters: look again, at most this often

// Claude chooses the page's filters for this person's search (through the app), the steps are applied with a pause between rounds.
async function setFilters(tabId, config, state) {
  const tried = new Set();   // control|value: a step already taken is never taken again (8 Oct 2026: "geneva" typed into Decathlon's box three rounds running)
  for (let round = 0; round < FILTER_ROUNDS; round++) {
    const controls = await run(tabId, collectControls);
    if (!controls?.length) break;
    const tab = await chrome.tabs.get(tabId);
    const plan = await api(config, '/extension/visit-filters', {method: 'POST', body: JSON.stringify({url: tab.url, title: tab.title, controls, ticket: state.ticket})}).catch(error => ({ok: false, error: error.message}));
    if (!plan?.ok) { state.note = plan?.error || 'filters not set'; state.noteDisplay=plan?.error ? null : readWords(state.note,'read.filtersNotSet'); break; }   // said in the popup; the page is read as it is
    const fresh = (plan.steps || []).filter(step => !tried.has(`${step.label}|${step.value}`));
    if (!fresh.length) break;
    for (const step of fresh) tried.add(`${step.label}|${step.value}`);
    plan.steps = fresh;
    const done = await run(tabId, applyFilters, [plan.steps]);
    // The place the list is now filtered to (the engine keeps only place steps, src/ai/visit_filters.py): a picked suggestion, a chosen option,
    // a clicked choice, a search typed and sent; never a suggest box's text that matched nothing. Jobs on its cards with no place of their own
    // are in that place (src/sources/visits.py read).
    for (const [step, result] of plan.steps.map((step, i) => [step, done?.[i]])) {
      if (result?.ok && (!result.suggests || result.picked)) state.place = String(result.picked || step.value || step.label || '').slice(0, 80);
    }
    // Said in the site's row (and so the run log): whether a suggest box's place was really picked, or only typed and so filtered nothing.
    state.filters.push(...plan.steps.map((step, i) => [step, done?.[i]]).filter(([, result]) => result?.ok).map(([step, result]) => `${step.label}${step.value ? `: ${step.value}` : ''}`
      + (result.suggests ? (result.picked ? ` (picked "${result.picked}")` : ' (typed, but no suggestion matched: not filtered)') : '')));
    state.filterDisplay ||= [];
    state.filterDisplay.push(...plan.steps.map((step,i)=>[step,done?.[i]]).filter(([,result])=>result?.ok).map(([step,result])=>readWords(`${step.label}${step.value ? `: ${step.value}` : ''}`,'read.filterItem',{label:step.label,value:step.value ? `: ${step.value}` : '',detail:result.suggests ? (result.picked ? readWords('','read.picked',{picked:result.picked}) : readWords('','read.notFiltered')) : ''})));
    badge(tabId, 'F', displayText('visit.filters',{filters:readFilters(state,displayText)}));
    await chrome.storage.session.set({[`visit:${tabId}`]: {...state, at: Date.now()}});
    await pause();
    await waitForPage(tabId).catch(() => {});
  }
}

// The whole visit, from the person's click: pages read, jobs the app kept, and why it stopped. Progress on the toolbar icon and in session
// storage (the popup shows it while open).
export async function readSite(tabId, {pages = MAX_PAGES, filter = false, ticket = ''} = {}) {
  // Chrome stops an extension's worker that looks idle (7 Oct 2026: two reads died right after Claude's filter answer, the app waited on
  // nothing): a light call every 20 s while reading keeps it awake, and each page tells the app it is still alive.
  const awake = setInterval(() => chrome.runtime.getPlatformInfo().catch(() => {}), 20000);
  try { return await readSiteAwake(tabId, {pages, filter, ticket}); } finally { clearInterval(awake); }
}

// A site the app opened gets one minute of reading (owner, 7 Oct 2026: "a timeout of 30-60 s per website"); the jobs read by then are kept.
export const SITE_MS = 60 * 1000;
// What this tab is doing, in the same words twice: the banner on the page, and the app's row for the site (Recent activity, a tab the app opened).
export async function tellStep(tabId, config, ticket, words, runIn = run, send = api) {
  await runIn(tabId, pageBanner, [words ? `Jobadabra: ${renderRead(words,displayText)}` : '']).catch(() => {});
  if (ticket && words) await send(config, '/extension/visit-state', {method: 'POST', body: JSON.stringify({ticket, words:typeof words==='object' ? words.raw : words})}).catch(() => {});
}
async function readSiteAwake(tabId, {pages, filter, ticket = ''}) {
  const deadline = ticket ? Date.now() + SITE_MS : Infinity;
  let thought = 0;   // Claude's time (job list, filters, learning the page): not counted against the minute, as in the app
  const thinking = async work => { const began = Date.now(); try { return await work(); } finally { thought += Date.now() - began; } };
  const consent = async () => {   // a cookie banner in the way: closed, and said
    const pressed = await closeConsentEverywhere(tabId);
    if (pressed) { state.consent = pressed; await tellStep(tabId, config, ticket, readWords(`closed the cookie banner ("${pressed.slice(0, 40)}")`,'read.cookie',{button:pressed.slice(0,40)})); await wait(800); }
  };
  const session = `${tabId}-${Date.now()}`;
  const config = await settings();
  const state = {pages: 0, jobs: 0, added: 0, name: '', stopped: '', filters: [], learned: false, ticket};
  const say = () => chrome.storage.session.set({[`visit:${tabId}`]: {...state, at: Date.now()}});
  try {
    // Not a job list (a home page, an "about" page): go to the site's job list first, as a person would, then filter and read there.
    await consent();
    let first = await readPage(tabId).catch(() => null);
    if (first?.blank) {   // a page that draws nothing: a few seconds more, then loaded once again, then said and stopped (not skipped as silent)
      await tellStep(tabId, config, ticket, readWords('the page is still blank: waiting a few seconds…','read.blank'));
      await wait(5000);
      first = await readPage(tabId).catch(() => null);
      if (first?.blank) {
        await tellStep(tabId, config, ticket, readWords('still blank: loading it again…','read.reload'));
        noteMove(tabId); await chrome.tabs.reload(tabId);
        await waitForPage(tabId).catch(() => {});
        await wait(3000);
        first = await readPage(tabId).catch(() => null);
      }
      if (first?.blank) throw Object.assign(new Error('the page stayed blank, even loaded again: open it yourself once (it may want you to sign in), then Open again'),{displayKey:'read.stayedBlank'});
    }
    // A sign-in or a check first: nothing is filtered, typed or read here (a filter step types into the page's boxes). Said, so the person deals with it.
    if (first?.login || first?.challenge) {
      state.blocked = first.login ? 'login' : 'check';
      applyReadReason(state,readBlockedReason(first.login));
      pages = 0;   // the read loop below has nothing to do
    }
    if (first && !first.login && !first.challenge && !plausible([...first.cards, ...(first.pressCards || [])])) {
      await tellStep(tabId, config, ticket, readWords('looking for this site\'s job list…','read.find'));
      const found = await thinking(() => api(config, '/extension/visit-jobpage', {method: 'POST', body: JSON.stringify({url: first.url, html: first.html, ticket})}).catch(() => null));
      if (found?.url && found.url.split('#')[0] !== first.url.split('#')[0]) {
        state.jobpage = found.url;
        await tellStep(tabId, config, ticket, readWords(`going to its job list: ${found.url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60)}`,'read.goList',{url:found.url.replace(/^https?:\/\/(www\.)?/, '').slice(0,60)}));
        await moveTab(tabId, found.url);
        await pause();
        await waitForPage(tabId).catch(() => {});
        await consent();
      }
    }
    if (filter && !state.blocked) {
      await tellStep(tabId, config, ticket, readWords('AI is choosing the filters for your search…','read.filters'));
      await thinking(() => setFilters(tabId, config, state).catch(() => { /* filters are a help: the page is read as it is */ }));
      await tellStep(tabId, config, ticket, readFilterSummary(state,displayText));
    }
    // How to read this site: its saved recipe (no AI), else the quick guess, else Claude from the page's outline (once per visit).
    const start = (await chrome.tabs.get(tabId)).url;
    let recipe = (await api(config, '/extension/visit-recipe', {method: 'POST', body: JSON.stringify({url: start})}).catch(() => null))?.recipe || null;
    let asked = false, unstuck = 0;
    // This site's own job list, by its learned layout, showing no jobs (a list filtered to your places that has none): no way on to look for,
    // and not a wrong job page (7 Oct 2026: Claude looked for "a way to the jobs" on an empty brand page, one AI call each).
    let knownList = false;
    let framed = false;   // a job list inside a frame was looked for (once a visit)
    const learn = async () => {
      asked = true;
      await tellStep(tabId, config, ticket, readWords('AI is learning how to read this site (once)…','read.learn'));
      const outline = await run(tabId, pageOutline);
      const answer = await thinking(() => api(config, '/extension/visit-understand', {method: 'POST', body: JSON.stringify({...outline, ticket})}).catch(() => null));
      if (answer?.recipe) { recipe = answer.recipe; state.learned = true; }
      return !!answer?.recipe;
    };
    let away = 0;   // pages in a row with no job in your places
    for (let page = 0; page < pages; page++) {
      if (Date.now() - thought > deadline) { setReadReason(state,`${SITE_MS / 1000} s are up after ${state.pages} page${state.pages === 1 ? '' : 's'}: the rest of the list was not read`,'read.deadline',{seconds:SITE_MS/1000,pages:readWords('','pages',{count:state.pages})}); break; }
      await tellStep(tabId, config, ticket, readWords(`reading page ${page + 1}…`,'read.page',{page:page+1}));
      const seen = await readPage(tabId);
      if (!seen) { setReadReason(state,'the page could not be read','read.unread'); break; }
      if (seen.login || seen.challenge) { state.blocked = seen.login ? 'login' : 'check'; applyReadReason(state,readBlockedReason(seen.login)); break; }
      let cards = recipe ? await run(tabId, cardsByRecipe, [recipe]) : await withPressed(tabId, seen, words => tellStep(tabId, config, ticket, words));
      if (recipe && !cards.length && page === 0) {
        if (plausible(seen.cards)) {   // the quick guess reads a list the recipe misses: it no longer fits this site, forgotten and read afresh
          await api(config, '/extension/visit-recipe', {method: 'POST', body: JSON.stringify({url: seen.url, forget: true})}).catch(() => {});
          recipe = null;
          cards = seen.cards;
        } else {   // no list by either: maybe this page has no jobs (a brand filtered to your place). Kept, and not learned again for it, until
          // it misses twice in a row (7 Oct 2026: Richemont's layout was forgotten on one brand and learned again on the next, the same).
          const kept = await api(config, '/extension/visit-recipe', {method: 'POST', body: JSON.stringify({url: seen.url, missed: true})}).catch(() => null);
          if (kept?.forgot) { recipe = null; cards = seen.cards; } else { asked = true; knownList = true; }
        }
      }
      if (!recipe && !plausible(cards) && !asked && await learn()) cards = await run(tabId, cardsByRecipe, [recipe]);
      if (!cards?.length && page === 0 && !framed) {   // the list drawn by another site inside this page (Manor's by live.solique.ch): opened itself
        framed = true;
        const frame = await run(tabId, jobFrame).catch(() => '');
        if (frame) {
          await tellStep(tabId, config, ticket, readWords(`its job list is in a frame from ${new URL(frame).host}: opening it`,'read.frame',{host:new URL(frame).host}));
          await moveTab(tabId, frame);
          await pause();
          await waitForPage(tabId).catch(() => {});
          await consent();
          if (filter) {   // the filters set before were the outer page's: this list has its own (Manor's, in live.solique.ch)
            await tellStep(tabId, config, ticket, readWords('AI is choosing the filters for your search…','read.filters'));
            await thinking(() => setFilters(tabId, config, state).catch(() => {}));
          }
          recipe = null; asked = false;
          page -= 1;
          continue;
        }
      }
      if (!cards?.length && page === 0 && unstuck < UNBLOCK_TRIES && !knownList) {   // no jobs here yet: Claude picks a way to them (owner: "ask Claude how to get unblocked")
        unstuck += 1;
        await tellStep(tabId, config, ticket, readWords('no jobs on this page yet: AI is looking for the way to them…','read.findJobs'));
        const page0 = await run(tabId, collectWays).catch(() => null);
        const way = page0 && await thinking(() => api(config, '/extension/visit-unblock', {method: 'POST', body: JSON.stringify({...page0, ticket})}).catch(() => null));
        if (way?.needs_person) { setReadReason(state,`the site needs you: ${way.needs_person}`,'read.needsPerson',{reason:way.needs_person}); break; }
        if (way?.steps?.length) {
          for (const step of way.steps) {
            if (step.action === 'open') { if (/^https:\/\//.test(step.href || '') && !TEMPLATE.test(step.href)) await moveTab(tabId, step.href); }
            else await run(tabId, applyFilters, [[step]]).catch(() => null);
          }
          await tellStep(tabId, config, ticket, readAIWay(way.why));
          await pause();
          await waitForPage(tabId).catch(() => {});
          await consent();
          recipe = null; asked = false;
          page -= 1;   // the same page number again, on what the steps showed
          continue;
        }
      }
      if (!cards?.length) {   // why nothing was read, said in the site's row: what the page showed, so "0 jobs" is never a mystery
        const banner = await closeConsentEverywhere(tabId);
        if (banner) state.consent = banner;
        await tellStep(tabId, config, ticket, readNoCards({knownList,seen,asked,banner,aiDiagnostic:NO_CARDS_AI}));
      }
      const answer = await api(config, '/extension/visit-read', {method: 'POST', body: JSON.stringify({session, ticket: state.ticket, url: seen.url, title: seen.title, html: seen.html, cards, knownList, place: state.place || ''})});
      if (!answer?.ok) { setReadReason(state,answer?.error || 'the app did not take the page',answer?.error ? null : 'read.notTaken'); break; }
      Object.assign(state, {pages: page + 1, jobs: answer.jobs, added: state.added + (answer.added || 0), name: answer.name});
      badge(tabId, String(state.pages), displayText('visit.reading',{name:answer.name,page:state.pages,jobs:displayText('jobs',{count:answer.jobs})}));
      await say();
      if (page > 0 && !answer.added) { setReadReason(state,'no new jobs on this page: the end of the list','read.end'); break; }
      // Two pages in a row whose jobs are all elsewhere (their places say so): the rest of a worldwide list is elsewhere too (7 Oct 2026: Chanel,
      // 9 pages and 180 jobs worldwide, 0 in Geneva). A page whose cards show no place never counts.
      away = answer.placed > 0 && answer.in_places === 0 ? away + 1 : 0;
      if (away >= 2) { setReadReason(state,'two pages in a row with no job in your places: the rest of this list is elsewhere','read.elsewhere'); break; }
      let how = recipe ? await run(tabId, nextByRecipe, [recipe]) : await run(tabId, goNext);
      if (how === 'none' && !recipe && !asked && await learn() && recipe.next !== 'none') how = await run(tabId, nextByRecipe, [recipe]);
      if (how === 'none') { setReadReason(state,'no next page','read.noNext'); break; }
      await tellStep(tabId, config, ticket, how === 'scroll' ? readWords('scrolling for more jobs…','read.scroll') : readWords(`going to page ${page + 2}…`,'read.goPage',{page:page+2}));
      await pause();
      if (how !== 'scroll') await waitForPage(tabId);
    }
    if (!state.stopped) setReadReason(state,`${pages} pages read: the most at once`,'read.limit',{pages:readWords('','pages',{count:pages})});
    // Nothing read at all: not "the end of the list" (there was none), said as what it is (owner's run, 7 Oct 2026).
    // A list that has none in your places today is read, not failed (owner, 8 Oct 2026: Jaeger-LeCoultre's Geneva list was a red ✗ with "Read with Claude").
    if (!state.jobs && /end of the list|no next page/.test(state.stopped) && (knownList || state.place)) state.empty = true;
    if (!state.jobs && /end of the list|no next page/.test(state.stopped)) {
      applyReadReason(state,readEmptyReason(state,knownList,displayText));
    }
  } catch (error) {
    applyReadReason(state,readFailureReason(error));
  }
  await run(tabId, pageBanner, ['']).catch(() => {});
  badge(tabId, state.jobs ? '✓' : '!', displayText('visit.done',{jobs:displayText('jobs',{count:state.jobs}),name:state.name || displayText('visit.thisSite'),reason:readStateReason(state,displayText)}));
  await say();
  return state;
}

// A page that changed by navigation or by script: wait until it says complete, at most 8 s, then a moment for its list to draw.
async function waitForPage(tabId) {
  for (let waited = 0; waited < 8000; waited += 400) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) throw new Error('the tab was closed');
    if (tab.status === 'complete' && waited >= 800) break;
    await wait(400);
  }
  await wait(900);
}

// Runs inside the page: a job posting's main text (the page's <main> or <article>, else its body), or why it cannot be read: a sign-in page
// (a sign-in address, or a password box on a short page) or a bot check. Text only, never the page's markup.
export function postingText() {
  const CHALLENGE = /just a moment|attention required|verify you are human|captcha|are you a robot|unusual activity|security check/i;
  const body = (document.body?.innerText || '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  const main = [...document.querySelectorAll('main, article, [role=main]')].map(node => node.innerText.trim()).sort((a, b) => b.length - a.length)[0] || '';
  const text = (main.length >= 200 ? main : body).replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 20000);
  const login = /\/(login|signin|sign-in|authwall|checkpoint|uas\/login)\b/i.test(location.pathname) || (!!document.querySelector('input[type=password]') && body.length < 1500);
  const check = !login && CHALLENGE.test(body.slice(0, 2000)) && body.length < 3000;
  return {url: location.href.split('#')[0], title: document.title.slice(0, 300), text: login || check ? '' : text, blocked: login ? 'login' : check ? 'check' : ''};
}
async function readPosting(tabId, ticket) {
  const config = await settings();
  await tellStep(tabId, config, ticket, readWords('reading the posting…','read.posting'));
  await waitForPage(tabId).catch(() => {});
  await closeConsentEverywhere(tabId);
  let page = await run(tabId, postingText);
  if (page && !page.blocked && page.text.length < 200) { await wait(3000); page = await run(tabId, postingText) || page; }   // drawn late by its scripts
  if (!page) throw new Error('the page could not be read');
  const answer = await api(config, '/extension/posting', {method: 'POST', body: JSON.stringify({ticket, ...page})}).catch(() => null);
  await tellStep(tabId, config, ticket, page.blocked ? readWords(`the posting is behind a ${page.blocked === 'login' ? 'sign-in' : 'check'}: open it yourself`,page.blocked === 'login' ? 'read.postLogin' : 'read.postCheck')
    : answer?.saved ? readWords('the posting\'s text was saved','read.saved') : readWords('too little text on this page to be a posting','read.tooShort'));
}

// Tabs the app opened for "Read sites only you can open" (Actions): marked #jp-read (or #jp-read-filter), read by themselves once the person
// has allowed the extension on the sites the app opens (Chrome's own prompt, once, from the popup). Each reports to the app and closes, so the
// app can open the next. Only marked tabs: any other page still needs the person's click.
export const MARKS = {'#jp-read': false, '#jp-read-filter': true};
// A tab the app opened to read one job posting (#jp-posting-<ticket>): a job whose text the engine could not fetch (a sign-in site, a site that
// refuses it, a page drawn by scripts). Its main text is sent once; nothing is clicked, filled or followed.
export const POSTING_MARK = /#jp-posting-([a-z0-9]{4,16})$/;
// A mark may carry the app's id for the tab (#jp-read-filter-a1b2c3): reported back, so a site that redirects (www.glassdoor.com to
// de.glassdoor.ch, 7 Oct 2026) is still matched to the run that opened it.
export const MARK = /#(jp-read(-filter)?|jp-board)(?:-([a-z0-9]{4,16}))?$/;
// A board the person asked the app to open ("Read this board", #jp-board-<ticket>): nothing is read until they press Read in the popup (startBoard), so they can
// sign in first, in their own Chrome, themselves. The extension never types a password and never passes a login wall.
export {ALL_SITES};   // site-allow.js: as declared in manifest.json; asking or checking more is always refused
const started = new Map();   // tab -> terminal navigation error, if one arrives during a read
// Sites this worker is reading now: an update of the extension waits for them (a reload ends every reading; 7 Oct 2026: two runs lost their sites).
export const readingNow = () => started.size;
export async function autoRead(tabId, url, {board = false} = {}) {
  const posting = POSTING_MARK.exec(String(url));
  const found = posting || MARK.exec(String(url));
  if (!found || found[1] === 'jp-board' || started.has(tabId) || !mayAct()) return;   // stopped by the person: no read starts (stop.js); the next load of the tab asks again
  started.set(tabId, null);   // at once: the page-ready and page-complete events can both arrive while the next line waits
  if (await anotherWorks()) { started.delete(tabId); return; }   // the other Jobadabra extension reads it (one-copy.js)
  const mark = found[0], filter = !posting && !!found[2], ticket = (posting ? found[1] : found[3]) || '';
  if (!(await chrome.permissions.contains(ALL_SITES))) {
    started.delete(tabId);   // waiting for Allow: the next load of this tab tries again
    // Waiting on the person (owner, 7 Oct 2026: "if there is an action from my side and it's blocking, show it"): the extension's own
    // page with the Allow button opens beside the site (once), and the app is told, so its banner says "waiting for you", not "reading".
    await chrome.storage.session.set({[`waiting:${tabId}`]: url});
    badge(tabId, '!', displayText('visit.waitAllow'));
    await openAllowPage();   // site-allow.js: the same page an apply tab waits on
    await api(await settings(), '/extension/visit-waiting', {method: 'POST', body: JSON.stringify({url: url.slice(0, -mark.length), ticket, why: 'allow'})}).catch(() => {});
    return;
  }
  const start = url.slice(0, -mark.length);
  if (posting) {   // one job posting whose text only a browser can read ("Jobs we couldn't read"): its text goes to the app, nothing else
    await readPosting(tabId, ticket).catch(() => {});
  } else {
    const {backgroundReadsOnly} = await chrome.storage.local.get('backgroundReadsOnly');
    const state = backgroundReadsOnly ? await readOnlyList(tabId, ticket).catch(() => ({stopped: 'the read could not reach the app', jobs: 0, pages: 0}))
      : await readSite(tabId, {filter, ticket}).catch(error => ({stopped: error.message, jobs: 0, pages: 0}));
    if (backgroundReadsOnly && !state.jobs) Object.assign(state, started.get(tabId));
    if (board && state.blocked) {   // a sign-in or a check on a board: the tab stays, the person deals with it and presses Read again
      started.delete(tabId);
      const words = `Sign in to ${new URL(start).hostname.replace(/^www\./, '')} in this tab, then press Read`;
      await tellStep(tabId, await settings(), ticket, state.blocked === 'login' ? readWords(words,'read.signIn',{host:new URL(start).hostname.replace(/^www\./,'')}) : readWords('Answer the check in this tab, then press Read','read.answerCheck'));
      await api(await settings(), '/extension/visit-waiting', {method: 'POST', body: JSON.stringify({url: start, ticket, why: state.blocked})}).catch(() => {});
      return;
    }
    await api(await settings(), '/extension/visit-done', {method: 'POST', body: JSON.stringify({url: start, ticket, ...readProtocolState(state)})}).catch(() => {});
  }
  started.delete(tabId);
  await chrome.storage.session.remove(`readmark:${tabId}`).catch(() => {});
  await chrome.tabs.remove(tabId).catch(() => {});   // done: the app opens the next site in its place
}
// A tab the app opened to read whose site could not be reached at all (no such address, no answer, a bad certificate): said at once, not
// after 30 s of silence (7 Oct 2026: www.geneva-freeport.ch does not exist, and the run waited for a page that never loaded).
const UNREACHABLE = {NAME_NOT_RESOLVED: 'no such address', NAME_RESOLUTION_FAILED: 'no such address', CONNECTION_REFUSED: 'it refused the connection',
  CONNECTION_TIMED_OUT: 'it did not answer', TIMED_OUT: 'it did not answer', ADDRESS_UNREACHABLE: 'it did not answer', CONNECTION_RESET: 'it dropped the connection',
  SSL_PROTOCOL_ERROR: 'its secure connection failed', CERT_COMMON_NAME_INVALID: 'its security certificate is not valid', CERT_DATE_INVALID: 'its security certificate is not valid',
  CERT_AUTHORITY_INVALID: 'its security certificate is not valid',
  // Why (14 Nov 2026, the LinkedIn read in the twin: 3 of 3 searches sat 30 s on "waiting for the page to load" behind Chrome's "redirected you too many times" page): a loop is what a
  // site does with a sign-in it no longer accepts, so it is said at once, with its code, for the caller to judge (lib/linkedin-headless.js endOf).
  TOO_MANY_REDIRECTS: 'it sent the browser round in a redirect loop'};
export function unreachableWhy(error) {
  const code = String(error || '').replace(/^net::ERR_/, '');
  return UNREACHABLE[code] || '';
}
export async function siteUnreachable(tabId, url, error) {
  const found = MARK.exec(String(url));
  const why = unreachableWhy(error);
  if (!found || !why) return;   // an aborted load (a redirect) is not an error
  const failure = {stopped: `the site could not be reached: ${why} (${String(error).replace(/^net::/, '')})`, unreachable: String(error).replace(/^net::ERR_/, '')};
  // Why (#3710): the read-only tab can commit a shell before a redirect loop. Its one reader owns the final report.
  if (started.has(tabId)) { started.set(tabId, failure); return; }
  const ticket = found[3] || '';
  await api(await settings(), '/extension/visit-done', {method: 'POST', body: JSON.stringify({url: url.slice(0, -found[0].length), ticket, jobs: 0, pages: 0, ...failure})})
    .catch(failure => console.warn('visit-done (site unreachable) not delivered to the app', String(failure)));   // Why (Gitar on #4254): a lost report is the 30 s silence again; it says so
  await chrome.storage.session.remove(`readmark:${tabId}`).catch(() => {});
  await chrome.tabs.remove(tabId).catch(() => {});
}
// Allowed from the popup: the tabs that were waiting start now.
export async function startWaiting() {
  const all = await chrome.storage.session.get(null);
  if (all.allowTab) { chrome.tabs.remove(all.allowTab).catch(() => {}); await chrome.storage.session.remove('allowTab'); }
  for (const [key, url] of Object.entries(all)) {
    if (!key.startsWith('waiting:')) continue;
    await chrome.storage.session.remove(key);
    autoRead(Number(key.slice(8)), url);
  }
}

// The person pressed Read (popup, "Read this board"): the tab must be one the app opened for it (its board mark, kept for the tab), never any other.
export async function startBoard(tabId, filter) {
  const key = `readmark:${tabId}`;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  const mark = /^#jp-board-([a-z0-9]{4,16})$/.exec((await chrome.storage.session.get(key))[key] || '')?.[1]
    || /#jp-board-([a-z0-9]{4,16})$/.exec(String(tab?.url || ''))?.[1];
  if (!tab?.url || !/^https?:/.test(tab.url) || !mark) return {ok: false, error: 'this is not a tab the app opened to read', errorKey:'read.notManaged'};
  if (started.has(tabId)) return {ok: false, error: 'it is reading already', errorKey:'read.already'};
  if (!mayAct()) return {ok: false, error: 'stopped: press Read again when you want it to go on', errorKey:'read.stopped'};
  await autoRead(tabId, `${tab.url.split('#')[0]}#jp-read${filter ? '-filter' : ''}-${mark}`, {board: true});
  return {ok: true};
}

// A board tab loaded (#jp-board-<ticket>): said on the page and the toolbar icon that it waits for the person's Read (once a load: the banner stays).
export async function holdBoard(tabId) {
  if (await anotherWorks()) return;
  badge(tabId, displayText('visit.readBadge'), displayText('visit.signIn'));
  await run(tabId, pageBanner, [displayText('visit.signIn')]).catch(() => {});
}
