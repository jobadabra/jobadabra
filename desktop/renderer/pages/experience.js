// Settings → Profile → Experience: the sources of what tailoring knows about the person (the main CV, other CV versions) and, per job,
// the facts they add. Data and AI match: lib/experience.js (IPC experienceGet / AddCv / Remove / Rematch). Guarded by test/unit/main/experience-page.test.js.
import {counted as countedLabel} from './page-counts.js';
import '../../i18n/screens-pages.js';
import {confirmPopup} from '../own-popup.js';
import {t} from '../../i18n/index.js';
import {plainError} from '../run-warnings.js';
import {el, pill, tile} from '../components.js';
import {icon} from '../icons.js';
import {$, message, runWhen} from './core.js';
import {settingDone, settingSaved} from '../setting-save.js';
import {shared} from './shared.js';
import {loadExperienceProfile} from './experience-profile.js';
import {swr} from '../swr.js';
import {askedCard, bestAsks, techCard, tellCard} from './experience-grow.js';

const SOURCES = {card: 'experience-sources'};   // where a click on this page's pop-ups leads

const plural = (n, word) => countedLabel(word, n);

// One source row: its name and what it adds, then its action. The main CV is the reference and is replaced on the CV tab.
export function sourceRow(source) {
  const row = el('li');
  const words = el('div', 'item-words');
  const name = el('b', '', source.name);
  name.append(' ', source.reference ? pill(t('pagesEmployers.reference'), 'info') : source.stale ? pill(t('pagesEmployers.needsMatching'), 'warn', {title: t('pagesEmployers.mainChanged')}) : pill(source.added ? `+${plural(source.added, 'detail')}` : t('pagesProfile.nothingNew'), source.added ? 'good' : 'neutral'));
  words.append(name);
  const meta = source.reference ? t('pagesDynamicExperience.m141', {"plural": plural(source.roles, 'job role')}) : t('pagesShortActivity.m122', {"plural": plural(source.roles, 'job role'), "when": runWhen(source.addedAt)});
  words.append(el('span', 'muted', meta));
  row.append(tile(source.reference ? 'file' : source.kind === 'linkedin' ? 'link' : 'layers', source.reference ? 'info' : 'signal'), words);
  return row;
}

// One job as a Work history row (mockup 09, owner 18 Oct 2026: a neutral initial tile, no logos, no skill chips): company and role, dates · place, and
// "+N details" when other CV versions add facts to it, which opens the bullets (each extra one names its version). It never looks like another job.
export function roleBlock(role) {
  const extras = role.bullets.filter(b => b.from !== 'Main CV').length;
  const box = el('details', 'exp-role exp-job');
  const head = el('summary');
  const who = el('div', 'job-who'), when = el('span', 'muted small job-when', [role.period, role.place].filter(Boolean).join(' · '));
  who.append(el('b', '', role.company || role.title), el('span', 'small', role.company ? role.title : ''));
  head.append(el('span', 'job-initial', String(role.company || role.title || '?').trim().charAt(0).toUpperCase()), who, when);
  if (extras) head.append(pill(`+${plural(extras, 'detail')}`, 'good', {title: t('pagesDynamicExperience.m142', {"plural": plural(extras, 'detail')})}));
  const left = role.dropped || [];   // Why (3 Nov 2026, #3057, Windows tester): a job takes at most `maxExtra` extra details and the rest were dropped without a word
  if (left.length) head.append(pill(t('pagesDynamicExperience.m143', {"length": left.length}), 'warn', {title: t('pagesEmployers.moreDetails')}));
  head.append(icon('chevron', 'icon job-chevron'));
  const list = el('ul');
  for (const bullet of role.bullets) {
    const item = el('li', '', bullet.text.replace(/\*\*/g, ''));
    if (bullet.from !== 'Main CV') item.append(' ', pill(bullet.from, 'good'));
    list.append(item);
  }
  if (left.length) {
    const cap = role.maxExtra ? t('pagesDynamicExperience.m144', {"maxExtra": role.maxExtra}) : t('pagesDynamicExperience.limitedExtras');   // the cap comes from lib/experience.js with the view; no second copy of the number here
    list.append(el('li', 'muted', t('pagesDynamicExperience.m145', {"cap": cap, "value2": left.length === 1 ? t('pagesDynamicExperience.oneIs') : t('pagesDynamicExperience.theseAre', {count: left.length})})));
    for (const bullet of left) { const item = el('li', 'muted', bullet.text.replace(/\*\*/g, '')); item.append(' ', pill(bullet.from, 'warn')); list.append(item); }
  }
  box.append(head, list);   // the "+N details" pill says where they come from (its title); each extra bullet names its version
  return box;
}

