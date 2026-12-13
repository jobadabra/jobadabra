# Crash reports and usage steps

**Verdict:** errors go to Sentry, steps go to PostHog, both only from an installed build with Technical reports on. No SDKs: the app builds
each event itself, so only the fields below leave the computer.

| | Sentry (crashes) | PostHog (steps) |
|---|---|---|
| Code | `desktop/lib/sentry.js`, engine: `src/crash_reporting.py` | `desktop/lib/analytics.js` |
| Where | `config/analytics.json` → `sentry_dsn` (EU region, `de.sentry.io`) | `posthog_key`, `posthog_host` (EU) |
| Sends | error type, scrubbed message, frames (file, function, line), version, platform, install id, run id; native crashes as minidumps | event name from a fixed list + flags/numbers/short words; install id; no person profile, no IP location |
| Never | local variables, request data, breadcrumbs, CV, answers, mail, jobs, companies, paths | text a person wrote, screen content or recordings, keystrokes, autocapture |
| Off when | dev copy (`npm start`), demo, CI, Technical reports off, no DSN/key | same |

- DSN and project key are public by design (they only let a client send events): they live in the public repo's config.
- Env overrides: `JOBADABRA_SENTRY_DSN`, `JOBADABRA_POSTHOG_KEY`, `JOBADABRA_POSTHOG_HOST`.
- What the app records for itself (`telemetry.record`: crash, run_failed, run_warning, stuck) is also sent to Sentry, deduplicated (one per problem per 10 min, 30 an hour).
- The engine gets `JOBADABRA_SENTRY_DSN` only when reports are on, and reports unhandled exceptions.
- Events (PostHog): app_start, page_view, setup_step, search_done, first_search_done, kit_prepared, apply_started, applied, feedback_sent, screen_time, ui_click, ui_stuck, palette_empty, feature_step, feature_hint, flow_start, flow_end.
- **Flow health** (12 Dec 2026, owner): each attempt at a key flow (Connect Gmail, Connect Google, AI setup, the CV import, Apply in Chrome and in the background, Apply to jobs…, Find jobs, Tailor CV, the job's cover letter, the application kit, Check Gmail, connecting the Chrome extension) sends `flow_start` and `flow_end`: flow, route, random attempt id, outcome, last step, reason code, seconds. A hang is `abandoned` after the flow's time limit, or told at the next start when the app was closed. The same two go to the site as a technical report of kind `flow`. Never an error's text (`desktop/lib/flow-health.js`).
- **Time and clicks** (13 Oct 2026, owner): `screen_time` = whole seconds on a screen, split active (input in the last 60 s) and idle, sent when the screen changes or the window hides; `ui_click` = a control's own name (data attribute or id, never its label) and its place in the window in whole percents. Not sent from typing fields; never any text (`desktop/renderer/usage-signals.js`, validated in `usageEvent`).
- **Where people get stuck** (13 Dec 2026, owner): `ui_stuck` = a button after which the page did not change for 1 s, or pressed 3 or more times in a row: the named place, the button's own id or first class, how many presses, whether anything changed. `palette_empty` = a ⌘K search that found nothing, never what was typed. Our own watch (`desktop/renderer/stuck-signals.js`), not PostHog's: its SDK reads the pressed element's text. A background change within that second hides a dead press, so the count is a floor.
- **Why a feature is never used** (13 Dec 2026, owner): `feature_step` = a feature's fixed name and the step the person reached, once each: `not-ready` (no interview, so nothing to record), `unseen`, `unused` (its button was readable on screen), `used`. Never which job or interview. The rules: `desktop/lib/feature-rules.js`; the counting: `desktop/lib/feature-steps.js`; the buttons: `desktop/renderer/feature-signals.js`.
- **Hints** (13 Dec 2026, owner): `feature_hint` = a feature's fixed name, `where` (`app`, or `tour` for a mini-tour: `tour-job`, `tour-sessions`, `tour-interviews`, `tour-profile`; or `weekly`, the last block of the Monday report) and the answer (`shown`, `opened`, `not-now`), once each per person. `feature_step` says `hint: true` on `used` when a hint for that feature was shown before: it followed the hint, which is not proof that the hint caused it. Never which job, interview or Profile fact: a missing fact is told as `fact` (`desktop/lib/feature-hints.js`).
- Our own telemetry (`shared/telemetry.js`, private repo `jobadabra-web`) stays: health, the setup funnel, form and control learning data, GitHub triage.

## Beta-tester extras (2 Oct 2026; tied to the beta since 0.5, 3 Oct)
- **Trail:** every Sentry report carries the last 25 step names (the PostHog event names and page names), so "what was the user doing" is on the report.
- **Run log, beta testers only:** Settings → Technical reports shows "Beta tester…" only when the beta is on (Settings → Diagnostics → Beta); off until switched on (setting `testerLogs`; an earlier `alphaLogs` choice still counts).
  A failed or hung run then attaches the last 200 lines of `logs/engine.log` (scrubbed per line, 40 KB max) to its Sentry report. Never to our own telemetry store.
- **Everyone else:** a person on stable never sees the switch, so their app has no way to send logs.
