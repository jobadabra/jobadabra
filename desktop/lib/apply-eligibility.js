// Which application stages may start an application: the one rule the Apply picker (lib/apply.js) and Background automation (lib/background-apply-store.js) share.
// Why (2026-10-28, owner screenshot): the picker went by job status alone and took a job already in process; Background refused it with "not eligible to start another application".
// The rule itself is renderer/open-to-apply.js (the window's job check reads it too).
export {STARTABLE_STAGES, canStart} from '../renderer/open-to-apply.js';
export {asSent} from './owed-sends.js';   // a confirmed Send the store has not taken yet: its job counts as Applied
