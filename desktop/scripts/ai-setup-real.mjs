// One full, real check of the AI setup on a clean machine (owner, 3 Dec 2026: "test it one time, fully, properly, in real conditions, then rely just on some smoke tests"):
// the INSTALLED Jobadabra on a fresh runner with no Claude Code or Codex, driven through first run to the AI step, Install, the permission card, Allow, the vendor's real installer,
// and the app finding the CLI with no restart ("Sign in"). Run by hand only (.github/workflows/ai-setup-real.yml), never on a PR, a beta or a schedule. Never signs in, never calls an AI.
//   node scripts/ai-setup-real.mjs <Jobadabra.exe> <out folder> <claude|openai> <native|npm>
//   native: the machine has neither CLI: the AI step says "not on this computer", Install shows the exact line, Allow runs it, the step then says "Sign in".
//   npm:    the CLI was installed with npm before the app started (an npm shim, the 1/4 bug of #4480): the AI step must say "Sign in", never "did not start".
// Each launch is a fresh app (its own data folder) driven by JOBADABRA_SMOKE_JS; it saves one screenshot and the card's state as JSON (lib/main-window.js smoke mode).
import {execFileSync, spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {INSTALL_LINES} from '../renderer/ai-plan-guide.js';

const [exe, out, family, leg] = process.argv.slice(2);
if (!exe || !out || !['claude', 'openai'].includes(family) || !['native', 'npm'].includes(leg)) { console.error('usage: ai-setup-real.mjs <exe> <out> <claude|openai> <native|npm>'); process.exit(2); }
fs.mkdirSync(out, {recursive: true});
const win = process.platform === 'win32';
// A person's PATH, not the job's bash one: System32 first (the Codex installer died on Git's GNU tar first on PATH, plan-machine.mjs 2 Nov 2026).
const pathKey = Object.keys(process.env).find(key => key.toLowerCase() === 'path') || 'PATH';
// The Mac: an app opened from Finder or the Dock gets launchd's short PATH, never the Terminal's (no Homebrew, no nvm): the app must find the CLI by itself.
const env = {...process.env, [pathKey]: win ? [path.join(process.env.SystemRoot || 'C:\\Windows', 'System32'), process.env[pathKey]].join(';') : '/usr/bin:/bin:/usr/sbin:/sbin',
  ELECTRON_ENABLE_LOGGING: '1', JOBADABRA_AI_SETUP_REAL: '1'};

// The in-window steps. waitFor polls a state (the card's data-state), never a fixed pause; each limit is a hang guard well above the measured run.
const DRIVE = `
const waitFor = async (test, ms, what) => { const end = Date.now() + ms; for (;;) { const got = test(); if (got) return got; if (Date.now() > end) throw new Error('hung waiting for ' + what + '; card state: ' + (document.querySelector('.engine-guide')?.dataset.state || 'none')); await new Promise(r => requestAnimationFrame(r)); } };
const click = async (css, what) => (await waitFor(() => { const el = document.querySelector(css); return el && !el.disabled && el; }, 60000, what)).click();
window.__aiSetup = [];
const note = label => window.__aiSetup.push({label, state: document.querySelector('.engine-guide')?.dataset.state || 'none', at: Date.now()});
await click('.step[data-step="welcome"] [data-next]', 'the welcome Start');
await click('[data-choice="family-${family}"]', 'the ${family} family card');
await click('[data-choice="${family === 'claude' ? 'cli' : 'codex'}"]', 'the CLI card');
document.querySelector('[data-notice="yes"]')?.click();
const settled = () => { const s = document.querySelector('.engine-guide')?.dataset.state; return s && !['checking'].includes(s) && s; };
await waitFor(settled, 90000, 'the AI step to read this computer');
note('found');
`;
const PRESS_INSTALL = `await click('.engine-guide button[data-action="install"]', 'Install'); await waitFor(() => document.querySelector('.engine-guide')?.dataset.state === 'confirm', 30000, 'the permission card'); note('asked');`;
const ALLOW = `await click('.engine-guide button[data-action="allow"]', 'Allow and install'); await waitFor(() => document.querySelector('.engine-guide')?.dataset.state === 'running', 30000, 'the run card'); note('running');
await waitFor(() => { const s = document.querySelector('.engine-guide')?.dataset.state; return s && !['running', 'checking', 'confirm'].includes(s) && s; }, 9 * 60000, 'the installer to finish and the app to find the CLI'); note('after');`;
const REPORT = `({steps: window.__aiSetup, card: document.querySelector('.engine-guide')?.dataset.state || 'none', command: document.querySelector('.engine-guide .engine-command code')?.textContent || '', text: document.querySelector('.engine-guide')?.innerText || ''})`;

function launch(name, js) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-ai-real-'));
  const png = path.join(out, `${family}-${leg}-${name}.png`);
  return new Promise(resolve => {
    // A hung step is caught in the page, so the report is still written and the app quits (Gitar on #4481).
    const drive = `(async () => { try { ${DRIVE} ${js} } catch (error) { (window.__aiSetup ||= []).push({label: 'error', state: document.querySelector('.engine-guide')?.dataset.state || 'none', error: String(error?.message || error)}); } })()`;
    const child = spawn(exe, [], {stdio: ['ignore', 'pipe', 'pipe'], env: {...env, JOBADABRA_USER_DATA: userData, JOBADABRA_SMOKE: png, JOBADABRA_SMOKE_JS: drive, JOBADABRA_SMOKE_EVAL: REPORT}});
    let text = '';
    child.stdout.on('data', chunk => { text += chunk; });
    child.stderr.on('data', chunk => { text += chunk; });
    const guard = setTimeout(() => child.kill('SIGKILL'), 12 * 60000);   // hang guard: the installer's own guard is 10 min
    child.on('exit', code => {
      clearTimeout(guard);
      fs.writeFileSync(path.join(out, `${family}-${leg}-${name}.log`), text);
      // The app's own log (lib/log.js app.log) beside the screenshot: a hung step names its last action there.
      for (const file of fs.readdirSync(userData, {recursive: true}).filter(entry => path.basename(String(entry)) === 'app.log')) fs.copyFileSync(path.join(userData, String(file)), path.join(out, `${family}-${leg}-${name}-app.log`));
      let report = null;
      try { report = JSON.parse(fs.readFileSync(`${png}.json`, 'utf8')); } catch { report = {error: `no report (exit ${code})`}; }   // Why: the app ended before its report: the log beside it says why
      report.error ||= report.steps?.find(step => step.label === 'error')?.error;
      console.log(`ai-setup-real ${family} ${leg} ${name}: ${JSON.stringify({card: report.card, steps: report.steps?.map(step => `${step.label}=${step.state}`), command: report.command, error: report.error})}`);
      resolve(report);
    });
  });
}

