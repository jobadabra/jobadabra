// The experience bank's IPC (Settings → Profile → Experience): what the window shows, adding another CV version, removing one, matching
// again after the main CV changed. The data and the AI match are lib/experience.js; guarded by test/unit/main/experience.test.js.
import {t} from '../i18n/native.js';
import * as claudeCode from './claude-code.js';
import * as added from './experience-added.js';
import * as experience from './experience.js';
import * as jobsAskFor from './jobs-ask-for.js';
import * as linkedinOAuth from './linkedin-oauth.js';
import * as strategy from './strategy.js';
import * as tailorRequest from './tailor-request.js';
import {baseCv} from './cv.js';
import {registerLinkedinImportHandlers} from './linkedin-import-handlers.js';
import fs from 'node:fs';
import path from 'node:path';
import {log as appLog} from './log.js';
import {aiNeed} from './ai-needed.js';   // an AI that cannot run: its reason and the AI to go back to (owner, 8 Dec 2026)

// Demo mode (look-around, screenshots): a made-up bank, nothing read from disk.
const DEMO_VIEW = {main: {name: 'Ada Example', roles: 2, skills: 'AWS, Terraform'},
  sources: [{id: 'demo1', kind: 'cv', name: 'Data and ML CV', addedAt: '2026-10-08T09:00:00Z', stale: false, roles: 3, added: 2,
    onlyHere: [{company: 'Gamma', title: 'Data Engineer', period: '2018 – 2019'}]}],
  roles: [{company: 'Acme', title: 'Site Reliability Engineer', period: '2024 – Present', place: 'Zurich', bullets: [
    {text: 'Cut monitoring costs by **50%** with Datadog.', from: 'Main CV'}, {text: 'Built Spark pipelines for 2 TB of logs a day.', from: 'Data and ML CV'}]},
    {company: 'Beta', title: 'Developer', period: '2020 – 2023', place: 'Remote', bullets: [{text: 'Built APIs in Node.js.', from: 'Main CV'}]}],
  extraSkills: 'CI/CD, Spark', added: [{id: 'demo1', kind: 'skill', text: 'Kafka'}, {id: 'demo2', kind: 'correction', text: 'Python: 3 years'}]};
import {openOrThrow} from './open-outside.js';

const DEMO_ASKED = {total: 60, items: [{name: 'Go', jobs: 14}, {name: 'PostgreSQL', jobs: 11}, {name: 'Azure', jobs: 9}, {name: 'Ansible', jobs: 6}, {name: 'Redis', jobs: 5}]};
const DEMO_TOLD = [{kind: 'bullet', text: 'Ran on-call for 40 services', job: 0, role: 0, where: 'Site Reliability Engineer · Acme'}, {kind: 'skill', text: 'Go', job: -1, role: -1, where: ''},
  {kind: 'other', text: 'Trained two juniors', job: -1, role: -1, where: ''}];

