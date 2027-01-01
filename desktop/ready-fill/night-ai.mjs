// The night's AI answers (private spec jobadabra-lab:docs/specs/2026-10-17-ready-to-send.md; owner, 17 Oct 2026: "Yes, add AI in phase 1"): the stand-in's /extension/answer runs the same engine as the normal Apply (app-core/src/extension.js answerForm:
// same prompt, same floors) on the owner's facts from the batch. The container holds no key: each model call goes to the site (/api/ready/ai) with the night token, which counts its cost toward the $1 cap. A written answer stays a draft,
// as in the app. Any failure answers nothing (the questions stay open for the morning); it never stops the fill. Guard: desktop/test/unit/ready-fill/ready-fill.test.js.
const key = address => String(address || '').split('#')[0];

// The model client answerForm expects ({messages: {create}}): a call goes through the site. A capped night throws the contract's AiLimit.
export function siteClient({site, token, fetchImpl = fetch}) {
  return {engine: 'night', messages: {create: async params => {
    const reply = await fetchImpl(`${site}/api/ready/ai`, {method: 'POST', headers: {authorization: `Bearer ${token}`, 'content-type': 'application/json'}, body: JSON.stringify(params)});
    if (!reply.ok) throw Object.assign(new Error(`the night's AI answered ${reply.status}`), {aiLimit: reply.status === 402});
    return reply.json();
  }}};
}

// The work-eligibility table as the batch carries it (JSON). Missing or unreadable: none, so every permit question is left for the person.
function tableFrom(work) {
  try { return JSON.parse(work || 'null'); } catch { return null; }
}

// What answerForm reads as its env: the owner's facts from the batch, and the jobs as the store would give them.
export function answerEnv(batch, fetchFn = fetch, log = console) {
  const jobs = new Map(batch.jobs.map(job => [key(job.url), job]));
  const facts = batch.facts || {};
  return {PROFILE_TEXT: facts.profile || '', ANSWERS_TEXT: facts.standard || '', SEARCH_TEXT: facts.search || '', CV_FACTS_TEXT: facts.cvFacts || '', KNOWLEDGE_TEXT: facts.knowledge || '', WORK_TABLE: tableFrom(facts.work), fetchFn,
    store: {findJob: async url => { const job = jobs.get(key(url)); return job ? {id: job.id, title: job.title, company: job.company, url: job.url, location: job.location || ''} : null; },
      kit: async id => { const job = batch.jobs.find(each => each.id === id); return job ? {answers: job.kit?.answers || [], cover_letter: job.letter || ''} : null; }},
    // Fixed names only (app-core declared-facts.js): why an answer about where the person lives was typed or left a suggestion.
    onAnswer: seen => {
      if (seen.declared?.homes) log.log?.(`night AI home answers: ${seen.declared.homes.join(',')}`);
      if (seen.declared?.holds) log.log?.(`night AI held answers: ${seen.declared.holds.join(',')}`);
      const counts = Object.values(seen.origins || {}).reduce((all, word) => ({...all, [word]: (all[word] || 0) + 1}), {});
      if (Object.keys(counts).length) log.log?.(`night AI required answer origins: ${Object.entries(counts).map(([word, n]) => `${word}=${n}`).join(',')}`);
    }};
}

// The fields as the app's route cleans them before the AI sees them (app-core/src/answer-route.js: the same limit for a dropdown's choices; this file is not beside app-core in the server image, so it cannot import it).
const optionsOf = options => (Array.isArray(options) && options.length
  ? {options: options.slice(0, 300).map(o => String(o).slice(0, 150)), ...(options.length > 300 ? {options_note: `${options.length - 300} more choices are not shown: when the right one is not among those listed, give no answer, never the nearest one`} : {})} : {});
const cleanFields = list => list.slice(0, 80).map(f => ({field: String(f.field || '').slice(0, 200), label: String(f.label || '').slice(0, 300), type: String(f.type || '').slice(0, 30), required: !!f.required,
  ...(f.multiple ? {multiple: true} : {}), ...optionsOf(f.options)}));

