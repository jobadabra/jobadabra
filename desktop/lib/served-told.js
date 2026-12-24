// The one wire between the code that takes a server-filled form back (lib/background-apply-cloud.js) and the form states the window reads (lib/review.js noteServed): the questions it left open.
// Why a wire and not an import (24 Dec 2026, A333): review.js already sits in the store's import ring, and the cloud side importing it added one more cycle (tools/arch-check.py no-circular).
let listener = null;
/** review.js names itself as the one that keeps them. */
export const listenServed = keep => { listener = keep; };
/** The open questions of session `id` (lib/ready-handoff.js openOf) and the server's counts. -> whether they were kept (false with nobody listening: a process that draws no window). */
export const tellServed = (id, open, counts) => (listener ? listener(id, open, counts) === true : false);
