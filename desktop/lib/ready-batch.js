// Ready to send, tonight's batch (private spec jobadabra-lab:docs/specs/2026-10-17-ready-to-send.md): which finished jobs go to the night, and the batch the site takes (the contact, your facts for the AI, and per job: the kit,
// the tailored CV and the cover letter PDF as the extension would upload them). Everything it reads comes in as a function, so a test needs no store, no Electron and no Notion. Guard: test/unit/ready-fill/ready-batch.test.js.
import {DEFAULT_MIN_FIT, DEFAULT_PER_NIGHT, MAX_PER_NIGHT, complete} from './ready.js';
import {chosen} from './ai/index.js';
import {markOld} from '../shared/app-core/kit-dates.js';
import {leaveKitPrivate} from '../shared/app-core/private-answers.js';

const open = job => ['unreviewed', 'saved'].includes(job.status) && !!job.url && !!job.code;
const best = (a, b) => (b.status === 'saved') - (a.status === 'saved') || (b.fit ?? -1) - (a.fit ?? -1);

// The jobs whose kit, tailored CV and letter are all done, best first: saved, then by fit.
export const pickToSend = (jobs, {minFit = DEFAULT_MIN_FIT, perNight = DEFAULT_PER_NIGHT} = {}) =>
  jobs.filter(job => open(job) && (job.fit ?? -1) >= minFit && !job.ineligible && complete(job)).sort(best).slice(0, perNight);

// Jobs you opened in your browser but did not submit (Applying: Open in my browser marks them), with their kit, CV and letter: Fill now fills them again only after
// your yes (owner, 18 Oct 2026: "that should be possible, but with a confirmation popup"); the automatic night never takes them.
export const pickToRefill = (jobs, {perNight = DEFAULT_PER_NIGHT} = {}) =>
  jobs.filter(job => job.status === 'applying' && !!job.url && !!job.code && !job.ineligible && complete(job)).sort(best).slice(0, perNight);

const pad = n => String(n).padStart(2, '0');
const day = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
// The morning a batch is for: tonight's batch is for tomorrow, one made after midnight is for today. fillAt: 02:00 that morning, this Mac's time (ISO).
export function nightOf(now = new Date()) {
  const morning = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (now.getHours() >= 12 ? 1 : 0));
  return {night: day(morning), fillAt: new Date(morning.getFullYear(), morning.getMonth(), morning.getDate(), 2, 0).toISOString()};
}

// deps: {linkKey(url)? -> the job's link for our server's claim or '' (lib/send-owner.js), store: {findJob(url), kit(id)}, me(url) -> the extension's "your details" ({contact, resume, coverLetterFile}), facts() -> {profile, standard, search, cvFacts, knowledge}, settings() -> the person's}.
// -> {batch, skipped: [{code, why}]}. A job with no tailored CV file or no kit is left out and said so, never sent half-made.
export async function buildBatch(jobs, deps, {now = new Date(), readyBy = '07:30'} = {}) {
  const sent = [], skipped = [];
  let contact = {};
  for (const job of jobs) {
    const found = await deps.store.findJob(job.url).catch(() => null);
    const kit = found ? await deps.store.kit(found.id).catch(() => null) : null;
    const mine = await deps.me(job.url).catch(() => null);
    if (!kit) { skipped.push({code: job.code, why: 'application not prepared'}); continue; }
    if (!mine?.resume?.data) { skipped.push({code: job.code, why: 'no CV file'}); continue; }
    if (!Object.keys(contact).length) contact = mine.contact || {};
    const urlKey = String(await Promise.resolve().then(() => deps.linkKey?.(job.url)).catch(() => '') || '');
    sent.push({...(urlKey && urlKey.length <= 2000 ? {urlKey} : {}), id: job.code, url: job.url, title: job.title || '', company: job.company || '', fit: job.fit ?? null, kit: {answers: markOld(leaveKitPrivate(kit).answers || [], {now: now.getTime()}).filter(each => !each.old)},   // a past start date, or an older kit's unread number, is asked by the night's AI (A230)
      letter: kit.cover_letter || '',
      cv: mine.resume.data, letterPdf: mine.coverLetterFile?.data || '', location: found.location || job.location || ''});
  }
  const {night, fillAt} = nightOf(now);
  // Settings → Apply → "Consent boxes" goes with every batch, on or off: a night told nothing leaves consents to the person. It rides in `contact`, the one part our site passes on whole; the night takes it out again (ready-fill/stand-in.mjs).
  const settings = deps.settings?.();
  if (settings) contact = {...contact, acceptConsents: settings.acceptConsents !== false};
  // A profile that cannot be read holds every job here: our server would answer each form from nothing (2 Jan 2027).
  const facts = sent.length ? await Promise.resolve().then(() => deps.facts()).catch(() => null) : {};
  if (!facts) skipped.push(...sent.splice(0).map(job => ({code: job.id, why: 'your profile is missing or could not be read'})));
  return {batch: {night, fillAt, readyBy, contact, facts: facts || {}, jobs: sent}, skipped};
}

