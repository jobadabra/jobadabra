// The words and buttons of each readiness state of the person's own AI plan (Claude Code for a Claude plan, Codex for a ChatGPT plan), for Windows and Mac. Pure: lib/plan-readiness.js
// decides the state, this file says it in plain words with one next step, pages/ai-engine.js draws it. Never a path, an exit code or a raw message: that stays in "Copy details for support".
// Why (2 Nov 2026, owner, a Windows tester who had only the Claude app): "We should never show a raw error. We should handle it properly. If the user has ChatGPT desktop or Claude Desktop,
// we should say explicitly: we detected the app, but the CLI is still missing. Please install using this guide."
// The install lines are the official ones: Claude Code from code.claude.com/docs/en/setup, Codex from the openai/codex README (checked 2 Nov 2026),
// Antigravity from antigravity.google/docs (Get started, checked 14 Dec 2026).
import '../i18n/screens-helpers.js';
import '../i18n/ai-engines.js';
import '../i18n/ai-switch.js';
import {t} from '../i18n/index.js';
export const FAMILY = {
  claude: {app: t('helpers.claudeApp'), cli: 'Claude Code', plan: t('helpers.claudePlan'), account: t('helpers.claudeAccount'), file: 'claude', run: 'claude', page: 'https://code.claude.com/docs/en/setup',
    command: {win32: 'irm https://claude.ai/install.ps1 | iex', darwin: 'curl -fsSL https://claude.ai/install.sh | bash'}},
  openai: {app: t('helpers.chatgptApp'), cli: 'Codex', plan: t('helpers.chatgptPlan'), account: t('helpers.chatgptAccount'), file: 'codex', run: 'codex', page: 'https://developers.openai.com/codex/cli',
    command: {win32: 'powershell -ExecutionPolicy ByPass -c "irm https://chatgpt.com/codex/install.ps1 | iex"', darwin: 'curl -fsSL https://chatgpt.com/codex/install.sh | sh'}},
  // terminalSignIn: Antigravity has no sign-in command, it asks inside its own window the first time `agy` runs, so its card shows the steps and no "Sign in" button.
  google: {app: t('aiEngines.app'), cli: 'Antigravity', plan: t('aiEngines.plan'), account: t('aiEngines.account'), file: 'agy', run: 'agy', terminalSignIn: true, page: 'https://antigravity.google/docs/cli/overview/',
    command: {win32: 'irm https://antigravity.google/cli/install.ps1 | iex', darwin: 'curl -fsSL https://antigravity.google/cli/install.sh | bash'}},
};
export const GIT_PAGE = 'https://git-scm.com/downloads/win';
/** The exact line the app runs for an Install press, per kind and system: lib/plan-install.js builds its command from these, and the permission card shows them as they are (one source, so the card never says one thing and runs another). */
export const INSTALL_LINES = {
  claude: {win32: 'irm https://claude.ai/install.ps1 | iex', darwin: 'curl -fsSL https://claude.ai/install.sh | bash'},
  openai: {win32: 'irm https://chatgpt.com/codex/install.ps1 | iex', darwin: 'curl -fsSL https://chatgpt.com/codex/install.sh | sh'},
  google: {win32: 'irm https://antigravity.google/cli/install.ps1 | iex', darwin: 'curl -fsSL https://antigravity.google/cli/install.sh | bash'},
  git: {win32: 'winget install --id Git.Git -e --source winget --scope user --silent --accept-package-agreements --accept-source-agreements'},
};
/** The host each official line downloads from (Git: GitHub through winget). One list: lib/plan-reach.js checks it after a failed install and the card names it (Gitar, #4493). */
export const INSTALL_SITE = {claude: 'claude.ai', openai: 'chatgpt.com', google: 'antigravity.google', git: 'github.com'};
const VENDOR = {claude: {vendor: 'Anthropic', host: 'claude.ai'}, openai: {vendor: 'OpenAI', host: 'chatgpt.com'}, google: {vendor: 'Google', host: 'antigravity.google'}};
// Amber is for the one thing that needs the person (owner, 14 Dec 2026: "too many yellow backgrounds"): every state that cannot run yet, nothing else on the screen.
export const STATE_TONE = {checking: 'info', ready: 'good', limit: 'good', 'sign-in': 'warn', 'needs-git': 'warn', 'app-only': 'warn', nothing: 'warn', elsewhere: 'warn', broken: 'warn', 'too-old': 'warn', 'check-failed': 'warn'};

