// The "Job dismissed" toast for screens that must not import the applying screens (an import cycle): pages/session-actions.js provides it.
let toast = null;

/** session-actions.js hands its dismissedToast here as it loads. */
export const provideDismissToast = say => { toast = say; };

/** Says a job was dismissed, with Undo: the arguments of session-actions.js dismissedToast. */
export const sayDismissed = (...args) => toast?.(...args);
