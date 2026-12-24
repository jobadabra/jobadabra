// The stand-in store, clock, batch and form reader of the two Apply schedules' guards (test/guards/safety/scheduled-apply*.test.js). Everyone and every job here is made up.
import {createScheduledApply} from '../lib/scheduled-apply.js';

export const at = (hour, minute = 0, day = 14) => new Date(2026, 11, day, hour, minute).getTime();
export const iso = ms => new Date(ms).toISOString();
export const AUTO = {mode: 'auto', chosenAt: iso(at(8, 0, 1)), autoConfirmedAt: iso(at(8, 0, 1))};
export const job = (n, extra = {}) => ({url: `https://jobs.example.com/${n}`, code: `J${n}`, title: `Role ${n}`, company: 'Example', status: 'unreviewed', stage: 'Kit ready', kit: true, tailored: true, letter: true, fit: 80, ...extra});

export const READY = {eligible: true, captcha: false, login: false, accountCreation: false, simple: true, questions: ['Notice period'], match: {missing: [], unjudged: 0, unnamed: 0}};   // words-ok: our own read's fields
export const MISSING = {...READY, match: {missing: [{label: 'Salary'}], unjudged: 0, unnamed: 0}}, CAPTCHA = {...READY, captcha: true, simple: false};   // words-ok: our own read's fields

// A store, a clock and a batch that records what it was asked; `jobs` is the whole list, the batch "starts" the first n the reader lets through.
export function setup(settings, {jobs = [1, 2, 3, 4, 5].map(n => job(n)), sessions = [], answer = null, reads = {}, stored = {}, noKit = [], unstarted = [], gate = {ok: true}, refuse = false, canRead = true, browser = {missing: false}, told = true, cloud = null, tailor = null, pro = {is: false}, asked = () => false, net = {up: true}} = {}) {
  const state = {now: at(8, 30), settings: {setupDone: true, ...settings, ...(told ? {readyToldAt: iso(at(7)), schedule: {ready: 0, ...settings.schedule}} : {})}, batches: [], checked: [], made: []};
  const storage = {settings: () => state.settings, saveSettings: patch => (state.settings = {...state.settings, ...patch})};
  const applyBatch = async (options, {list}) => {
    const read = await list(storage);
    state.batches.push({...options, offered: read.jobs.map(each => each.url)});
    if (answer) return answer();
    return {ok: true, outcomes: read.jobs.slice(0, options.n).map(each => ({url: each.url, status: unstarted.includes(each.code) ? 'failed' : 'started'}))};
  };
  const readOf = url => (url in reads ? reads[url] : READY);
  const step = {askedNow: () => asked(state), storedCheck: async each => stored[each.url] || null,
    checkOne: async each => { if (refuse) return {kit: {ok: false, refused: true}, check: null, stored: false};
      const kit = noKit.includes(each.code) ? {ok: false, error: 'the posting could not be read'} : {ok: true};
      if (stored[each.url]) return {kit, check: stored[each.url], stored: true};
      state.checked.push(each.code); return {kit, check: readOf(each.url), stored: false}; }};
  const {check, ahead} = createScheduledApply(storage, {applyBatch, tailor: async each => { state.made.push(each.code); const answer = tailor ? await tailor(each) : {ok: true, letter: true}; if (answer.ok) Object.assign(each, {tailored: true, letter: answer.letter}); return answer; }, pro: () => pro.is, readiness: () => step, canQueue: () => gate, canRead: () => canRead, browserMissing: () => browser.missing, online: async () => { await net.during?.(); return net.up; }, tellWaits: (kind, tally) => (state.told ||= []).push(tally ? `${kind} ${JSON.stringify(tally)}` : kind), askBrowser: () => { state.asked = (state.asked || 0) + 1; }, ...(cloud ? {cloud: () => cloud} : {}), list: async () => ({jobs}), sessions: {list: () => sessions, byUrl: url => sessions.find(each => each.url === url) || null}, clock: () => state.now, log: () => {}});
  return {state, check, ahead, go: async ms => { state.now = ms; await check(); }};
}
