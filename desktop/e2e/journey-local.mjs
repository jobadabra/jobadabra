// Runs the application journey (suites/journey.mjs) by hand on this computer: `npm run journey` drives the app from this checkout, `npm run journey -- --app <binary>` a built app.
// Why (owner, 18 Dec 2026: "...or manually CI/local jobs"): the journey is never a PR check; a person runs it here, on the suite's own practice forms and a throwaway profile.
// Job: run the backbone
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const args = process.argv.slice(2), at = args.indexOf('--app');
const app = at >= 0 ? path.resolve(args[at + 1] || '') : '';
if (at >= 0 && !args[at + 1]) { console.error('--app needs the built app\'s binary, e.g. "dist/mac-arm64/Jobadabra.app/Contents/MacOS/Jobadabra"'); process.exit(2); }
const here = path.dirname(fileURLToPath(import.meta.url));
// E2E_LOCAL_OK: this command is a person's own choice to run the journey here (lib/local-run.mjs); FG_OK: it runs in the terminal that asked for it.
const env = {...process.env, E2E_LOCAL_OK: '1', FG_OK: '1', ...(app ? {E2E_APP_EXECUTABLE: app} : {})};
const run = spawnSync(process.execPath, ['suite.mjs', 'journey'], {cwd: here, env, stdio: 'inherit'});
process.exit(run.status ?? 1);
