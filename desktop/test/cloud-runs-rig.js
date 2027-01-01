// The rig of the server-run guards (test/guards/safety/cloud-runs*.test.js): the real store on made-up data and a stand-in for our site.
import {createBackgroundApplyStore} from '../lib/background-apply-store.js';
import {createCloudSide} from '../lib/background-apply-cloud.js';
import {createCloudRuns} from '../lib/cloud-runs.js';

export const T0 = new Date(2026, 11, 14, 8, 0).getTime(), SLOT = new Date(2026, 11, 14, 9, 0).getTime(), HOUR = 3600000;
export const AUTO = {mode: 'auto', chosenAt: '2026-12-01T10:00:00Z', autoConfirmedAt: '2026-12-01T10:00:01Z', auto: {waitMin: 0}};
export const url = n => `https://jobs.example.test/${n}`, job = n => ({code: `J${n}`, url: url(n), title: `Role ${n}`, company: 'Birch'});
export const copy = value => JSON.parse(JSON.stringify(value));

// The site's side of a run (jobadabra-web api/ready-scheduled.js). `net`: 'ok', 'lost' (the request never arrives), 'late' (it arrived, its answer did not).
function fakeSite(clock) {
  const site = {net: 'ok', runs: new Map(), attempts: [], stopped: [], refuse: null, posts: []};
  const key = ({task, run}) => `${task} ${run}`;
  const answered = value => (site.net === 'ok' ? value : {ok: false, error: 'offline'});
  site.arrive = batch => { if (!site.runs.has(key(batch))) site.runs.set(key(batch), {run: batch.run, task: batch.task, state: 'queued', at: new Date(clock()).toISOString(), jobs: batch.jobs.map(each => ({job: each.id, state: 'queued', wall: '', at: '', left: 0, human: false}))}); return {ok: true, state: site.runs.get(key(batch)).state}; };
  site.start = (task, done = []) => { for (const row of site.runs.values()) if (row.task === task && row.state === 'queued') { row.state = 'running'; site.worked = [...(site.worked || []), ...row.jobs.map(each => each.job)]; row.jobs.forEach((each, at) => { each.state = done[at] || 'filling'; }); return row; } return null; };
  site.api = {
    runSend: async (_s, batch) => { site.posts.push(copy(batch)); if (site.refuse) return site.refuse; if (site.net === 'lost') return {ok: false, error: 'offline'}; return answered(site.arrive(batch)); },
    runTakeBack: async (_s, given) => {
      if (site.net === 'lost') return {ok: false, error: 'offline'};
      const row = site.runs.get(key(given));
      if (!row) site.runs.set(key(given), {...given, state: 'deleted', at: new Date(clock()).toISOString(), jobs: []});
      else if (row.state === 'queued') Object.assign(row, {state: 'deleted', jobs: []});
      return answered({ok: true, held: !!row && row.jobs.length > 0 && row.state !== 'deleted'});
    },
    runsRead: async () => answered({ok: true, runs: copy([...site.runs.values()].filter(row => row.jobs.length)), attempts: copy(site.attempts)}),
    stop: async (_s, code, {of = {}} = {}) => {
      if (site.net === 'lost') return {ok: false, error: 'offline'};
      site.stopped.push(code);
      if (!site.strict) return {ok: true};   // strict: jobadabra-web api/ready-line.js stop(): in the run it names, else whatever run holds the job live; 404 when none does
      const live = [...site.runs.values()].filter(row => ['queued', 'running'].includes(row.state) && (!of.run || (row.run === of.run && row.task === of.task)) && row.jobs.some(each => each.job === code));
      for (const row of live) row.jobs = row.jobs.filter(each => each.job !== code);
      return live.length ? {ok: true} : {ok: false, status: 404};
    },
    handoff: async (_s, code) => answered({ok: true, url: url(code), snapshot: {fields: []}}),
  };
  return site;
}

