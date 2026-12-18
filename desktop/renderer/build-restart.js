// What the sidebar's Restart to get N fixes does after its press, from main's answer (lib/build-handlers.js restartApp). Pure, so a test reads it without a window.
// Why (owner's screenshot, 18 Dec 2026, via coordinator 27): Keep working at the quit guard left the button greyed on "Restarting…" for good.

/** `result`: restartApp's answer. -> 'leaving' (the app quits and opens again), 'back' (declined at the quit guard: the button as it was, no error) or 'failed' (the button back, and a toast). */
export function restartOutcome(result) {
  if (result?.ok) return 'leaving';
  return result?.cancelled ? 'back' : 'failed';
}
