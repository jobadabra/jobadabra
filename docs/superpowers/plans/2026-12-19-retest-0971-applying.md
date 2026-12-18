# Applying retest 0.9.71: the four fixes first (A04, A07, A11, A06)

The owner's packaged-app retest of 0.9.71 listed what to fix first; coordinator 27 routed these four to session sa on 19 Dec 2026. Each is an AI judgment with a validated answer or one shared rule, never a keyword list (CLAUDE.md).

| PR | Finding | Root cause | Fix |
|---|---|---|---|
| 1/4 | A04: 7 jobs marked not eligible under "Needs you first" with the opt-in off | `renderer/ready-groups.js` chose jobs with `openToApply`, not `startable` | the groups use `startable` with the saved setting, from every caller |
| 2/4 | A07: Geneva proposed for a yes/no office-days question and a yes/no residence question | a detail proposed by label (`need-proposal.js` → `proposal-pick.js`) never meets the field's own choices when the fill reported none | the empty field carries its type and choices; a detail for a choice field goes through `formChoiceFor`, no match means no proposal |
| 3/4 | A11: an empty CHF salary control for a London job with a UK salary fact | `renderer/salary-market.js` matches location word fragments to the fact's label | the job's country from the AI place verdict; unknown means ask for the currency, never the profile's |
| 4/4 | A06: a restored form brought back 2027-02-01 under notice period | kept answers return with no AI (`app-core/src/extension.js`), skipping the field-meaning read | owner, 19 Dec 2026: "Re-check dates/numbers" + "Check once, then trust": a restored date or number the meaning read never saw gets one check, then is marked checked |

## Progress
- [ ] 1/4 A04
- [ ] 2/4 A07
- [ ] 3/4 A11
- [ ] 4/4 A06
