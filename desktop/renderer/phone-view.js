// What the window knows of the connected iPhones (lib/phone-handlers.js phoneState). Filled by pages/phone-connect.js; read by the Connections row.
export const view = {ok: true, offered: false, phones: [], telling: false, max: 3};

/**
 * Applying's rows for the phone's copy, pure: [{id, url, stage, section, line, title, company, location, fit, sentAt?}]; `url`: the job's link, for the copy on our servers only (the locked copy's rows leave it out). `waiting`: Needs you's jobs that are not started (ready-tab.js needRowOf); `sent`: the jobs sent in the last 7 days.
 * The rules (stageOf, stepAt, sectionOf, buttonOf) are the screen's own, handed in.
 */
export function applicationRows({sessions = [], jobs = [], waiting = [], sent = [], stageOf, stepAt, sectionOf, buttonOf}) {
  const byUrl = new Map(jobs.map(job => [job.url, job])), about = step => (step ? {section: sectionOf(step[0]), line: buttonOf(step)} : {section: '', line: ''});
  const going = sessions.map(item => {
    const stage = stageOf(item), job = byUrl.get(item.url) || {}, step = stepAt(item, stage);
    return {id: item.id, url: item.url || '', stage, ...(stage === 'needs' ? about(step) : {section: '', line: step ? buttonOf(step) : ''}), title: item.title || job.title || '', company: job.company || item.company || '', location: job.location || item.location || '', fit: item.fit ?? job.fit ?? null};
  }).filter(row => row.stage !== 'sent');   // Sent is drawn from the jobs, each once
  return [...going, ...waiting.map(row => ({id: row.code || '', url: row.key || '', stage: 'needs', ...about(row.step), title: row.title, company: row.company, location: row.location || '', fit: row.fit ?? null})),
    ...sent.map(job => ({id: job.code || '', url: job.url || '', stage: 'sent', section: '', line: '', title: job.title, company: job.company, location: job.location || '', fit: job.fit ?? null, sentAt: job.applied_on}))];
}
