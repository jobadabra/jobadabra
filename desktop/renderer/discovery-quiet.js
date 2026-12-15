// When a "turn on a feature" pop-up may open (renderer/pages/discovery-popup.js): only on a quiet screen. Pure, so test/unit/renderer/discovery-popup.test.js checks it.
/** -> true only when no dialog is open, the setup and the menu tour are not on screen, no task runs and no application is filling or queued. */
export const isQuiet = ({dialogOpen, setupShown, tourShown, running, applying}) => !dialogOpen && !setupShown && !tourShown && !running && !applying;
