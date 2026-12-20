// The person's own hands and the counts of the continue test (suites/continue.mjs): edits, a tick and a file go through the app's live view (lib/live-view-handlers.js), as the person's
// do, never written into the page behind the app's back; the state of a form is read from the hidden page, and what the app asked the AI from the suite's own proxy.
// Job: wait on state
/* global window */
import fs from 'node:fs';
import path from 'node:path';
import {keyMessage} from '../../renderer/live-card.js';
import {evaluateOn, hiddenTargets, sessionOf} from './background-proof.mjs';
import {BOX, CLEARED, EDITED, OWN_CV, SALARY} from './continue-forms.mjs';
import {until} from './journey-steps.mjs';

const targetOf = async (profile, form) => (await hiddenTargets(profile)).find(item => item.type === 'page' && String(item.url).includes(form.path));
/** Runs `expression` in the hidden page of `form`; undefined when that page is not open. */
const inPage = async (profile, form, expression) => { const target = await targetOf(profile, form); return target ? evaluateOn(target.webSocketDebuggerUrl, expression, {strict: true}) : undefined; };

/** The hidden form as it stands: {step, values: {name: value | 'ticked' | file name}}, or null when its page is not open. */
export async function formState(profile, form) {
  const read = `(() => { const form = document.querySelector('#application_form'); if (!form) return null;
    return {step: Number([...form.querySelectorAll('[data-step]')].find(part => !part.hidden)?.dataset.step || 0),
      values: Object.fromEntries([...form.querySelectorAll('[name]')].map(box => [box.name, box.type === 'file' ? box.files?.[0]?.name || '' : box.type === 'checkbox' ? (box.checked ? 'ticked' : '') : box.value]))}; })()`;
  return await inPage(profile, form, read) || null;
}

/** How many of the form's required fields hold a value. */
export const done = state => Object.values(state?.values || {}).filter(Boolean).length;

/** Opens the app's live view of `form` and gives the person's hands on it: {type, clear, tick, pick, close}. `ownFile`: what the app's Open dialog answers, as if the person chose it. */
export async function handsOn(ctx, form, {ownFile}) {
  const {page, profile} = ctx, session = await sessionOf(page, form.url);
  await page.evaluate(() => { if (window.__jpLive) return; window.__jpLive = []; window.pilot.onLiveEvent(event => { if (event?.message?.kind !== 'frame' && event?.message?.kind !== 'first') window.__jpLive.push(event); }); });
  await ctx.app.evaluate(({dialog}, file) => { dialog.showOpenDialog = async () => ({canceled: false, filePaths: [file]}); }, ownFile);
  const opened = await page.evaluate(id => window.pilot.liveOpen(id), session);
  if (!opened?.ok) throw new Error(`the live view did not open: ${opened?.error}`);
  const send = message => page.evaluate(([id, said]) => window.pilot.liveInput(id, said), [session, message]);
  const press = async field => {
    const at = await inPage(profile, form, `(() => { const box = document.querySelector('[name="${field}"]'); box.scrollIntoView({block: 'center'}); const {x, y, width, height} = box.getBoundingClientRect(); return {x: x + width / 2, y: y + height / 2}; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await send({t: 'mouse', type, ...at, button: 'left', clickCount: 1, buttons: type === 'mousePressed' ? 1 : 0});
  };
  const focus = async field => {
    await press(field);
    await until(`the press never reached ${field}`, () => inPage(profile, form, `(() => { const box = document.querySelector('[name="${field}"]'); if (document.activeElement !== box) return false; box.select(); return true; })()`));
  };
  const holds = (field, value) => until(`${field} never held the person's ${value ? 'value' : 'cleared box'}`, () => formState(profile, form), state => state?.values[field] === value);
  return {
    type: async (field, value) => { await focus(field); await send({t: 'paste', text: value}); await holds(field, value); },
    clear: async field => { await focus(field); for (const up of [false, true]) await send(keyMessage({key: 'Backspace', keyCode: 8}, up)); await holds(field, ''); },
    tick: async field => { await press(field); await holds(field, 'ticked'); },
    pick: async (field, name) => {
      await press(field);
      const {value: id} = await until('the page never asked for a file', () => page.evaluate(() => window.__jpLive.filter(event => event.message.kind === 'file').at(-1)?.message.id));
      await send({t: 'file', id, choice: 'pick'});
      await holds(field, name);
    },
    close: () => page.evaluate(id => window.pilot.liveClose(id), session),
  };
}

/** What the person does at step 2, and the state it leaves: an edit, a cleared field, a tick, their own file; `salary`: also the one answer nobody gave, so the form can go. */
export async function personWorks(ctx, form, ownFile, {salary = ''} = {}) {
  const hands = await handsOn(ctx, form, {ownFile});
  await hands.type(EDITED.field, EDITED.value);
  await hands.clear(CLEARED);
  await hands.tick(BOX);
  await hands.pick('resume', OWN_CV);
  if (salary) await hands.type(SALARY, salary);
  const session = await sessionOf(ctx.page, form.url), state = await formState(ctx.profile, form), at = Date.now();
  // The person leaves once the app holds what they did: its own kept form and files, as they stand on disk, never after a fixed time.
  const {value: kept} = await until('the app never kept what the person did', () => keptOf(ctx.profile, session),
    seen => seen.answers[EDITED.field] === EDITED.value && !(CLEARED in seen.answers) && seen.boxes.includes(BOX) && seen.files.includes(OWN_CV) && (!salary || seen.answers[SALARY] === salary));
  await hands.close();
  return {state, kept, keptMs: Date.now() - at};
}

const readJson = file => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {});
/** What the app holds of `session` on disk (lib/kept-forms.js, kept-files.js): {answers: {field: value}, boxes: [field], files: [name]}. */
export function keptOf(profile, session) {
  const folder = path.join(profile, 'kept-forms'), form = readJson(path.join(folder, `${session}.json`)), files = readJson(path.join(folder, 'files', session, 'files.json'));
  return {answers: Object.fromEntries((form.answers || []).map(each => [each.field, each.answer.value])), boxes: (form.boxes || []).filter(box => box.checked).map(box => box.key), files: (files.files || []).map(each => each.name)};
}

const MADE_AGAIN = new Set(['tailor', 'cover_letter', 'job_cover_letter', 'opportunity']);
/** What went wrong between the state before (`before`) and after (`after`) a continue, as sentences; [] when it went on from where it was. `asks`: the proxy's asks since the press, `fields`: the form fields the AI was asked for. */
export function wentWrong({before, after, asks, fields}) {
  const wrong = [], kept = Object.entries(before.values).filter(([, value]) => value);
  for (const [field, value] of kept) if (after.values[field] !== value) wrong.push(`${field}: "${value}" became "${after.values[field] ?? ''}"`);
  for (const field of [CLEARED, SALARY]) if (after.values[field]) wrong.push(`${field}: filled with "${after.values[field]}", but it was the person's to answer`);
  const again = fields.filter(field => before.values[field]);
  if (again.length) wrong.push(`the AI was asked again for ${again.join(', ')}`);
  const made = asks.filter(({action}) => MADE_AGAIN.has(action));
  if (made.length) wrong.push(`made again: ${made.map(({action}) => action).join(', ')}`);
  if (after.step !== before.step) wrong.push(`it stands at step ${after.step}, not ${before.step}`);
  return wrong;
}
