# More AI engines: Gemini, Antigravity, OpenRouter

Owner, 14 Dec 2026: add Google (Gemini / Antigravity) and OpenRouter beside Claude and OpenAI. OpenCode was dropped the same day.
Gemini CLI is left out: Google moved free and AI Pro/Ultra accounts off it on 18 June 2026.

| Engine | Paid by | Runs | Models (small / main / big) |
|---|---|---|---|
| Gemini API | the person's key | this computer and Always on | gemini-3.5-flash-lite / gemini-4-hydrogen / gemini-4-carbon |
| Antigravity | their Google AI plan | this computer only | Hydrogen low / Hydrogen medium / Carbon high, when their install lists them |
| OpenRouter | the person's key | this computer and Always on | Claude Haiku / Sonnet / Opus 5.5, or one model they pick for all three |

## Progress
- [x] 1/2 Engines: app and Python adapters, models and prices, errors, the family rule, contract tests on fakes. Nobody can pick them yet. (proof: desktop/test/unit/main/ai-engines-more.test.js)
- [x] 2/2 Choice: key saving and check, Settings cards, wizard, Model menu, ⌘K, 7 languages, Always on secrets in the workflows; the site's engine lists first (jobadabra-web `shared/engines.js`, `shared/search-report.js`, answer counts). (proof: desktop/test/unit/renderer/ai-engines-choice.test.js)
- [ ] One real call per engine before release, asked first (nothing has run against a real service).

## Known gaps
- Antigravity's headless input is text only: a picture, a scanned PDF and a web search are refused with a clear error. Its terms and `tools: []` are read from its docs, not tried; an answer reached with a tool is thrown away.
- The job-board web search stays on Claude and Codex, as it already does for an OpenAI key.
- Google's search fee ($14 per 1,000 after 5,000 free a month) is not in the run's AI cost.
