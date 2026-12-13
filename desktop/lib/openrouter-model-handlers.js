// The one model the person may pick for every step on OpenRouter (settings.openrouterModel = {id, name, files}); none: Claude per step (lib/ai/models.js).
// A pick is kept only when OpenRouter's own list has it, so a typed or old id never reaches a request. Guarded by test/unit/main/ai-engines-choice.test.js.
import {listModels} from './ai/openrouter-api.js';
import {log} from './log.js';

/** Registers the Model menu's two channels: openRouterModels -> {ok, models: [{id, name, files}]}; setOpenRouterModel(id) -> {ok, settings, error?} ('' = back to Claude). */
export function registerModelHandlers({ipcMain, storage, view = settings => settings, failed = () => '', list = listModels}) {
  const models = async () => (await list()).sort((a, b) => a.name.localeCompare(b.name));
  ipcMain.handle('openRouterModels', async () => {
    try { return {ok: true, models: await models()}; } catch (error) { log('ai', 'the OpenRouter model list failed', {error: error.message}); return {ok: false}; }
  });
  ipcMain.handle('setOpenRouterModel', async (_, id) => {
    if (!id) { storage.saveSettings({openrouterModel: null}); return {ok: true, settings: view(storage.settings())}; }
    const found = await models().then(all => all.find(one => one.id === id), () => null);
    if (!found) return {ok: false, error: failed()};
    storage.saveSettings({openrouterModel: found});
    return {ok: true, settings: view(storage.settings())};
  });
}
