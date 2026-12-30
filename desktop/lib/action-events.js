// The main actions a person takes, counted as PostHog's `action` {action, ok} (lib/analytics.js): one wrapper on ipcMain.handle, so every listed press is counted wherever its handler lives.
// Why (15 Dec 2026, owner: "I want to have as many analytics as possible"): the sweep found these presses sent no usage event (the PR lists them). A step that already has its own event
// (search_done, apply_started, kit_prepared, applied, feedback_sent, flow_start/flow_end for Connect Gmail/Google, AI setup, CV import, Tailor, the letter, Check Gmail) is not listed again.
// Invariants:
//   - only the action's fixed name below and whether the handler answered ok leave; never an argument, an answer or an error's text;
//   - the handler runs and answers exactly as before: the count is taken after it, and a count that fails is ignored;
//   - every name here is a real handler (test/unit/main/action-events.test.js), so a renamed channel cannot go quiet unseen.
// Guard: test/unit/main/action-events.test.js.

/** IPC channel -> the action's name in PostHog, by area. */
export const ACTIONS = Object.freeze({
  // Jobs and search
  addLead: 'job_added', importJob: 'job_imported', deleteJob: 'job_deleted', setStage: 'stage_set', setStatus: 'status_set', markOutcome: 'outcome_marked',
  unapplyJob: 'applied_undone', undoDismiss: 'dismiss_undone', addApplied: 'applied_added', undoSetAside: 'set_aside_undone', matchCheck: 'match_checked', loosenSearch: 'search_loosened',
  rescoreOutdated: 'rescored', exportJobs: 'jobs_exported', reviewRejection: 'rejection_reviewed', stopTask: 'task_stopped',
  // Strategy and boards
  addRoles: 'roles_added', addPlaces: 'places_added', editGoal: 'goal_edited', editTargets: 'targets_edited', draftStrategy: 'strategy_drafted', setDailyTarget: 'daily_target_set',
  boardAdd: 'board_added', boardRemove: 'board_removed', boardAsk: 'board_asked',
  // Applying
  applyCheckConfirm: 'batch_confirmed', readyRun: 'ready_run', readySend: 'ready_sent', readyStop: 'ready_stopped', takeOverClaude: 'claude_takeover',
  tailorTop: 'tailor_top', jobLetterAgain: 'letter_again', coverLetterApprove: 'cover_letter_approved', rememberAnswer: 'answer_remembered', standardAnswers: 'standard_answers',
  answerQuestion: 'question_answered', dismissQuestion: 'question_dismissed', openTailoredCv: 'tailored_cv_opened', reportFormSent: 'form_reported',
  // Profile and CV
  buildCvSave: 'cv_built', experienceAddCv: 'cv_version_added', experienceAddLinkedin: 'experience_linkedin', importProfile: 'profile_imported', cvChange: 'cv_changed',
  linkedinImportRun: 'linkedin_export_imported', saveContact: 'contact_saved', saveDetailsFacts: 'facts_saved',
  // Interviews
  ivRecordStart: 'interview_recording', ivReview: 'interview_reviewed', interviewPrep: 'interview_prep', ivLink: 'interview_linked', ivRemindSet: 'interview_reminder_set',
  // Connections and switches (the snapshot says what is on; these say when it was pressed)
  hostedOn: 'always_on_on', hostedOff: 'always_on_off', hostedExport: 'always_on_export', hostedDelete: 'always_on_delete', alwaysOnGmailSet: 'always_on_gmail_set', cloudConsent: 'cloud_consent',
  linkedinJobsOn: 'linkedin_jobs_on', linkedinJobsOff: 'linkedin_jobs_off', easyApplyOn: 'easy_apply_on', easyApplyOff: 'easy_apply_off',
  linkedinMessagesSet: 'linkedin_messages_set', linkedinMessagesReadNow: 'linkedin_messages_read',
  gmailDisconnect: 'gmail_disconnected', googleDisconnect: 'google_disconnected', desktopAiConnect: 'desktop_ai_connected', desktopAiDisconnect: 'desktop_ai_disconnected',
  desktopAiUndo: 'desktop_ai_undo', notifySave: 'notify_saved', mailChoiceSet: 'mail_choice_set', phoneTelegramSet: 'form_link_telegram_set', setAutomation: 'automation_set', poolShareSet: 'pool_share_set',
  setAiEngine: 'ai_engine_set', startFreeAi: 'free_ai_started', setAiFallback: 'ai_fallback_set', setOpenRouterModel: 'openrouter_model_set',
  extensionInstall: 'extension_install', moveToNotion: 'moved_to_notion', keepOnThisMac: 'kept_on_mac',
  // Plan and the app
  planCheckout: 'plan_checkout', planRedeem: 'plan_redeemed', licenseSet: 'license_set', proWaitlistJoin: 'pro_waitlist', backupNow: 'backup_made', backupChoose: 'backup_folder_set',
  setLocale: 'language_set', setTheme: 'theme_set', setTextSize: 'text_size_set', betaSet: 'beta_set', updateInstall: 'update_install', sendTesterBug: 'tester_bug_sent',
});

const NAME = /^[a-z][a-z0-9_]{0,29}$/;

/** handle(name, fn) -> the same, with a listed name's answer counted: track('action', {action, ok}). ok is false for a throw or an answer {ok: false}. */
export function countActions(handle, track) {
  return (name, fn) => {
    const action = ACTIONS[name];
    if (!action || !NAME.test(action)) return handle(name, fn);
    const tell = ok => { try { track('action', {action, ok}); } catch { /* a count never breaks a press */ } };
    return handle(name, async (...args) => {
      let answer;
      try { answer = await fn(...args); } catch (error) { tell(false); throw error; }
      tell(!(answer && typeof answer === 'object' && answer.ok === false));
      return answer;
    });
  };
}
