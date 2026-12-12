// Profile → Experience: the three cards that make what tailoring knows grow (owner, 12 Dec 2026, "Yes, this design", sketch 5): say it in your own words, say yes to what your
// best jobs often ask for, and the technologies as one list. Everything joins "Added by you" (lib/experience-added.js), never the main CV. Nothing is saved before the person
// has seen it as a line; "No" is kept, so it is not asked again. What jobs ask for is the app's reading (lib/jobs-ask-for.js), this page only draws it.
// Guarded by test/unit/renderer/experience-grow.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {aiWriting} from '../ai-writing.js';
import {chip, el} from '../components.js';
import {chipsInput} from '../edit-controls.js';
import {message} from './core.js';
import {targetJobs} from '../skill-entries.js';
import {showOnTab} from './tab-part.js';

const FIRST = 3;   // rows of "jobs often ask for" shown before "Show the other N"
const button = (label, run, className = 'secondary') => { const node = Object.assign(el('button', className, label), {type: 'button'}); node.addEventListener('click', () => run(node)); return node; };
const words = text => String(text || '').split(',').map(word => word.trim()).filter(Boolean);
const safely = run => run().catch(error => ({ok: false, error: error.message}));

/** The technologies Experience holds, each once: [{text, id}]; id: the person added it, so it can be taken out here (the CV's own are changed in the CV). */
export function technologies(view) {
  const added = (view.added || []).filter(item => item.kind === 'skill'), seen = new Set(), out = [];
  for (const item of [...words(view.main?.skills).map(text => ({text})), ...words(view.extraSkills).map(text => ({text})), ...added.map(({id, text}) => ({id, text}))]) {
    if (seen.has(item.text.toLowerCase())) continue;
    seen.add(item.text.toLowerCase());
    out.push(item);
  }
  return out;
}

/** What each of the person's best jobs asks for, best job first: the score's "nowhere" requirements and the skills read from the posting. Jobs that say neither are left out. */
export const bestAsks = jobs => targetJobs(jobs).sort((a, b) => b.fit - a.fit)
  .map(job => [...(job.skills || []), ...(job.fit_detail?.evidence?.requirements || []).filter(item => item.shown_in === 'nowhere').map(item => item.what)]).filter(asks => asks.length).slice(0, 60);

/** "Tell the AI what you have done": the words are read, each new line is shown, and only the lines left are saved. saved(view): the page shows the new bank. */
export function tellCard(body, {saved}) {
  if (body.querySelector('textarea')) return;   // drawn once: coming back to the tab keeps the words typed
  const box = Object.assign(el('textarea', 'letter-text'), {rows: 3, placeholder: t('pagesGrow.tellExample'), maxLength: 4000});
  box.setAttribute('aria-label', t('pagesGrow.tell'));
  const found = el('div', 'grow-found'), actions = el('div', 'inline grow-actions'), said = el('p', 'message');
  const say = (text, kind = '') => { said.className = `message ${kind}`.trim(); said.textContent = text; };
  const start = () => { found.replaceChildren(); box.readOnly = false; actions.replaceChildren(button(t('pagesGrow.addExperience'), read, 'primary'), el('span', 'muted small', t('pagesGrow.checkFirst'))); };
  const check = facts => {
    let left = facts;
    const save = button('', async node => {
      node.disabled = true;
      const answer = await safely(() => window.pilot.experienceSaveFacts(left));
      if (!answer.ok) { node.disabled = false; say(answer.error, 'error'); return; }
      if (answer.failed?.length) {   // the saved lines go, the ones that were not stay with the reason
        if (answer.failed.length < left.length) saved(answer);
        left = answer.failed.map(each => each.fact);
        node.disabled = false;
        draw();
        say(answer.failed[0].error, 'error');
        return;
      }
      box.value = '';
      start();
      say(t('pagesGrow.savedLines', {count: left.length}), 'ok');
      saved(answer);
    }, 'primary');
    const draw = () => {
      if (!left.length) { start(); return; }
      const list = el('ul', 'item-rows');
      list.append(...left.map(fact => {
        const row = el('li'), name = el('div', 'item-words');
        name.append(el('b', '', fact.text), el('span', 'muted', fact.where || t(fact.kind === 'skill' ? 'pagesGrow.aTechnology' : 'pagesGrow.noRole')));
        row.append(name, button(t('pagesGrow.leaveOut'), () => { left = left.filter(each => each !== fact); draw(); }, 'secondary item-action'));
        return row;
      }));
      found.replaceChildren(el('h4', '', t('pagesGrow.newLines')), list);
      save.textContent = t('pagesGrow.saveLines', {count: left.length});
    };
    draw();
    box.readOnly = true;
    actions.replaceChildren(save, button(t('pagesGrow.changeWords'), start));
  };
  const read = async () => {
    const text = box.value.trim();
    if (!text) { box.focus(); return; }
    say('');
    actions.querySelectorAll('button').forEach(each => { each.disabled = true; });
    box.readOnly = true;
    const stop = aiWriting(box, {title: t('pagesGrow.reading'), note: t('pagesGrow.checkFirst')});
    const answer = await safely(() => window.pilot.experienceTell(text));
    stop();
    start();
    if (!answer.ok) say(answer.error, 'error'); else if (answer.facts.length) check(answer.facts); else say(t('pagesGrow.nothingNew'));
  };
  start();
  body.replaceChildren(box, found, actions, said);
}