const fails = [];
const expect = (name, ok, what) => { if (!ok) fails.push(`${name}: ${what}`); };
const launchChecked = async (name, js) => { const report = await launch(name, js); if (report.error) fails.push(`${name}: ${report.error}`); return report; };
if (leg === 'npm') {
  // The CLI from npm first, as a person following an older guide did (an npm shim, claude.cmd / codex.cmd). Our own fixed line on a CI runner (npm itself is a .cmd on Windows).
  const packageOf = {claude: '@anthropic-ai/claude-code', openai: '@openai/codex'};
  execFileSync(win ? 'npm.cmd' : 'npm', ['install', '-g', packageOf[family]], {stdio: 'inherit', shell: win});
  if (!win && process.env.CI === 'true') {
    // The Mac: npm's folder is on the person's shell PATH only, written into their startup files as nvm's own installer does (never on this script's short app PATH). CI runners only.
    const bin = path.join(execFileSync('npm', ['prefix', '-g'], {encoding: 'utf8'}).trim(), 'bin');
    for (const file of ['.zshrc', '.bash_profile']) fs.appendFileSync(path.join(os.homedir(), file), `\nexport PATH="${bin}:$PATH"\n`);
    // Evidence (3 Dec 2026, owner: "One evidence run first"): the CLI's own sign-in answer, with the PATH the app has once it read the shell.
    const began = Date.now();
    const probe = spawnSync(path.join(bin, family === 'claude' ? 'claude' : 'codex'), family === 'claude' ? ['auth', 'status', '--json'] : ['login', 'status'],
      {encoding: 'utf8', timeout: 60000, env: {...process.env, PATH: `/usr/bin:/bin:/usr/sbin:/sbin:${bin}`}});
    console.log(`ai-setup-real ${family} ${leg} probe: ${JSON.stringify({ms: Date.now() - began, status: probe.status, signal: probe.signal, error: probe.error?.message, stdout: probe.stdout?.slice(0, 400), stderr: probe.stderr?.slice(0, 400)})}`);
  }
  const found = await launchChecked('found', '');
  expect('found', found.card === 'sign-in', `an npm-installed ${family} must give "Sign in", got "${found.card}"`);
} else {
  const found = await launchChecked('found', '');
  expect('found', found.card === 'nothing', `a clean machine must give "not on this computer", got "${found.card}"`);
  const asked = await launchChecked('asked', PRESS_INSTALL);
  expect('asked', asked.card === 'confirm' && asked.command === INSTALL_LINES[family][win ? 'win32' : 'darwin'], `the permission card must show the exact line, got "${asked.command}" (${asked.card})`);
  const after = await launchChecked('installed', `${PRESS_INSTALL} ${ALLOW}`);
  expect('installed', after.card === 'sign-in', `after Allow the app must find ${family} with no restart and say "Sign in", got "${after.card}"`);
  const again = await launchChecked('next-start', '');
  expect('next-start', again.card === 'sign-in', `a new start must still find it, got "${again.card}"`);
}
if (fails.length) { console.error(`RED ${family} ${leg}:\n${fails.join('\n')}`); process.exit(1); }
console.log(`GREEN ${family} ${leg}`);