// The sources as one line, for the folded Experience sources card: "Main CV + LinkedIn + 2 other CV versions".
export function sourcesSummary(view) {
  if (!view?.main) return t('pagesFieldsStatus.mainNotRead');
  const cvs = view.sources.filter(source => source.kind !== 'linkedin').length;
  return [t('pagesCommon.mainCv'), ...(view.sources.some(source => source.kind === 'linkedin') ? ['LinkedIn'] : []), ...(cvs ? [t('pagesDynamicExperience.m146', {"cvs": cvs, count: cvs})] : [])].join(' + ');
}

// Roles another version has and the main CV does not: listed, never added (a tailored CV keeps the main CV's jobs). Stale matches are left out.
export function onlyHereBlock(sources) {
  const items = sources.filter(source => !source.stale).flatMap(source => source.onlyHere.map(role => ({...role, from: source.name})));
  if (!items.length) return null;
  const box = el('details', 'exp-role');
  const head = el('summary');
  head.append(el('b', '', t('pagesEmployers.notMain')), ' ', pill(String(items.length), 'warn', {title: t('pagesEmployers.rolesOther')}));
  const list = el('ul');
  for (const role of items) {
    const item = el('li', '', [role.title, role.company, role.period].filter(Boolean).join(' · '));
    item.append(' ', pill(role.from, 'neutral'));
    list.append(item);
  }
  box.append(head, el('p', 'muted small', t('pagesEmployers.keepMainRoles')), list);
  return box;
}

// The other versions (CV files, LinkedIn) as one box that opens and closes: its rows keep Match again and Remove. It stays open unless the person closes it.
let versionsOpen = true;
export function versionsBlock(rows, count) {
  const box = el('details', 'exp-role');
  box.open = versionsOpen;
  box.addEventListener('toggle', () => { versionsOpen = box.open; });
  const head = el('summary');
  head.append(el('b', '', t('pagesProfile.otherVersions')), ' ', pill(String(count), 'neutral'));
  const list = el('ul', 'item-rows');
  list.append(...rows);
  box.append(head, list);
  return box;
}

