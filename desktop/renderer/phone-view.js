// What the window knows of the connected iPhones (lib/phone-handlers.js phoneState). Filled by pages/phone-connect.js; read by the Connections row.
export const view = {ok: true, offered: false, phones: [], telling: false, max: 3};

// Why (1 Jan 2027, seen in real use): a reinstalled phone's old entry still read "Connected". A phone not heard from for a day is not shown as connected in green.
const STALE_MS = 86400_000;
export const stalePhone = (phone, now = Date.now()) => now - Date.parse(phone.seen || phone.allowed) > STALE_MS;
/** A stale entry with a later phone of the same name: the one to disconnect. */
export const replacedPhone = (phone, phones, now = Date.now()) => stalePhone(phone, now) && phones.some(other => other.name === phone.name && Date.parse(other.allowed) > Date.parse(phone.allowed));
/** The Connections row's words -> {detail, words, tone}: the heard-from phones' names; with none, the last one heard from and `say(phone)` (its dates), tone 'quiet'. */
export function phoneStanding(phones, say, now = Date.now()) {
  const heard = phones.filter(phone => !stalePhone(phone, now));
  if (heard.length || !phones.length) return {detail: heard.map(phone => phone.name).join(', '), words: '', tone: ''};
  const last = [...phones].sort((a, b) => Date.parse(b.seen || b.allowed) - Date.parse(a.seen || a.allowed))[0];
  return {detail: '', words: `${last.name} · ${say(last)}`, tone: 'quiet'};
}

/**
 * Applying's rows for the phone's copy, pure: [{id, url, stage, section, line, title, company, location, fit, sentAt?}]; `url`: the job's link, for the copy on our servers only (the locked copy's rows leave it out). `waiting`: Needs you's jobs that are not started (ready-tab.js needRowOf); `sent`: the jobs sent in the last 7 days.
 * The rules (stageOf, stepAt, sectionOf, buttonOf) are the screen's own, handed in.
 */
export function applicationRows({sessions = [], jobs = [], waiting = [], sent = [], stageOf, stepAt, sectionOf, buttonOf, workOf = () => Infinity}) {
  const byUrl = new Map(jobs.map(job => [job.url, job])), about = step => {
    if (!step) return {section: '', line: ''};
    const section = sectionOf(step[0]), count = section === 'answer' ? workOf(step) : Infinity;   // a number only: never the questions themselves
    return {section, line: buttonOf(step), ...(Number.isFinite(count) && {count})};
  };
  const going = sessions.map(item => {
    const stage = stageOf(item), job = byUrl.get(item.url) || {}, step = stepAt(item, stage);
    return {id: item.id, url: item.url || '', stage, ...(stage === 'needs' ? about(step) : {section: '', line: step ? buttonOf(step) : ''}), title: item.title || job.title || '', company: job.company || item.company || '', company_shown: job.company_shown, location: job.location || item.location || '', fit: job.fit ?? item.fit ?? null};
  }).filter(row => row.stage !== 'sent');   // Sent is drawn from the jobs, each once
  return [...going, ...waiting.map(row => ({id: row.code || '', url: row.key || '', stage: 'needs', ...about(row.step), title: row.title, company: row.company, company_shown: byUrl.get(row.key)?.company_shown, location: row.location || '', fit: row.fit ?? null})),
    ...sent.map(job => ({id: job.code || '', url: job.url || '', stage: 'sent', section: '', line: '', title: job.title, company: job.company, company_shown: job.company_shown, location: job.location || '', fit: job.fit ?? null, sentAt: job.applied_on}))];
}
