// The OpenRouter card's optional Model menu (Settings → Connections → AI; owner, 14 Dec 2026: default Claude Haiku / Sonnet / Opus per step, plus one optional
// menu that replaces all three). OpenRouter's public list is read when the menu is opened, never before, and searched in the shared menu (components.js openMenu).
// The pick is saved by the main process, which checks it against the same list (lib/openrouter-model-handlers.js). Guarded by test/unit/renderer/ai-engines-choice.test.js.
import '../../i18n/ai-engines.js';
import {t} from '../../i18n/index.js';
import {el, openMenu} from '../components.js';
import {icon} from '../icons.js';
import {NO_PLACE} from '../targets.js';
import {shared} from './shared.js';

let say = () => {};
/** Takes the window's pop-up function (pages/startup.js), like pages/ai-engine.js bindEngineToast. */
export const bindModelToast = toast => { say = toast; };
const button = () => document.getElementById('openrouter-model');
const picked = () => shared.state?.settings?.openrouterModel || null;

/** The menu button names the model in use; called each time Settings loads. */
export function showModelMenu() {
  button()?.replaceChildren(el('span', 'ui-multi-face', picked()?.name || picked()?.id || t('aiEngines.modelDefault')), icon('chevron'));   // multi-select.js's face
}

/** The menu's rows for a model list: Claude per step first, then every model, the one in use marked. */
export function modelRows(models, current, choose) {
  return [{label: t('aiEngines.modelDefault'), detail: 'Haiku · Sonnet · Opus', current: !current, run: () => choose(null)},
    ...models.map(one => ({label: one.name, detail: one.files ? one.id : t('aiEngines.modelNoPdf'), current: current === one.id, run: () => choose(one)}))];
}

async function choose(model) {
  const result = await window.pilot.setOpenRouterModel(model?.id || '');
  if (!result.ok) { say({title: result.error, body: '', tone: 'bad', target: NO_PLACE.itself}); return; }
  shared.state.settings = result.settings;
  showModelMenu();
  say({title: t('aiEngines.modelSaved', {name: model?.name || t('aiEngines.modelDefault')}), body: '', tone: 'good', target: NO_PLACE.itself});
}

async function open() {
  const anchor = button();
  anchor.disabled = true;   // one read at a time; the list takes a second
  const result = await window.pilot.openRouterModels().catch(() => ({ok: false}));
  anchor.disabled = false;
  if (!result.ok) { say({title: t('aiEngines.modelsFailed'), body: '', tone: 'bad', target: NO_PLACE.itself}); return; }
  openMenu(anchor, modelRows(result.models, picked()?.id || '', choose), {search: 8, width: 'anchor'});
}
/** Wires the button once at start-up (pages/connections.js). */
export const bindModelMenu = () => button()?.addEventListener('click', open);