// What an add, a removal or a match again did to the profile, in plain words. A removal only stops offering what came from that version:
// tailoring reads the other versions at use time (withExtras), so nothing was copied into the main CV and nothing is left behind.
export function changeLines(answer) {
  const c = answer.changes || {}, lines = [], list = items => items.slice(0, 8).join(', ') + (items.length > 8 ? t('pagesShortActivity.m123', {"value1": items.length - 8}) : '');
  const done = (answer.results || []).filter(r => r.ok).map(r => r.name), failed = (answer.results || []).filter(r => !r.ok);
  if (done.length) lines.push([t('pagesShortActivity.m124', {"value1": done.length === 1 ? `“${done[0]}”` : plural(done.length, 'version')}), 'good']);
  for (const r of failed) lines.push([t('pagesDynamicExperience.m147', {"name": r.name, "plainError": plainError(r.error)}), 'bad']);
  if (answer.removed) lines.push([t('pagesShortActivity.m125', {"removed": answer.removed}), 'neutral']);
  if (c.details > 0) lines.push([t('pagesDynamicExperience.m148', {"plural": plural(c.details, 'more detail')}), 'good']);
  if (c.details < 0) lines.push([t('pagesDynamicExperience.m149', {"plural": plural(-c.details, 'detail')}), 'neutral']);
  if (c.skillsAdded?.length) lines.push([t('pagesDynamicExperience.m150', {"list": list(c.skillsAdded)}), 'good']);
  if (c.skillsRemoved?.length) lines.push([t('pagesDynamicExperience.m151', {"list": list(c.skillsRemoved)}), 'neutral']);
  if (c.newRoles?.length) lines.push([t('pagesDynamicExperience.m152', {"list": list(c.newRoles)}), 'warn']);
  if (c.goneRoles?.length) lines.push([t('pagesDynamicExperience.m153', {"list": list(c.goneRoles)}), 'neutral']);
  const changed = c.details || c.skillsAdded?.length || c.skillsRemoved?.length || c.newRoles?.length || c.goneRoles?.length;
  if (!changed && (done.length || answer.removed)) lines.push([done.length ? t('pagesFieldsStatus.sameMain') : t('pagesFieldsStatus.noUnique'), 'neutral']);
  if (answer.removed) lines.push([t('pagesFieldsStatus.mainUnchanged'), 'neutral']);
  return lines;
}
export function showChanges(answer) {
  const lines = answer.ok === false && !answer.results ? [] : changeLines(answer);
  if (!lines.length) { $('exp-changes').replaceChildren(); return; }
  const box = el('details', 'exp-role');
  box.open = true;
  const head = el('summary');
  head.append(el('b', '', t('pagesEmployers.profileChanged')));
  const list = el('ul');
  for (const [text, tone] of lines) { const item = el('li', '', text); if (tone === 'bad') item.append(' ', pill(t('pagesCommon.notAdded'), 'bad')); list.append(item); }
  box.append(head, list);
  $('exp-changes').replaceChildren(box);
}

export function showExperience(view) {
  window.dispatchEvent(new Event('experience-changed'));   // Why (#2397, Gitar): Focus and the Jobs bar read the bank once; they read it again when this page shows a new one
  const rows = view.sources.map(sourceRow);
  for (const [i, source] of view.sources.entries()) {
    const row = rows[i];
    if (source.stale) {
      const again = Object.assign(el('button', 'secondary item-action', t('pagesProfile.matchAgain')), {type: 'button'});
      again.addEventListener('click', () => run(again, () => window.pilot.experienceRematch()));
      row.append(again);
    }
    const button = Object.assign(el('button', 'link item-action', t('pagesCommon.remove')), {type: 'button', title: t('pagesEmployers.stopDrawing')});
    button.addEventListener('click', async () => {
      // Why (3 Nov 2026, #3056, Windows tester): Localized display keys preserve this rule: a press deleted at once, and the rows move up after each removal, so a second press hit the next version. It asks first, in the app's own pop-up, and names the version; the pop-up has its own name in the pop-up counts (15 Dec 2026).
      if (!await confirmPopup(t('pagesDynamicExperience.m154', {"name": source.name}), t('ownPopup.remove'), {danger: true, popup: 'remove-experience-source'})) return;
      button.disabled = true;
      const answer = await window.pilot.experienceRemove(source.id).catch(error => ({ok: false, error: error.message}));
      if (answer.ok) { showExperience(answer); showChanges(answer); } else button.disabled = false;
      settingDone({...answer, error: answer.error || t('pagesEmployers.removeFailed')}, {target: SOURCES});
    });
    row.append(button);
  }
  $('exp-sources').replaceChildren(...(view.main ? [sourceRow({reference: true, name: t('pagesCommon.mainCv'), roles: view.main.roles})] : [el('li', 'muted', t('pagesEmployers.readMainFirst'))]));
  const removeAdded = async id => {
    const answer = await window.pilot.experienceRemoveAdded(id).catch(error => ({ok: false, error: error.message}));
    if (answer.ok) showExperience(answer);
    settingDone({...answer, error: answer.error || t('pagesEmployers.removeFailed')}, {target: SOURCES});
  };
  $('exp-versions').replaceChildren(...(view.sources.length ? [versionsBlock(rows, view.sources.length)] : []), ...addedBlock(view.added, removeAdded));
  techCard($('setting-experience-tech'), $('exp-tech'), view, {saved: grown, remove: removeAdded});
  const extras = view.roles.reduce((n, r) => n + r.bullets.filter(b => b.from !== 'Main CV').length, 0);
  $('exp-count').textContent = view.roles.length ? `${plural(view.roles.length, 'role')}${extras ? t('pagesDynamicExperience.m155', {"plural": plural(extras, 'detail')}) : ''}` : '';
  $('setting-experience-sources').dataset.summary = sourcesSummary(view);   // the folded card's one line (profile-fold.js)
  const notInMain = onlyHereBlock(view.sources);
  $('exp-roles').replaceChildren(...(view.roles.length ? view.roles.map(role => roleBlock({...role, maxExtra: view.maxExtra})) : [el('p', 'muted', t('pagesEmployers.noMainRead'))]), ...(notInMain ? [notInMain] : []));
  $('exp-add').disabled = $('exp-add-linkedin').disabled = !view.main;
}