/** "Jobs you match often ask for these": one row each with its count, I know this / No. asked: {total, items: [{name, jobs}]}. The card is hidden when there is nothing to ask. */
export function askedCard(panel, body, asked, {saved}) {
  let left = asked?.items || [], all = false;
  const draw = () => {
    showOnTab(panel, left.length > 0);
    panel.dataset.summary = left.map(item => item.name).join(', ');
    const list = el('ul', 'item-rows');
    list.append(...(all ? left : left.slice(0, FIRST)).map(item => {
      const row = el('li'), name = el('div', 'item-words');
      name.append(el('b', '', item.name), el('span', 'muted', t('pagesGrow.inJobs', {count: item.jobs, total: asked.total})));
      const answer = mine => async node => {
        node.disabled = true;
        const result = await safely(() => window.pilot.experienceAnswer(item.name, mine));
        if (!result.ok) { node.disabled = false; message('exp-asked-message', result.error, 'error'); return; }
        left = left.filter(each => each !== item);
        draw();
        if (mine) saved(result);
      };
      const yes = button(t('pagesGrow.iKnowThis'), answer(true), 'secondary item-action'), no = button(t('pagesStatus.no'), answer(false), 'secondary item-action');
      yes.setAttribute('aria-label', t('pagesGrow.iKnowName', {name: item.name}));
      no.setAttribute('aria-label', t('pagesGrow.noName', {name: item.name}));
      row.append(name, yes, no);
      return row;
    }));
    body.replaceChildren(list, ...(!all && left.length > FIRST ? [button(t('pagesGrow.showOther', {count: left.length - FIRST}), () => { all = true; draw(); })] : []));
  };
  draw();
}

/** "Technologies you have used": the CV's, the other versions' and the person's own as chips; only their own can be taken out here. One typed is saved at once (a card here has no Save of its own). */
export function techCard(panel, body, view, {saved, remove}) {
  const items = technologies(view), list = el('div', 'chip-list');
  panel.dataset.summary = items.slice(0, 6).map(item => item.text).join(', ');
  list.append(...items.map(item => chip(item.text, item.id ? {onRemove: () => remove(item.id)} : {title: t('pagesGrow.fromCv')})));
  const shown = items.length ? list : el('p', 'muted', t('pagesGrow.noTechnologies'));
  const open = () => {
    body.dataset.adding = '1';   // stays open when the card is drawn again with what was just added
    const field = chipsInput([], {ariaLabel: t('pagesGrow.addTechnologies'), split: words, onChange: async typed => {
      if (!typed.length) return;
      const answer = await safely(() => window.pilot.experienceAddSkills(typed));
      message('exp-tech-message', answer.ok ? '' : answer.error, answer.ok ? '' : 'error');
      if (answer.ok) saved(answer);
    }});
    body.replaceChildren(shown, field.node);
    field.node.querySelector('input').focus?.();
  };
  if (body.dataset.adding === '1') { open(); return; }
  const row = el('div', 'inline grow-actions');
  row.append(button(t('pagesGrow.addTechnologies'), open));
  body.replaceChildren(shown, row);
}
