// The app's entry. In a source checkout (a new git worktree, a fresh clone) the files main.js imports from shared/ may
// not be built yet, or be older than their sources: build them first (scripts/stage.mjs; a packaged app has them and no scripts/). In a test run
// (JOBADABRA_SMOKE…) a start that fails is written to stderr and the app quits, instead of Electron's error dialog
// popping up on the owner's screen from a hidden test window.
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {hiddenRun, hideDock} from './lib/e2e-hidden.js';
import {isPageBrowser} from './lib/page-browser/flag.js';

// A test run leaves the Dock before anything else loads (lib/e2e-hidden.js). A person's run does not pass here.
if (hiddenRun()) hideDock({app: (await import('electron')).app});

// The page browser is this same program started a second time for one job's page (lib/page-browser/): it never loads the app, so nothing of the person's is in that process.
if (isPageBrowser()) await import('./lib/page-browser/process.js');
else await startApp();

async function startApp() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const stage = path.join(here, 'scripts', 'stage.mjs');
  const testRun = Object.keys(process.env).some(name => name.startsWith('JOBADABRA_SMOKE') || name === 'JOBADABRA_PTY_SMOKE');
  const missing = !fs.existsSync(path.join(here, 'shared', 'app-core', 'extension.js'));
  // Why (owner, 13 Dec 2026: a Telegram button answered "Unknown button"): a pull by hand, then the app's own restart, staged nothing, so the bot kept its old copy while Python, read from
  // the checkout, already sent the new buttons. A test run never looks: suites side by side read the same folder.
  const outdated = async () => !testRun && !process.env.JOBADABRA_E2E && !(await import('./scripts/stage-current.mjs')).isCurrent(path.resolve(here, '..'), path.join(here, 'shared'));
  try {
    if (fs.existsSync(stage) && (missing || await outdated())) execFileSync(process.execPath, [stage], {cwd: here, stdio: 'inherit', env: {...process.env, ELECTRON_RUN_AS_NODE: '1'}});
  } catch (error) { console.error(`Building shared/ failed: ${error.message}`); }
  try {
    await import('./main.js');
  } catch (error) {
    if (!testRun) throw error;
    console.error(`Jobadabra could not start: ${error.stack || error}`);
    (await import('electron')).app.exit(1);
  }
}