const where = platform => (platform === 'win32' ? t('helpers.powershell') : t('helpers.terminal'));
const commandOf = (family, platform) => FAMILY[family].command[platform === 'win32' ? 'win32' : 'darwin'];
// The numbered install steps, shown beside the Install button and kept when it fails.
function installSteps(family, platform) {
  const f = FAMILY[family];
  return {steps: [t('helpers.openShell', {shell: where(platform)}), t('helpers.pasteInstall'), t('helpers.backDetect', {cli: f.cli})], command: commandOf(family, platform), page: f.page};
}
function signInSteps(family, platform) {
  const f = FAMILY[family];
  return {steps: [t('helpers.openShell', {shell: where(platform)}), t('helpers.typeSignIn', {account: f.account}), t('helpers.backDetectAny')], command: f.run};
}

/**
 * state, {family, platform, inApp} -> {state, tone, title, text, steps, command, actions: [{id, label, primary}], more?: {steps, command, actions}} (more: the closed "Other options" fold)
 * inApp: the in-app buttons (install, sign in) exist; without them the first button opens the official page and the numbered steps carry the install.
 * Action ids the page wires: install, install-git, sign-in, choose-file, check, details.
 */
export function guide(state, {family = 'claude', platform = 'darwin', inApp = false} = {}) {
  const f = FAMILY[family], file = `${f.file}${platform === 'win32' ? '.exe' : ''}`;
  const act = (id, label, primary = false) => ({id, label, primary});
  const choose = act('choose-file', t('helpers.chooseInstalled', {file}));
  const check = act('check', t('helpers.checkAgain')), details = act('details', t('helpers.copySupport'));
  const install = act('install', inApp ? t('helpers.installCli', {cli: f.cli}) : t('helpers.installPage'), true);
  const out = (title, text, actions, extra = {}) => ({state, tone: STATE_TONE[state], title, text, steps: [], command: '', actions, ...extra});
  // One button per card (owner, 3 Dec 2026: "The user should have as less buttons as possible. Everything happening as automatic as possible"). The rest waits in
  // `more`, a closed "Other options" fold: the hand steps while the app can install, choosing a file, the support details. No "Check again": the card rechecks by
  // itself (focus, every few seconds), except under the sign-in card's fold; no "Use Built-in AI": the person chose this plan, and Built-in AI is its own card above (owner, same day).
  const more = (actions, extra = {}) => ({more: {steps: [], command: '', ...extra, actions}});
  // Antigravity's hand line is in plain sight, with Copy: its sign-in needs the Terminal anyway (owner, 14 Dec 2026).
  const installCard = (title, text) => (inApp && f.terminalSignIn ? out(title, text, [install], {label: t('aiEngines.installHere', {shell: platform === 'win32' ? 'PowerShell' : 'Terminal'}), command: commandOf(family, platform), ...more([check, choose, details])}) : inApp
    ? out(title, text, [install], more([choose, details], installSteps(family, platform)))
    : out(title, text, [install], {...installSteps(family, platform), ...more([choose, details])}));
  switch (state) {
    case 'checking': return out(t('helpers.checkingCli', {cli: f.cli}), '', []);
    case 'ready': return out(t('helpers.readyPlan', {plan: f.plan}), '', []);
    case 'limit': return out(t('helpers.planLimit', {plan: f.plan}), t('helpers.resetRetry'), []);
    case 'app-only': return installCard(t('helpers.foundApp', {app: f.app, cli: f.cli}), t('helpers.needsCli', {cli: f.cli, account: f.account}));
    case 'nothing': return installCard(t('helpers.cliMissing', {cli: f.cli}), t('helpers.cliPlan', {cli: f.cli, plan: f.plan}));
    case 'broken': return installCard(t('helpers.cliBroken', {cli: f.cli}), t('helpers.reinstallFix'));
    case 'too-old': return out(t('aiEngines.tooOldTitle', {name: f.cli}), t('aiEngines.tooOldText'), [inApp ? act('install', t('aiEngines.tooOldUpdate', {name: f.cli}), true) : install],
      {...(inApp ? {} : installSteps(family, platform)), ...more([check, details])});   // the installer puts the newest one in place
    case 'sign-in': return out(t('helpers.cliSignIn', {cli: f.cli, account: f.account}),
      f.terminalSignIn ? t('aiEngines.signInText') : t('helpers.providerSignIn', {provider: VENDOR[family].vendor}),
      inApp && !f.terminalSignIn ? [act('sign-in', t('helpers.signIn'), true)] : [], inApp && !f.terminalSignIn ? more([check, details], signInSteps(family, platform)) : {...signInSteps(family, platform), ...more([check, details])});   // check: a CLI that cannot say if it is signed in is checked only on a press (a test call costs; Gitar on #4490)
    case 'needs-git': return out(t('helpers.cliGit', {cli: f.cli}), t('helpers.installGitOnce'),
      [act('install-git', inApp ? t('helpers.installGit') : t('helpers.gitPage'), true)], {...(inApp ? {} : {page: GIT_PAGE}), ...more([details])});
    case 'elsewhere': return out(t('helpers.cliGone', {cli: f.cli}), t('helpers.chooseAgain', {cli: f.cli}),
      [act('choose-file', t('helpers.chooseFile', {file}), true)], more([{...install, primary: false}, details]));
    default: return out(t('helpers.cannotCheckCli', {cli: f.cli}), t('helpers.checkSupport'), [{...check, primary: true}], more([details]));   // 'check-failed' and any state this file does not know yet: checking again is the one way on
  }
}