export function registerExperienceHandlers({DEMO, dialog, getWindow, ipcMain, shell, storage}) {
  registerLinkedinImportHandlers({DEMO, ipcMain, shell, storage, getWindow});   // Import from LinkedIn (Profile → Experience's sibling): lib/linkedin-import-handlers.js
  const ai = () => ({apiKey: storage.secret('ANTHROPIC_API_KEY'), client: claudeCode.client(storage)});
  const noAi = () => { const {apiKey, client} = ai(); return !apiKey && !client; };
  ipcMain.handle('experienceGet', () => (DEMO ? DEMO_VIEW : experience.view(storage)));
  // The window is told each step as it happens ('experienceStep'), so a minute of reading is never a silent wait.
  const step = (what, extra = {}) => { const win = getWindow(); if (win && !win.isDestroyed()) win.webContents.send('experienceStep', {what, ...extra}); };
  const withChanges = (before, ok = true, extra = {}) => { const view = experience.view(storage); return {ok, ...view, changes: experience.viewChanges(before, view), ...extra}; };
  ipcMain.handle('experienceAddCv', async () => {
    if (noAi()) return aiNeed(storage) || {ok: false, error: 'Choose your AI in Settings → Connections → AI first.'};
    if (!experience.view(storage).main) return {ok: false, error: 'Read your main CV first (CV → Read my CV PDF): other versions are compared with it.'};
    // Why (3 Nov 2026, #3055): at the limit the person is told before the file picker, not refused after choosing a PDF.
    if (experience.atLimit(storage)) return withChanges(experience.view(storage), false, {error: experience.LIMIT_ERROR});
    const picked = await dialog.showOpenDialog(getWindow(), {title: t('native.chooseOtherCvs'), filters: [{name: 'PDF', extensions: ['pdf']}], properties: ['openFile', 'multiSelections']});
    if (picked.canceled || !picked.filePaths.length) return {ok: false, cancelled: true};
    const before = experience.view(storage), results = [];
    for (const [index, file] of picked.filePaths.entries()) {
      const name = path.basename(file).replace(/\.pdf$/i, ''), where = {name, index: index + 1, total: picked.filePaths.length};
      try {
        if (!fs.statSync(file).isFile()) throw new Error('That is not a file.');
        const source = await experience.addCv(storage, file, name, {...ai(), onStep: what => step(what, where)});
        appLog('experience', 'CV version added', {id: source.id, roles: source.cv.jobs.length, matched: source.match.filter(m => m.mainJob >= 0).length,
          extraBullets: source.match.reduce((n, m) => n + m.newBullets.length, 0), usd: source.usd});
        results.push({name, ok: true});
        step('done', where);
      } catch (error) { results.push({name, ok: false, error: error.message}); step('failed', {...where, error: error.message}); }
    }
    const ok = results.some(r => r.ok);
    return withChanges(before, ok, {results, ...(ok ? {} : {error: results.map(r => `${r.name}: ${r.error}`).join(' ')})});
  });
  ipcMain.handle('experienceAddLinkedin', async () => {
    if (noAi()) return aiNeed(storage) || {ok: false, error: 'Choose your AI in Settings → Connections → AI first.'};
    if (!experience.view(storage).main) return {ok: false, error: 'Read your main CV first (CV → Read my CV PDF): LinkedIn is compared with it.'};
    const picked = await dialog.showOpenDialog(getWindow(), {title: t('native.chooseLinkedin'), filters: [{name: t('native.linkedinFilter'), extensions: ['zip', 'pdf']}], properties: ['openFile']});
    if (picked.canceled || !picked.filePaths[0]) return {ok: false, cancelled: true};
    try {
      const before = experience.view(storage);
      const source = await experience.addLinkedin(storage, picked.filePaths[0], {...ai(), onStep: what => step(what, {name: 'LinkedIn', index: 1, total: 1})});
      appLog('experience', 'LinkedIn export added', {id: source.id, roles: source.cv.jobs.reduce((n, j) => n + j.roles.length, 0), matched: source.match.filter(m => m.mainJob >= 0).length,
        extraBullets: source.match.reduce((n, m) => n + m.newBullets.length, 0), skills: source.cv.skills ? source.cv.skills.split(',').length : 0, usd: source.usd});
      return withChanges(before);
    } catch (error) { return {ok: false, error: error.message}; }
  });
  ipcMain.handle('experienceRemove', (_, id) => {
    const before = experience.view(storage);
    const ok = experience.remove(storage, id);
    if (ok) appLog('experience', 'source removed', {id: String(id)});
    return withChanges(before, ok, {removed: before.sources.find(s => s.id === String(id))?.name || ''});
  });
  // "Use in my CVs" (Insights PR 2, renderer/skill-entries.js): the skills become "Added by you" entries; the main CV file is never edited.
  ipcMain.handle('experienceAddSkills', (_, skills) => {
    const before = experience.view(storage), list = (Array.isArray(skills) ? skills : []).map(skill => String(skill || '').trim()).filter(Boolean).slice(0, 10);
    if (!list.length) return {ok: false, error: 'No skills to add.'};
    if (DEMO) return {ok: true, ...before};
    try { for (const skill of list) added.addSkill(storage, skill); } catch (error) { return {ok: false, error: error.message}; }
    appLog('experience', 'skills added by you', {count: list.length});
    return withChanges(before);
  });
  ipcMain.handle('experienceRemoveAdded', (_, id) => (DEMO ? {ok: true, ...experience.view(storage), added: DEMO_VIEW.added.filter(item => item.id !== String(id))} : withChanges(experience.view(storage), added.removeAdded(storage, id))));
  // "Tell the AI what you have done" (owner, 12 Dec 2026): reads only, the window shows each line; experienceSaveFacts saves the ones the person left in.
  ipcMain.handle('experienceTell', async (_, said) => {
    const text = String(said || '').trim().slice(0, 4000);
    if (!text) return {ok: true, facts: []};
    if (DEMO) return {ok: true, facts: DEMO_TOLD};
    if (noAi()) return aiNeed(storage) || {ok: false, error: 'Choose your AI in Settings → Connections → AI first.'};
    const main = baseCv(storage);
    if (!main) return {ok: false, error: 'Read your main CV first (CV → Read my CV PDF): what you write is compared with it.'};
    try {
      const {profile} = await strategy.profileTexts(storage);
      const found = await tailorRequest.newFacts(text, {cv: experience.withExtras(storage, main), profile, ...ai(), about: 'told'});
      appLog('experience', 'what the person wrote was read', {facts: found.facts.length, usd: found.usd});
      return {ok: true, facts: found.facts};
    } catch (error) { return {ok: false, error: error.message}; }
  });
  ipcMain.handle('experienceSaveFacts', (_, facts) => {
    if (DEMO) return {ok: true, ...DEMO_VIEW};
    const before = experience.view(storage), main = baseCv(storage);
    if (!main || !Array.isArray(facts) || !facts.length) return {ok: false, error: 'Nothing to add.'};
    const failed = [];   // each line on its own: one that cannot be saved (its job left the main CV, the limit) never hides the ones that were
    for (const fact of facts) { try { tailorRequest.saveFacts(storage, main, [fact]); } catch (error) { failed.push({fact, error: error.message}); } }
    appLog('experience', 'lines added by you', {count: facts.length - failed.length, failed: failed.length});
    return withChanges(before, true, {failed});
  });
  // "Jobs you match often ask for these": jobs = what each of the window's best jobs asks for (renderer/pages/experience-grow.js bestAsks).
  ipcMain.handle('experienceAsked', async (_, jobs) => {
    if (DEMO) return DEMO_ASKED;
    const main = baseCv(storage);
    if (!main || !Array.isArray(jobs)) return {total: 0, items: []};
    const person = async () => `${JSON.stringify(experience.withExtras(storage, main))}\n${(await strategy.profileTexts(storage)).profile}`;
    return jobsAskFor.asked(storage, jobs, person, {...ai(), log: appLog});
  });
  ipcMain.handle('experienceAnswer', (_, name, mine) => {
    if (DEMO) return {ok: true, ...DEMO_VIEW, added: [...DEMO_VIEW.added, ...(mine ? [{id: name, kind: 'skill', text: name}] : [])]};
    const before = experience.view(storage);
    try { if (mine) added.addSkill(storage, name); else jobsAskFor.never(storage, name); } catch (error) { return {ok: false, error: error.message}; }
    appLog('experience', 'what jobs ask for: answered', {mine: !!mine});
    return withChanges(before);
  });
  ipcMain.handle('experienceRematch', async () => {
    if (noAi()) return aiNeed(storage) || {ok: false, error: 'Choose your AI in Settings → Connections → AI first.'};
    try {
      const before = experience.view(storage);
      const done = await experience.rematchStale(storage, {...ai(), onStep: what => step(what, {name: 'your other versions', index: 1, total: 1})});
      appLog('experience', 'matched again', {sources: done});
      return withChanges(before);
    } catch (error) { return {ok: false, error: error.message}; }
  });
  // Connect with LinkedIn (identity only: name, email, LinkedIn id). The app keeps who it is, never a token (lib/linkedin-oauth.js).
  ipcMain.handle('linkedinStatus', () => (DEMO ? null : storage.settings().linkedin || null));
  ipcMain.handle('linkedinConnect', async () => {
    if (DEMO) return {ok: false, error: 'Not available in the demo.'};
    const signedIn = await linkedinOAuth.connect(url => openOrThrow(shell, url));
    if (!signedIn.ok) return signedIn;
    const connection = linkedinOAuth.kept(signedIn);
    storage.saveSettings({linkedin: connection});
    appLog('linkedin', 'connected');   // that it happened, never who
    return {ok: true, ...connection};
  });
  ipcMain.handle('linkedinDisconnect', () => { linkedinOAuth.cancel(); storage.saveSettings({linkedin: null}); appLog('linkedin', 'disconnected'); return {ok: true}; });
}
