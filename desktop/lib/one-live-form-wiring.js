// The app's own way to move a hidden form out before Chrome opens its job (one-live-form.js moveOut): the real controller, page reader and server runs. Kept out of apply.js and
// one-live-form.js, which these modules import back through the controller (tools/arch-check.py no-circular); only the IPC handlers, which nothing imports, take it.
import {backgroundApplyFor} from './background-apply-controller.js';
import {cloudRunsOf} from './cloud-runs.js';
import {readHandoff} from './live-view-handlers.js';
import {moveOut} from './one-live-form.js';

/** -> the `move` for lib/apply.js applyOne, start and openInChrome on `storage`. */
export const chromeMove = storage => old => moveOut(old, {background: backgroundApplyFor(storage), read: readHandoff, served: async id => cloudRunsOf(storage)?.handoff(id)});