// "Added by you" (Insights PR 2, lib/experience-added.js): the skills, bullets and corrections the person added after an insight, each removable.
// The main CV is not changed by any of them. Hidden when there are none.
export function addedBlock(items, remove) {
  if (!items?.length) return [];
  const KIND = {skill: t('pagesFieldsStatus.skill'), bullet: t('pagesFieldsStatus.detail'), correction: t('pagesFieldsStatus.correction')};
  const list = el('ul', 'item-rows');
  for (const item of items) {
    const row = el('li'), words = el('div', 'item-words');
    const name = el('b', '', item.text);
    name.append(' ', pill(KIND[item.kind] || t('pagesProfile.added'), 'info'));
    words.append(name, el('span', 'muted', t('pagesEmployers.mayUse')));
    const button = Object.assign(el('button', 'secondary item-action', t('pagesCommon.remove')), {type: 'button'});
    button.addEventListener('click', async () => {
      // Why (3 Nov 2026, #3056): the same one-press delete as a CV version's Remove, so it also asks first, in the app's own pop-up, which has its own name in the pop-up counts since 15 Dec 2026
      if (!await confirmPopup(t('pagesDynamicExperience.m156', {"text": item.text}), t('ownPopup.remove'), {danger: true, popup: 'remove-experience-item'})) return;
      button.disabled = true; remove(item.id);
    });
    row.append(tile('user', 'signal'), words, button);
    list.append(row);
  }
  return [el('h4', '', t('pagesProfile.addedByYou')), list];
}

// The words for one live step from the app (experienceStep): which file of how many, and what it is doing now.
export function stepText({what, name, index, total}) {
  const of = total > 1 ? t('pagesDynamicExperience.position', {index, total}) : '';
  if (what === 'reading') return t('pagesShortActivity.m126', {"name": name, "of": of});
  if (what === 'comparing') return t('pagesDynamicExperience.m157', {"name": name, "of": of});
  if (what === 'done') return t('pagesShortActivity.m127', {"name": name, "of": of});
  return t('pagesDynamicExperience.m158', {"name": name, "of": of});
}

async function run(button, action) {
  button.classList.add('busy'); document.querySelectorAll('#setting-experience-sources button').forEach(b => { b.disabled = true; });
  $('exp-changes').replaceChildren();
  message('exp-message', t('pagesProfile.waitingFile'), 'waiting');
  const answer = await action().catch(error => ({ok: false, error: error.message}));
  button.classList.remove('busy'); document.querySelectorAll('#setting-experience-sources button').forEach(b => { b.disabled = false; });
  if (answer.ok) { message('exp-message', t('pagesEmployers.canUseNow'), 'ok'); showExperience(answer); showChanges(answer); }
  else { message('exp-message', answer.cancelled ? '' : answer.error || t('pagesCommon.didNotWork'), answer.cancelled ? '' : 'error'); if (answer.results) showChanges(answer); }
}

