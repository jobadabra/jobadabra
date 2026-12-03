# Jobadabra installs and connects Claude Code / Codex for the person (Windows first, Mac too)

Owner, 3 Dec 2026: "it should detect the missing install of Codex/Claude... help the user to install it. Make it as easy as possible... ask for his permission to run a command on his PC
to install the claude code or codex so that the user doesn't need anymore to open the browser, download, install, update ENVIRONMENT VARIABLE PATH..." · "we want this to work seamless on both
Mac and Windows, but on Windows I think there are bigger issues. There is a reported bug from a real user." · "For the Windows machine, either Github Actions, either Cloudflare... Whatever is easier."

Builds on `2026-11-02-claude-code-guided-setup-design.md` (states, words, in-app Install and Sign in: shipped in #3014, #3018). This spec only adds what is still missing.

## Progress
- [x] 1/4 (#4480) A CLI installed with npm starts on Windows (`claude.cmd` / `codex.cmd`): the root-cause fix, with its Windows test (proof: desktop/test/unit/main/win-cli-start.test.js @331fc9c)
- [x] 2/4 (#4481) The permission screen: the exact command, what it changes, "Allow and install"; and the one real check (owner, 3 Dec 2026, asked via AskUserQuestion: "test it one time, fully, properly, in real conditions, then rely just on some smoke tests or basic e2e tests which can be fake installer"): `ai-setup-real.yml`, by hand only (proof: desktop/scripts/ai-setup-real.mjs @72325b1)
- [x] 3/4 (#4486) The Mac finds a CLI on the person's shell PATH (nvm, fnm, a custom npm prefix): a Finder-opened app has launchd's short PATH; found by the real check's new Mac rows (run 47119489476: "installed with npm" said "not on this computer"; after: run 47131859829, all 8 rows green) (proof: desktop/lib/fresh-path.js @c6280092)
- [x] 4/4 (#4493) A failed install says why: offline (press Install again) or the installer's site blocked (a firewall, proxy or company setting; the steps by hand) (proof: desktop/lib/plan-reach.js @3d259fbd)
- [ ] Not built, on purpose (stage of the product, a rare case): "Blocked by policy" (execution-policy / AppLocker) and a per-case copy line; see the table under 3/4. Build only on a real report.
- [x] 5/5 (#4490) One button per card (Install or Sign in), the rest under "Other options"; no Built-in AI and no Check again on the card; sign-in opens by itself after an allowed install (owner, 3 Dec 2026: "The user should have as less buttons as possible. Everything happening as automatic as possible") (proof: desktop/renderer/ai-plan-guide.js @61652ca)

## What already works (read before changing anything)
| Part | File | State |
|---|---|---|
| One state per outcome (`nothing`, `app-only`, `sign-in`, `broken`, `needs-git`, ...) | `desktop/lib/plan-readiness.js` | shipped |
| Words and buttons per state, Windows and Mac | `desktop/renderer/ai-plan-guide.js` | shipped |
| Install / Sign in run in the app, one at a time, Cancel, hang guard, never the installer's text | `desktop/lib/plan-install.js`, `plan-handlers.js` | shipped |
| A CLI installed while the app runs is found without restart (registry PATH re-read; installers' folders searched: `%USERPROFILE%\.local\bin`, `%APPDATA%\npm`, `%LOCALAPPDATA%\Programs\OpenAI\Codex\bin`) | `desktop/lib/fresh-path.js`, `win-path.js`, `apply.js claudeSearchDirs`, `ai/codex-cli.js` | shipped |
| Real machines: per family, `nothing` / `app-only` / the official installer then `sign-in` | `fresh-install-smoke.yml` job `ai-setup`, `desktop/scripts/plan-machine.mjs` | green daily (3 Dec run 47021721931) |

The official lines are still the ones we run (code.claude.com/docs/en/setup and the openai/codex README, re-read 3 Dec 2026): Claude Code `irm https://claude.ai/install.ps1 | iex` /
`curl -fsSL https://claude.ai/install.sh | bash` (binary `%USERPROFILE%\.local\bin\claude.exe`, "You do not need to run as Administrator", Git for Windows recommended, not required);
Codex `irm https://chatgpt.com/codex/install.ps1 | iex` / `curl -fsSL https://chatgpt.com/codex/install.sh | sh`. Both also install with npm (`@anthropic-ai/claude-code`, `@openai/codex`).

## The real user's bug: the root cause found in code (to be confirmed against the report)
The report is not written (owner, 3 Dec 2026, asked via AskUserQuestion: "The bug is not written. It was told me on the phone."; plan approved: "Yes, build 1/4 first (Recommended)").
The code has one Windows-only failure that matches "installed but Jobadabra does not see it working", parked on 2 Nov as JOB-226:

**Root cause:** a Claude Code or Codex installed with npm (the most common way for anyone who followed an older guide) is `%APPDATA%\npm\claude.cmd`; the app starts the CLI with `execFile(file, args)`
without a shell (`desktop/lib/claude-code.js:60` `version()`, the same in `plan-login.js` and the AI calls), and Node since 18.20.2 / 20.12.2 refuses to start a `.cmd` or `.bat` that way
(EINVAL, the fix of CVE-2024-27980). So `--version` fails, the state is `broken` ("Claude Code is on this computer but did not start. Install it again"), and installing again does not help:
the finder walks the PATH folders in order and, in each folder, takes `claude.exe` then `claude.cmd`, so the npm folder, when it is earlier on PATH than `.local\bin`, keeps winning.
The CI rows never saw it: they install with the official line (a real `.exe`), never with npm.

**Fix (1/4):** (a) the finder prefers any `.exe` in any folder before any `.cmd`; (b) an npm shim is started without a shell: read the `.cmd`, take the script it runs
(`%dp0%\node_modules\...\cli.js`), and run it with the `node.exe` beside the shim or on PATH (fixed arguments, never `shell: true`, so no text reaches cmd.exe).
One place for this (`desktop/lib/win-cli-start.js`), used by every start of either CLI. Not in 1/4 (rare, parked; review of #4480): an npm shim whose Node.js was removed since stays `broken`,
whose Install (the official line) already fixes it, since the finder then takes the new `.exe`.
Test: unit with a fake shim; on Windows CI one new `ai-setup` row installs with `npm i -g` and must reach `sign-in`, not `broken` (it fails on today's main).

## 2/4 The permission screen (the owner's "ask for his permission to run a command")
Today the Install button runs at once. New: pressing Install opens one card (same `.plan-card` family, no new box) that says:
- **Title:** "Install Claude Code on this computer?"
- **What will run** (monospace, copyable): the exact line, e.g. `irm https://claude.ai/install.ps1 | iex` in PowerShell.
- **What it changes:** "Downloads Claude Code from Anthropic (about 100 MB) into your user folder (`C:\Users\you\.local\bin`). Adds that folder to your PATH. No administrator rights needed. Nothing else on your computer changes."
- **Then:** "You sign in with your Claude account on Anthropic's own page. Jobadabra never sees your password."
- Buttons: **Allow and install** (primary), Cancel, a quiet "I'll do it myself" (shows the numbered steps of today).
Git for Windows (winget) gets the same card with its own line. The command shown is the one that runs (one constant, `INSTALLERS`; a test asserts the card's text equals the spawned line).
After the run, the card goes through today's states: `checking` → `sign-in` → Sign in (the CLI opens the vendor's page) → `ready`. No restart, no PATH edit by the person.

## 3/4 When it cannot install: one sentence and the next step
Before running: one HEAD to the installer's host (5 s). After a failure, the reason the app can tell, never the installer's text:
| Case | How we know | The card says | Next step |
|---|---|---|---|
| Offline | the HEAD fails, no network | "This computer is offline." | Try again (when back online) |
| Proxy / firewall | the HEAD fails but other sites answer | "Your network blocks claude.ai (a proxy or firewall)." | "Install it yourself" (copy the line) · Copy details for support |
| Blocked by policy | PowerShell exits with the execution-policy / AppLocker code | "Your computer's settings do not allow installing programs this way." | the vendor's page; Choose claude.exe |
| No winget (Git) | `winget` not found | today: opens git-scm.com | unchanged |
| Other failure | exit code ≠ 0 | "The install did not finish." | Try again · Install it yourself · Copy details |
| Admin rights | never needed (per-user installers) | — | — |
**What shipped (4/4, #4493):** the look runs after a failure, not before; it tells `offline` and `blocked` (Offline and Proxy / firewall above, one sentence each); every other failure keeps "The install did not finish" with the steps by hand, now under "Other options" (5/5). **Not built:** the "Blocked by policy" row (no execution-policy / AppLocker exit code is read yet; such a failure says "did not finish", with the steps by hand) and a separate "Install it yourself" copy line per case (the card's Other options holds the one command). Build them if a real person hits them.
The proxy the person's system uses reaches the installer through its own `HTTPS_PROXY` (passed through as today); we do not set one.

## 4/4 The clean test machine: GitHub Actions
| Option | Verdict |
|---|---|
| **GitHub Actions `windows-latest` + `macos-latest`** | **Chosen.** Free (public repo), already runs our Windows installer (`fresh-install-smoke.yml`), a fresh machine every run, nothing to maintain. Limits: Windows Server, not Windows 11; Node, Git and npm are preinstalled, so the job hides them. |
| Cloudflare | No Windows machines: Workers and Containers are Linux only. Not possible. |
| Local VM on this Apple-silicon Mac (UTM / Parallels) | ARM Windows (x64 apps under emulation), a licence, hand setup, not in CI, could reach the owner's data. No. |

New job `ai-first-run` (daily in `fresh-install-smoke.yml`, report-only like `ai-setup`): install the built app exactly as `Fresh install · Windows/Mac` does; take Node, npm, Git, `claude`, `codex`
off PATH (both the job's PATH and the user PATH the app re-reads from the registry); launch the installed app with its own `JOBADABRA_DATA_DIR`/`CONFIG_DIR` through the harness; drive first run to
the AI engine step and assert: the `nothing` card, the permission card shows the exact line, Allow runs the real official installer (a CI-only switch `JOBADABRA_AI_SETUP_REAL=1`, honoured only
with `CI=true`; the e2e run otherwise refuses real installers as today), the state reaches `sign-in` without a restart. Never signs in, never an AI call. Plus the npm row of 1/4.

## Out of scope (parked unless the owner says)
WSL installs; Windows on ARM; a Windows 11 machine (would need a paid runner or the owner's PC).
