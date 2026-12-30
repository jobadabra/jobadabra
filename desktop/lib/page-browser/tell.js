// The page browser's one way to speak to the app: a message to an app that just closed the pipe is dropped, never an error.

/**
 * `tell(message)` for `channel` (the child's `process`). Without the callback, Node raises a failed send as an uncaught 'error', which Electron shows the person as a crash box.
 * Why (30 Dec 2026, the owner's screen: "write EPIPE"): `connected` still reads true for a moment after the other end has gone, so the check alone is not enough.
 */
export const tellVia = channel => message => { if (channel.connected) channel.send(message, () => {}); };