// "Connect with LinkedIn": who you are on LinkedIn (name, email), not your experience (that comes from the export above). Never a token kept.
const OWN = [['first_name', 'givenName'], ['last_name', 'familyName'], ['email', 'email']];
export function showLinkedin(status) {
  const line = $('exp-linkedin-line');
  const button = (text, className, onClick, glyph) => {
    const node = Object.assign(el('button', className, glyph ? null : text), {type: 'button'});
    if (glyph) { node.className = `${className} with-icon`; node.append(icon(glyph), el('span', '', text)); }
    node.addEventListener('click', () => onClick(node));
    return node;
  };
  if (!status) {
    line.replaceChildren(button(t('pagesProfile.connectLinkedin'), 'secondary', async node => {
      node.classList.add('busy'); node.disabled = true;
      message('exp-message', t('pagesEmployers.waitingLinkedin'));
      const answer = await window.pilot.linkedinConnect().catch(error => ({ok: false, error: error.message}));
      node.classList.remove('busy'); node.disabled = false;
      if (answer.ok) { message('exp-message', t('pagesProfile.connected'), 'ok'); showLinkedin(answer); }
      else message('exp-message', answer.error || t('pagesCommon.didNotWork'), 'error');
    }, 'link'), el('span', 'muted small', t('pagesEmployers.nameEmailOnly')));
    return;
  }
  line.replaceChildren(pill(t('pagesProfile.linkedinConnected'), 'good'), el('span', '', ` ${status.name || ''}${status.email ? ` · ${status.email}` : ''}`),
    button(t('pagesProfile.useNameEmail'), 'secondary', async node => {
      node.disabled = true;
      const contact = await window.pilot.contact().catch(() => ({}));
      const filled = [];
      for (const [key, own] of OWN) if (status[own] && !String(contact?.[key] || '').trim()) {
        const saved = await window.pilot.saveContactField(key, status[own]).catch(() => ({ok: false}));
        if (saved?.ok) filled.push(key.replace('_', ' '));
      }
      node.disabled = false;
      settingSaved(filled.length ? {body: t('pagesDynamicExperience.m159', {"value1": filled.join(', ')}), target: SOURCES} : {title: t('pagesProfile.detailsHave'), target: SOURCES});
    }),
    button(t('pagesProfile.disconnect'), 'link', async node => { node.disabled = true; const answer = await window.pilot.linkedinDisconnect().catch(error => ({ok: false, error: error.message})); if (answer?.ok) showLinkedin(null); else node.disabled = false; settingDone(answer, {target: SOURCES}); }));
}

// What the best jobs ask for and Experience lacks (experience-grow.js); read again after something was added, so it is not asked about any more.
function loadAsked() {
  const jobs = shared.allJobs?.length ? Promise.resolve({jobs: shared.allJobs}) : window.pilot.jobs();
  return jobs.then(found => window.pilot.experienceAsked(bestAsks(found.jobs || []))).then(asked => askedCard($('setting-experience-asked'), $('exp-asked'), asked, {saved: showExperience})).catch(() => {});
}
const grown = view => { showExperience(view); loadAsked(); };

export async function loadExperience() {
  tellCard($('exp-tell'), {saved: grown});
  loadAsked();
  loadExperienceProfile();   // Professional summary and Strengths, from the Profile page
  showLinkedin(await window.pilot.linkedinStatus().catch(() => null));
  message('exp-message', '');
  await swr('experience', async () => ({ok: true, view: await window.pilot.experienceGet()}), {paint: answer => { if (answer.view) showExperience(answer.view); }});
}

export function initExperience() {
  window.pilot.onExperienceStep?.(step => message('exp-message', stepText(step), step.what === 'reading' || step.what === 'comparing' ? 'waiting' : step.what === 'failed' ? 'error' : 'ok'));
  $('exp-add-linkedin').addEventListener('click', () => run($('exp-add-linkedin'), () => window.pilot.experienceAddLinkedin()));
  $('exp-add').addEventListener('click', () => run($('exp-add'), () => window.pilot.experienceAddCv()));
}