// The night's AI is the user's own: his Claude key goes sealed with the batch (the site deletes it with the batch); without one the site answers with his Free AI.
// The key the night may use: only when the API key IS the engine the app runs on. A key left stored from before (an engine now on Claude Code,
// OpenAI or Codex) stays home: 18 Oct 2026, the first night carried such an old key, Anthropic refused every call and no question was answered.
export const ownKeyFor = (settings, keys) => (chosen(settings, keys) === 'api' ? String(keys.ANTHROPIC_API_KEY || '') : '');
export const withOwnAi = (batch, secret) => (/^sk-ant-/.test(String(secret || '')) ? {...batch, ai: {key: String(secret)}} : batch);

// The site's Ready batch contract. UTF-8 bytes include the Base64 attachments, the JSON envelope and any auto stamp.
const MAX_BYTES = 8 * 1024 * 1024;
const bytesOf = value => Buffer.byteLength(JSON.stringify(value));
const alone = 'The application files and answers are too large to send alone.';
const later = 'This application will wait for a later handover because this batch is full.';
const tooLarge = () => ({ok: false, status: 413, error: 'This handover is too large for our servers.'});

/** Takes jobs in existing priority order, leaving room to send smaller jobs after a job that exceeds the remaining budget. */
export function fitBatch(batch) {
  const packed = {...batch, jobs: []}, skipped = [];
  const overhead = bytesOf(packed);
  let size = overhead;
  for (const job of batch.jobs) {
    const single = bytesOf(job), extra = single + (packed.jobs.length ? 1 : 0);
    if (overhead + single > MAX_BYTES) skipped.push({code: job.id, why: alone});
    else if (size + extra > MAX_BYTES || packed.jobs.length >= MAX_PER_NIGHT) skipped.push({code: job.id, why: later});
    else { packed.jobs.push(job); size += extra; }
  }
  return {batch: packed, skipped};
}

const laneOf = batch => `${batch.run ? 'scheduled:' : ''}${batch.task || 'fill'}`;
const sizesOf = batch => JSON.stringify([bytesOf({...batch, jobs: []}), batch.jobs.map(job => [job.id, bytesOf(job), job.cv?.length || 0, job.letterPdf?.length || 0]).sort(([a], [b]) => a.localeCompare(b))]);

/** An unchanged 413 survives app restarts and day changes. Settings hold job IDs and lengths only. */
export function sizeRefusal(storage, batch) {
  if (bytesOf(batch) > MAX_BYTES || !batch.jobs.length) return tooLarge();
  if (storage.settings().readySizeRefusals?.[laneOf(batch)] === sizesOf(batch)) {
    return {...tooLarge(), error: 'Our servers refused this handover for size. It can be sent again after the jobs or their sizes change.'};
  }
  return null;
}

/** Records an HTTP 413 for the payload as sent, or clears the old refusal after a successful send. */
export function recordSizeResult(storage, batch, result) {
  const saved = storage.settings().readySizeRefusals || {}, lane = laneOf(batch);
  if (result.status === 413) storage.saveSettings({readySizeRefusals: {...saved, [lane]: sizesOf(batch)}});
  else if (result.ok && saved[lane]) {
    const rest = {...saved};
    delete rest[lane];
    storage.saveSettings({readySizeRefusals: rest});
  }
}