// `drafts` ({answerContext, price, model} and app-core/src/drafts-beside.js): the check of the drafted answers, the kit's own among them. It ends before the first reply goes out: the container's way to the AI is open only while a question is answered.
async function withDraftsCheck(body, {env, client, answerForm, drafts}) {
  const kitDrafts = drafts.kitDraftsOf(body.kit_drafts), fields = cleanFields(body.fields), ask = {url: body.url, fields, page_text: body.page_text, beside: true, kitDrafts};
  const {later, offers, ...done} = fields.length ? await answerForm(env, ask, client)
    : {answers: [], eligible: true, ...(kitDrafts.length ? await drafts.kitOnly(kitDrafts, {context: await drafts.answerContext(env, body.url), client, price: drafts.price, model: drafts.model}) : {})};
  if (!later) return {...done, usd: 0};
  const {answers} = await later, ofKit = new Set(kitDrafts.map(draft => draft.field)), kits = answers.filter(answer => ofKit.has(answer.field)), asked = new Map(answers.filter(answer => !ofKit.has(answer.field)).map(answer => [answer.field, answer]));
  return {...done, usd: 0, answers: done.answers.map(answer => asked.get(answer.field) || answer),
    ...(kits.length ? {drafts_later: {offers: offers.filter(offer => ofKit.has(offer.field)), id: drafts.keepDrafts(Promise.resolve({answers: kits}), () => {})}} : {})};
}

// answerForm: the engine (passed in so a test can fake it). -> the handler of /extension/answer: (body) => {answers, ...}. The cost is counted by the site per call, so the usd here is 0.
export function createAnswerer({batch, site, token, answerForm, drafts = null, fetchImpl = fetch, log = console}) {
  if (!batch.facts || !Object.values(batch.facts).some(Boolean)) return async () => ({answers: [], usd: 0});   // no facts, nothing to answer from
  const env = answerEnv(batch, fetchImpl, log), client = siteClient({site, token, fetchImpl});
  return async body => {
    if (body?.drafts && drafts) return {answers: (await drafts.takeDrafts(body.drafts))?.answers, usd: 0};
    if (!body?.url || !Array.isArray(body.fields) || !(body.fields.length || drafts && body.kit_drafts?.length)) return {answers: [], usd: 0};
    try {
      let origins = {};   // by field id, of this call only
      const heard = {...env, onAnswer: seen => { env.onAnswer?.(seen); origins = seen.origins || {}; }};
      const done = drafts && body.drafts_later === true ? await withDraftsCheck(body, {env: heard, client, answerForm, drafts})
        : {...await answerForm(heard, {url: body.url, fields: cleanFields(body.fields), page_text: body.page_text}, client), usd: 0};
      return done.answers ? {...done, answers: done.answers.map(each => origins[each.field] ? {...each, origin: origins[each.field]} : each)} : done;
    } catch (error) {
      log.error(`night AI: ${String(error.message).slice(0, 120)}`);
      return {answers: [], usd: 0};
    }
  };
}

/** What createAnswerer needs of the engine's two modules (app-core/src/extension.js, drafts-beside.js). */
export const engineOf = ({answerForm, answerContext, PRICE, DEFAULT_MODEL}, beside) => ({answerForm, drafts: {...beside, answerContext, price: PRICE, model: DEFAULT_MODEL}});

// The engine is the Worker's own module (copied into the image next to these files, or two folders up in the repo); loaded only when the batch has facts, so a night without them needs neither it nor its SDK.
async function engine() {
  for (const where of ['./app-core/src/extension.js', '../../app-core/src/extension.js']) {
    try {
      const main = await import(where);   // first alone: a missing engine is told by this very file, whichever way the system writes its path
      return engineOf(main, await import(where.replace('extension.js', 'drafts-beside.js')));
    } catch (error) { if (error.code !== 'ERR_MODULE_NOT_FOUND' || !/[\\/]extension\.js/.test(String(error.message).split(' imported from ')[0])) throw error; }
  }
  throw new Error('the answer engine is not in the image');
}

// -> the /extension/answer handler for this batch (no facts: one that answers nothing).
export async function answererFor({batch, site, token, fetchImpl = fetch, log = console}) {
  const has = batch.facts && Object.values(batch.facts).some(Boolean);
  try { return createAnswerer({batch, site, token, ...(has ? await engine() : {answerForm: null}), fetchImpl, log}); }
  catch (error) { log.error(`night AI off: ${String(error.message).slice(0, 120)}`); return createAnswerer({batch: {...batch, facts: {}}, site, token, answerForm: null, fetchImpl, log}); }
}