/**
 * The card of a plan the person picked that is not their AI yet: one message and one button (owner, 14 Dec 2026, a card and a second line under it said two different things).
 * It says which AI stays, and a state without a button of its own (signing in inside Antigravity, a spent plan) gets "Check again"; a good check switches.
 */
export function whileTrying(card, name) {
  if (card.state === 'checking') return card;
  const own = card.actions.length > 0, more = card.more && {...card.more, actions: card.more.actions.filter(action => own || action.id !== 'check')};
  return {...card, after: t('aiSwitch.stays', {name}), actions: own ? card.actions : [{id: 'check', label: t('helpers.checkAgain'), primary: true}], ...(more ? {more} : {})};
}

/**
 * The permission card before an Install runs (owner, 3 Dec 2026: "ask for his permission to run a command on his PC"): the exact line, what it changes, what comes next, and three buttons.
 * which: 'claude' | 'openai' | 'google' | 'git'. Same shape as guide(); `points` are the changes, `after` the sentence under them. Action ids: allow, cancel-install, install-myself.
 */
export function consent(which, {platform = 'darwin'} = {}) {
  const win = platform === 'win32', git = which === 'git';
  const command = INSTALL_LINES[which]?.[win ? 'win32' : 'darwin'] || '';
  const f = FAMILY[which], v = VENDOR[which];
  const points = git ? [t('helpers.consentGitFrom'), t('helpers.consentGitAllow')]
    : [t('helpers.consentDownload', {cli: f.cli, vendor: v.vendor, host: v.host}), t('helpers.consentPath', {cli: f.cli}), t('helpers.consentNoAdmin')];
  return {state: 'confirm', tone: 'info', title: git ? t('helpers.consentGitTitle') : t('helpers.consentTitle', {cli: f.cli}),
    text: git ? t('helpers.consentRunsGit') : t('helpers.consentRuns', {shell: win ? 'PowerShell' : 'Terminal'}), steps: [], command, points,
    after: git ? '' : f.terminalSignIn ? t('aiEngines.afterInstall') : t('helpers.consentSignIn', {account: f.account, vendor: v.vendor}),
    actions: [{id: 'allow', label: t('helpers.allowInstall'), primary: true}, {id: 'cancel-install', label: t('helpers.cancel'), primary: false}],
    more: {steps: [], command: '', actions: [{id: 'install-myself', label: t('helpers.installMyself'), primary: false}]}};
}