/** A store, a stand-in site and the runs object on them; `open()` again is a new start of the app. */
export function rig({keeper = null, allowed = true, jobs = {apply: [job(1), job(2)], ready: [job(3)]}, settings = {}, attachments = {}} = {}) {
  let id = 0;
  const r = {now: T0, allowed, jobs, settings, next: {apply: SLOT, ready: SLOT}, applied: [], used: [], again: [], mails: [], reports: [], began: [], told: [], closed: [], storeDown: false};
  const apps = new Map(), sections = new Map(), events = [];
  for (const each of Object.values(jobs).flat()) { apps.set(each.url, {id: `job-${each.code}`, url: each.url, stage: 'Kit ready', company: 'Birch'}); sections.set(`job-${each.code}:📝 Application kit`, '```json\n{"eligible":true,"answers":[]}\n```'); }
  const call = async (_s, entity, method, args) => {
    if (r.storeDown) throw new Error('store down');
    if (entity === 'applications' && method === 'get') return apps.get(args.url) || null;
    if (entity === 'applications' && method === 'section') return sections.get(`${args.app_id}:${args.name}`) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(`${args.app_id}:${args.name}`, args.markdown); return null; }
    if (entity === 'events' && method === 'list') return events.filter(event => !args.kind || event.kind === args.kind);
    if (entity === 'events' && method === 'add') { const row = {...args, id: `e${++id}`}; events.push(row); return row; }
    throw new Error(`unexpected ${entity}.${method}`);
  };
  r.store = createBackgroundApplyStore({}, {call, now: () => r.now, realNow: () => r.now, uuid: () => `attempt-${++id}`});
  r.records = new Map();
  const terminals = {list: () => [...r.records.values()], byUrl: at => [...r.records.values()].find(each => each.url === at) || null, remove: session => r.records.delete(session), report: () => {}, startForm: given => { const item = {...given, startedAt: new Date(r.now).toISOString()}; r.records.set(given.id, item); return item; }};
  const cache = (item, state) => { item.background = {mode: state.mode, state: state.state, reason: state.reason || ''}; };
  const side = createCloudSide({keeper, store: r.store, terminals, serial: work => work(), cache, itemFor: session => r.records.get(session) || null, closeSession: async () => true, notify: (...given) => r.told.push(given), tellAway: () => {}, applied: () => ({add: row => r.mails.push(row.title)}), log: () => {}, now: () => r.now});
  r.site = fakeSite(() => r.now);
  const storage = {settings: () => copy(r.settings), saveSettings: patch => { r.settings = {...r.settings, ...copy(patch)}; }};
  // A new `open` is a new start of the app on the same store, settings and Applying list: what a crash leaves.
  r.open = () => { r.runs = createCloudRuns({storage, allowed: () => r.allowed, side, site: r.site.api, now: () => r.now, uuid: () => `s${++id}`, config: mode => ({...AUTO, mode}), stamp: async each => ({item: {session: each.session, mode: 'auto'}}),
    schedule: {next: kind => r.next[kind] ?? null, pick: async (kind, {except, onWait}) => { for (const each of r.waits?.[kind] || []) onWait(each); return (r.jobs[kind] || []).filter(each => !except.has(each.url) && !terminals.byUrl(each.url)); }, used: (kind, _slot, urls) => r.used.push([kind, ...urls]), again: urls => r.again.push(...urls)},
    build: async list => ({batch: {jobs: list.map(each => ({id: each.code, url: each.url, urlKey: `key-${each.code}`, cv: attachments[each.code]}))}}), report: {expect: (kind, list) => { r.reports.push([kind, list.length]); return 1; }, began: (_run, urls, how) => { r.began.push([urls.length, how]); }}, closed: async at => { r.closed.push(at); }, markApplied: async at => { r.applied.push(at); }}); return r.runs; };
  r.open();
  r.state = async n => (await r.store.read(url(n)))?.state || '';
  return r;
}
