# Per-job automation limit and the Applying fixes (plan, 3 PRs)

Owner, 19 Dec 2026: "Yes, as written", then "Yes, with these changes", then "Maybe we don't need the report, we just triage them in the Applying screen"; the split: "Yes, 3 PRs in this order (Recommended)".

Rule: each job carries `maxAutomation` full | background. A captcha the person must solve or a sign-in wall seen on its form sets background for good (a passive check does not). A job runs at the lower of the batch's pick and its own limit. Fill it again keeps the job's mode unless its limit is background (ae's side). No report and no extra pop-up.

## PRs
1. **[ar] 1/3 the limit**: `desktop/renderer/max-automation.js`, kept on the stored check; the store's queue lowers Full automation; a CAPTCHA met mid-fill sets it; the Full automation split puts captcha and sign-in forms under Background. Guard `desktop/test/guards/safety/max-automation.test.js`.
2. **[ar] 2/3 the outcome tags**: Jobs and Applying rows show "Sends itself", "Waits for your Submit · <reason>", "In your Chrome" (no tag before a check), replacing "Full auto · you submit". Full automation batches already check each form before queueing; Background batches stay unchecked (owner, 19 Dec 2026: "No, leave it (Recommended)"). Jobs rows say "Can send itself".
3. **[ar] 3/3 the Applying fixes**: one need-you count; rows say what the drawer holds; "Submission needs verification" first; the session menu leads with its own actions; one click switches rows; Fill your details layout and wording.

## Progress
- [x] 1/3 the limit (#4966) (proof: desktop/test/guards/safety/max-automation.test.js @1217c24c)
- [x] 2/3 the outcome tags (#4972) (proof: desktop/test/unit/renderer/outcome-tag.test.js @deee9a09)
- [ ] 3/3 the Applying fixes
