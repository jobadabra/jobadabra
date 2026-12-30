// After a backup is imported: automatic applying comes back off, and Focus lists what to reconnect (renderer/after-import-model.js, pages/after-import.js).
// Why (owner, 30 Dec 2026, "I approve" to the design after a lost Mac: "Automatic applying comes back off, after a restore and after an imported backup"): a backup holds Full automation, its times of day and the
// jobs queued under it, so an old one, or one opened on a second computer, went on sending applications by itself with nobody asking it to.
// Two rules. The switches go off in the unpacked copy, before it takes the data folder's place (lib/reset.js stageImport): a crash in between leaves nothing on. And a queued job keeps its own confirmation
// (lib/background-apply-store.js), so one given before the import no longer counts: that job is filled, and the person sends it.
// Guard: test/guards/safety/after-import.test.js.
import {applyOf, autoConfirmed} from '../renderer/apply-settings-model.js';
import {cadence} from './cadence.js';
import {noPress} from './background-continue.js';

/** Pure: a backup's settings as they go in at `now`. `importedAt` stays for good (confirmations are read against it); `afterImport` is the Focus list, until it is done or hidden, with the two switches that were on: `mode` is Full automation, `times` is Apply for me. */
export function importedSettings(settings, now = new Date()) {
  const times = Number(cadence(settings).apply) > 0;
  return {...settings, importedAt: now.toISOString(), afterImport: {mode: autoConfirmed(settings), times},
    ...(applyOf(settings).mode === 'auto' ? {apply: {...settings.apply, mode: 'fill', autoConfirmedAt: '', linkedinConfirmedAt: ''}} : {}),
    ...(times ? {schedule: {...settings.schedule, apply: 0}} : {})};
}

/** Pure: a job's saved run as this computer may go on with it. Confirmed for Full automation before the import (or at a time that cannot be read): it runs in Background, and one already pressed only loses the confirmation. */
export function sinceImport(state, settings) {
  const imported = Date.parse(settings?.importedAt || '');
  if (!Number.isFinite(imported) || !state?.autoConfirmedAt || state.state === 'cloud' || Date.parse(state.autoConfirmedAt) > imported) return state;   // 'cloud': our server holds it, and how it ended is read by its mode
  return {...state, ...(noPress(state) ? {mode: 'fill'} : {}), autoConfirmedAt: '', linkedinConfirmedAt: ''};
}
