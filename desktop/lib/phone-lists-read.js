// Gathers what lib/phone-lists.js cuts for the iPhone's copy: the last good Jobs and Focus reads, Applying's rows as the window drew them, and the start of each job's posting from the engine. Reads only.
import {notificationLanguage} from './notification-language.js';
import {chosenJobs, phoneLists} from './phone-lists.js';
import * as pipeline from './pipeline.js';
import {recall} from './view-cache.js';

const lastLine = stdout => JSON.parse(stdout.trim().split('\n').pop());
/** -> {lists, applying}. `lists()` answers null until the jobs were read and the window has said what Applying holds since the app started: an empty list would wipe the phone's. */
export function phoneListsFrom(storage, {run = args => pipeline.run(storage, args), read = name => recall(storage, name)?.result} = {}) {
  let rows = null, about = {}, asked = '';
  const texts = async codes => {   // one engine read for all, and only when the jobs changed
    if (codes.join() === asked) return about;
    try { const {code, stdout} = await run(['src.desktop', 'postings', ...codes]); if (code === 0) { about = lastLine(stdout).texts || {}; asked = codes.join(); } } catch { /* the copy goes without them, and the next one asks again */ }
    return about;
  };
  const api = {applying: given => { rows = given; }, lists: async (drawn = rows) => {   // `drawn`: the Applying rows this copy is cut from, held across the engine read
    const jobs = read('jobs')?.jobs;
    if (!jobs || !drawn) return null;
    const codes = chosenJobs(jobs).map(job => job.code);
    return phoneLists({jobs, focus: read('focus')?.focus?.items, applying: drawn, about: codes.length ? await texts(codes) : {}, language: notificationLanguage(storage)});
  }, forStore: async () => {   // the same cut, with the reads its rows came from (lib/store-run.js gives a Focus step its id and an Applying row its job's link)
    const focus = read('focus')?.focus?.items, drawn = rows, copy = await api.lists(drawn);   // one snapshot: the copy's rows and these are joined by place
    return copy && {copy, focus: focus || [], applying: drawn};
  }};
  return api;
}
