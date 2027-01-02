// The window's only bridge to the app: named actions, no Node access, no secret values.
const {contextBridge, ipcRenderer} = require('electron');

// A window newer than the app behind it (code updated while the app ran, then the window reloaded) calls
// actions the running app doesn't have yet: the window is told once, so it can offer a restart.
// Notion later: an action that needs Notion answers {needsNotion, reason} (lib/notion-gate.js). The window is told once
// (pilot-needs-notion), opens the connect prompt, and after a connect runs the same action again (retryNotionNeed).
let need = null;
const call = name => (...args) => ipcRenderer.invoke(name, ...args).then(result => {
  if (result && result.needsNotion) { need = {name, args, reason: result.reason}; window.dispatchEvent(new Event('pilot-needs-notion')); }
  // The data is on this Mac and the action runs off it (Always on): the window offers the move (Connect and move), then runs the same action again.
  if (result && result.needsMove) { need = {name, args, reason: result.reason}; window.dispatchEvent(new CustomEvent('pilot-needs-move', {detail: {reason: result.reason, text: result.text}})); }
  // Apply with no Chrome extension to fill the form (lib/extension-gate.js): the window explains why and guides the install.
  if (result && result.needsExtension) window.dispatchEvent(new CustomEvent('pilot-needs-extension', {detail: {state: result.state, text: result.text}}));
  // An AI task whose AI cannot run (lib/ai-needed.js, owner 8 Dec 2026): the press waits while the window asks "Your AI isn't working yet" (renderer/ai-needed-ask.js);
  // its one button, Fix in Settings, opens the AI settings and lets the press go with its answer (pilot-ai-stay; owner, 11 Dec 2026). Only plain words cross, as the event's detail.
  if (result && result.needsAi) return new Promise(resolve => {
    const stay = () => { window.removeEventListener('pilot-ai-retry', retry); resolve(result); };
    // Try again (owner, 17 Dec 2026: "Add Try again"): the app forgets the AI's kept stop and the same press runs again: one real AI call; another stop asks again.
    const retry = () => { window.removeEventListener('pilot-ai-stay', stay); ipcRenderer.invoke('aiRetry').then(() => resolve(call(name)(...args)), () => resolve(result)); };
    window.addEventListener('pilot-ai-stay', stay, {once: true});
    window.addEventListener('pilot-ai-retry', retry, {once: true});
    window.dispatchEvent(new CustomEvent('pilot-needs-ai', {detail: {reason: String(result.reason || ''), fix: String(result.fix || ''), engine: String(result.engine || ''), retry: !!result.retry, held: !!result.held, previous: String(result.previous || '')}}));
  });
  // First Apply (lib/apply-choice-gate.js): the pressed action waits while the window asks how to apply (renderer/pages/apply-choice.js), then runs
  // again; Not now answers {cancelled}. Plain events both ways: nothing crosses the bridge but the event's name.
  if (result && result.needsApplyChoice) return new Promise(resolve => {
    const done = again => { window.removeEventListener('pilot-apply-chosen', yes); window.removeEventListener('pilot-apply-not-chosen', no); resolve(again ? call(name)(...args) : {ok: false, cancelled: true, error: ''}); };
    const yes = () => done(true), no = () => done(false);
    window.addEventListener('pilot-apply-chosen', yes);
    window.addEventListener('pilot-apply-not-chosen', no);
    window.dispatchEvent(new Event('pilot-needs-apply-choice'));
  });
  return result;
}, error => {
  if (/No handler registered/.test(String(error?.message))) {
    window.dispatchEvent(new Event('pilot-outdated'));
    // Every screen that prints error.message prints this plain line, never "Error invoking remote method 'x': No handler registered" (renderer/errors.js has the same words).
    throw new Error('Jobadabra was updated while it was open. Restart it to use this.');
  }
  throw error;
});
contextBridge.exposeInMainWorld('pilot', {
  platform: process.platform,
  takeNotionNeed: () => (need ? {name: need.name, reason: need.reason} : null),
  retryNotionNeed: () => (need ? ipcRenderer.invoke(need.name, ...need.args) : Promise.resolve(null)),
  state: call('state'), notifyState: call('notifyState'), notifySave: call('notifySave'), notifyResend: call('notifyResend'), phoneTelegramSet: call('phoneTelegramSet'), phoneState: call('phoneState'), phoneApplying: call('phoneApplying'), phoneBegin: call('phoneBegin'), phoneLook: call('phoneLook'), phoneAllow: call('phoneAllow'), phoneRefuse: call('phoneRefuse'), phoneDisconnect: call('phoneDisconnect'), phoneStoreAccess: call('phoneStoreAccess'), notifyJoin: call('notifyJoin'), notifyJoinAgain: call('notifyJoinAgain'), mailChoices: call('mailChoices'), mailChoiceSet: call('mailChoiceSet'), emailConsentView: call('emailConsentView'), emailConsentAsked: call('emailConsentAsked'), emailConsentGive: call('emailConsentGive'), notifyMoment: call('notifyMoment'), notifyMomentShown: call('notifyMomentShown'), saveSettings: call('saveSettings'), saveSecret: call('saveSecret'),
  lookAround: call('lookAround'), leaveDemo: call('leaveDemo'),
  checkAnthropic: call('checkAnthropic'), chooseCv: call('chooseCv'), buildCvDraft: call('buildCvDraft'), buildCvSave: call('buildCvSave'), buildCvDownload: call('buildCvDownload'),
  draftStrategy: call('draftStrategy'), cachedDraft: call('cachedDraft'), cacheDraftEdits: call('cacheDraftEdits'), draftEditLists: call('draftEditLists'), draftTextOutline: call('draftTextOutline'), draftTextEdit: call('draftTextEdit'), saveStrategy: call('saveStrategy'),
  logs: {days: call('logsDays'), tail: call('logsTail'), search: call('logsSearch'), show: call('logsShow')},
  exportJobs: call('exportJobs'), undoDismiss: call('undoDismiss'), applyReadiness: call('applyReadiness'), applyReadinessMatch: call('applyReadinessMatch'), applyReadinessStored: call('applyReadinessStored'), queueJobMissing: call('queueJobMissing'), triageCancel: call('triageCancel'), jobs: call('jobs'), usage: call('usage'), discovery: call('discovery'), visitsHide: call('visitsHide'), uiLog: call('uiLog'), calendarJobs: call('calendarJobs'), calendarRecordings: call('calendarRecordings'), audience: call('audience'), runs: call('runs'), runDetail: call('runDetail'), notionOAuth: call('notionOAuth'), notionOAuthCancel: call('notionOAuthCancel'), cvChange: call('cvChange'), cvReview: call('cvReview'), cvApply: call('cvApply'), cvChangeDone: call('cvChangeDone'), backupNow: call('backupNow'), showBackups: call('showBackups'), olderFolder: call('olderFolder'), trashOlderFolder: call('trashOlderFolder'), backupStatus: call('backupStatus'), backupChoose: call('backupChoose'), resetProfile: call('resetProfile'), exportProfile: call('exportProfile'), importProfile: call('importProfile'), lastReset: call('lastReset'), contact: call('contact'), saveContact: call('saveContact'), detailsFacts: call('detailsFacts'), detailsFactsNow: call('detailsFactsNow'), zoneSuggestions: call('zoneSuggestions'), saveDetailsFacts: call('saveDetailsFacts'), resolveDetailsConflict: call('resolveDetailsConflict'), undoDetailsTidy: call('undoDetailsTidy'), moveCvGaps: call('moveCvGaps'), undoCvGaps: call('undoCvGaps'), listMeanings: call('listMeanings'), keepTypo: call('keepTypo'), undoSetAside: call('undoSetAside'), chooseFactAnswer: call('chooseFactAnswer'), contactProposals: call('contactProposals'), checkMail: call('checkMail'), refresh: call('refresh'), setStatus: call('setStatus'), setStage: call('setStage'), deleteJob: call('deleteJob'), clearJobsPlan: call('clearJobsPlan'), clearJobs: call('clearJobs'), focus: call('focus'), sessions: call('sessions'), sessionOutput: call('sessionOutput'), sessionSnapshot: call('sessionSnapshot'), sessionTranscript: call('sessionTranscript'), sessionWrite: call('sessionWrite'), sessionResize: call('sessionResize'), sessionStop: call('sessionStop'), sessionResume: call('sessionResume'), sessionRemove: call('sessionRemove'), sessionSubmitted: call('sessionSubmitted'), sessionFinish: call('sessionFinish'), sessionRestart: call('sessionRestart'), sessionFillAgain: call('sessionFillAgain'), sessionAnswerHeld: call('sessionAnswerHeld'), sessionDrafts: call('sessionDrafts'), sessionDraft: call('sessionDraft'), sessionReopen: call('sessionReopen'), sessionsStopExtension: call('sessionsStopExtension'), sessionsCancelAll: call('sessionsCancelAll'), sessionFillField: call('sessionFillField'), sessionRememberQueuedAnswer: call('sessionRememberQueuedAnswer'), sessionProposalUse: call('sessionProposalUse'), saveContactField: call('saveContactField'), contactKeysFor: call('contactKeysFor'), salaryMarketFor: call('salaryMarketFor'), formChoiceFor: call('formChoiceFor'), sessionCancel: call('sessionCancel'), sessionSkip: call('sessionSkip'), sessionsLeftOpen: call('sessionsLeftOpen'), unapplyJob: call('unapplyJob'), notSubmitted: call('notSubmitted'), focusDone: call('focusDone'), interviewHappened: call('interviewHappened'), focusHistory: call('focusHistory'), itemJob: call('itemJob'), reassignEmail: call('reassignEmail'), interviewPrep: call('interviewPrep'), describeJob: call('describeJob'), feedbackAction: call('feedbackAction'), dailyTarget: call('dailyTarget'), setDailyTarget: call('setDailyTarget'), reviewRejection: call('reviewRejection'), apply: call('apply'), applyBatchStop: call('applyBatchStop'), applyBatchForget: call('applyBatchForget'), applyBatchState: call('applyBatchState'), applyCheckRead: call('applyCheckRead'), applyCheckMatch: call('applyCheckMatch'), applyCheckConfirm: call('applyCheckConfirm'), applyCheckCancel: call('applyCheckCancel'), applyOne: call('applyOne'), applyWithClaude: call('applyWithClaude'), takeOverClaude: call('takeOverClaude'), sitePassword: call('sitePassword'), credentials: call('credentials'), credentialReveal: call('credentialReveal'), credentialDelete: call('credentialDelete'), credentialAssign: call('credentialAssign'), claudeReady: call('claudeReady'), pageView: call('pageView'), swipeAllowed: call('swipeAllowed'), claudePrereqs: call('claudePrereqs'), googleStatus: call('googleStatus'), googleConnect: call('googleConnect'), googleConnectCancel: call('googleConnectCancel'), googleDisconnect: call('googleDisconnect'), gmailStatus: call('gmailStatus'), gmailConnect: call('gmailConnect'), gmailConnectCancel: call('gmailConnectCancel'), gmailTest: call('gmailTest'), gmailDisconnect: call('gmailDisconnect'), openTabs: call('openTabs'), formsOpen: call('formsOpen'), extensionSeen: call('extensionSeen'), extensionInstall: call('extensionInstall'), extensionPage: call('extensionPage'), extensionStore: call('extensionStore'), strayChrome: call('strayChrome'), quitStrayChrome: call('quitStrayChrome'), extensionShow: call('extensionShow'), extensionOptions: call('extensionOptions'), openQuestions: call('openQuestions'), learnedLabels: call('learnedLabels'), learnedSources: call('learnedSources'), jobQuestions: call('jobQuestions'), jobQuestionOnly: call('jobQuestionOnly'), addApplied: call('addApplied'), importJob: call('importJob'), addLead: call('addLead'), proposeLead: call('proposeLead'), clipboardImage: call('clipboardImage'), standardAnswers: call('standardAnswers'), rebuildImpact: call('rebuildImpact'), rescoreOutdated: call('rescoreOutdated'), refreshLocations: call('refreshLocations'), cached: call('cached'), strategyData: call('strategyData'), answerQuestion: call('answerQuestion'), dismissQuestion: call('dismissQuestion'), rememberAnswer: call('rememberAnswer'), keepAnswer: call('keepAnswer'), secretHints: call('secretHints'), preferencesParse: call('preferencesParse'),
  tailorCv: call('tailorCv'), tailorRequest: call('tailorRequest'), tailorTop: call('tailorTop'), cloudOne: call('cloudOne'), cloudOneState: call('cloudOneState'), cloudOneLooked: call('cloudOneLooked'), readyState: call('readyState'), readyTonight: call('readyTonight'), readySend: call('readySend'), readyRun: call('readyRun'), readyTop: call('readyTop'), readyCodes: call('readyCodes'), readyAgain: call('readyAgain'), readyStop: call('readyStop'), readyOpen: call('readyOpen'), readyLive: call('readyLive'), readyVideo: call('readyVideo'), readyDone: call('readyDone'), readyDeleteAll: call('readyDeleteAll'), readySettings: call('readySettings'), openTailoredCv: call('openTailoredCv'), cvStatus: call('cvStatus'), cvOf: call('cvOf'), matchCheck: call('matchCheck'), tuneProposals: call('tuneProposals'), tuneApply: call('tuneApply'), matchSaved: call('matchSaved'), cvCheckStatus: call('cvCheckStatus'), cvCheckRun: call('cvCheckRun'), cvCheckAi: call('cvCheckAi'), importCv: call('importCv'), experienceGet: call('experienceGet'), linkedinStatus: call('linkedinStatus'), linkedinConnect: call('linkedinConnect'), linkedinDisconnect: call('linkedinDisconnect'), experienceAddCv: call('experienceAddCv'), experienceAddLinkedin: call('experienceAddLinkedin'), experienceRemove: call('experienceRemove'), experienceAddSkills: call('experienceAddSkills'), experienceTell: call('experienceTell'), experienceSaveFacts: call('experienceSaveFacts'), experienceAsked: call('experienceAsked'), experienceAnswer: call('experienceAnswer'), experienceRemoveAdded: call('experienceRemoveAdded'), experienceRematch: call('experienceRematch'), viewBaseCv: call('viewBaseCv'), showCvFolder: call('showCvFolder'),
  portrait: call('portrait'), portraitRefresh: call('portraitRefresh'),
  coverLetter: call('coverLetter'), coverLetterDraft: call('coverLetterDraft'), coverLetterSave: call('coverLetterSave'), coverLetterApprove: call('coverLetterApprove'), coverLetterOpen: call('coverLetterOpen'), letterStyle: call('letterStyle'), letterStyleSave: call('letterStyleSave'), jobLetter: call('jobLetter'), jobLetterOpen: call('jobLetterOpen'), jobLetterSave: call('jobLetterSave'), jobLetterAgain: call('jobLetterAgain'),
  ivRecord: call('ivRecord'),
  deleteMoveNotes: call('deleteMoveNotes'), jobPage: call('jobPage'), jobPageCore: call('jobPageCore'), jobPageRest: call('jobPageRest'), jobPageFiles: call('jobPageFiles'), tailoredCvSave: call('tailoredCvSave'), answerWhys: call('answerWhys'), jobPosting: call('jobPosting'), jobFileSave: call('jobFileSave'), textOutline: call('textOutline'), textEdit: call('textEdit'), reportsInsights: call('reportsInsights'), insightFeedback: call('insightFeedback'), suggestionAnswer: call('suggestionAnswer'),
  employers: call('employers'),
  employerActive: call('employerActive'),
  employersFromPage: call('employersFromPage'),
  boardCheck: call('boardCheck'),
  boardAdd: call('boardAdd'),
  boardRemove: call('boardRemove'), boardAsk: call('boardAsk'), boardNews: call('boardNews'),
  formFills: call('formFills'), reportsSearches: call('reportsSearches'), reportsSearch: call('reportsSearch'),
  formFill: call('formFill'),
  storeState: call('storeState'), keepOnThisMac: call('keepOnThisMac'), moveToNotion: call('moveToNotion'),
  locale: call('locale'), setLocale: call('setLocale'),
  textSize: call('textSize'), setTextSize: call('setTextSize'), onZoomChanged: callback => ipcRenderer.on('zoomChanged', (_, value) => callback(value)),
  notionConnect: call('notionConnect'), telegramConnect: call('telegramConnect'), telegramDisconnect: call('telegramDisconnect'), setAutomation: call('setAutomation'), setTheme: call('setTheme'),
  onExperienceStep: callback => ipcRenderer.on('experienceStep', (_, step) => callback(step)),
  onAllowanceChanged: callback => ipcRenderer.on('allowanceChanged', () => callback()),
  sendHold: call('sendHold'), sendHoldChecked: call('sendHoldChecked'),
  moveData: call('moveData'), moveDataRunning: call('moveDataRunning'), moveDataStart: call('moveDataStart'), moveDataAgree: call('moveDataAgree'), moveDataCancel: call('moveDataCancel'), onMoveData: callback => ipcRenderer.on('moveData', (_, now) => callback(now)),
  onAccountChanged: callback => ipcRenderer.on('accountChanged', () => callback()),
  onCloudStep: callback => ipcRenderer.on('cloudStep', (_, step) => callback(step)), onReadinessStored: callback => ipcRenderer.on('readinessStored', (_, stored) => callback(stored)), onTriageStep: callback => ipcRenderer.on('triageStep', (_, step) => callback(step)), onAutoCheck: callback => ipcRenderer.on('autoCheck', (_, state) => callback(state)),
  officeState: call('officeState'), officeStart: call('officeStart'), officeCancel: call('officeCancel'), onOfficeProgress: callback => ipcRenderer.on('officeProgress', (_, step) => callback(step)),
  livePage: call('livePage'), liveOpen: call('liveOpen'), liveInput: call('liveInput'), liveClose: call('liveClose'), liveTrace: call('liveTrace'), liveQuiet: call('liveQuiet'), liveSubmit: call('liveSubmit'), liveShowSend: call('liveShowSend'), liveStop: call('liveStop'), onLiveEvent: callback => ipcRenderer.on('liveEvent', (_, event) => callback(event)),
  reviewRead: call('reviewRead'), reviewSet: call('reviewSet'), reviewFile: call('reviewFile'),   // the answers of a form in Ready to send (lib/review-answers.js)
  formFiles: call('formFiles'), formFileOpen: call('formFileOpen'),   // the CV in a form, by its name (lib/form-file-handlers.js)
  codeLook: call('codeLook'), codeUse: call('codeUse'), codeSend: call('codeSend'),   // the code a site e-mails after Send (lib/code-step.js)
  liveWindowOpen: call('liveWindowOpen'), liveWindowClose: call('liveWindowClose'), liveWindowSession: call('liveWindowSession'), onLiveWindow: callback => ipcRenderer.on('liveWindow', (_, event) => callback(event)),   // the page in its own window (lib/live-window.js)
  backgroundBrowserState: call('backgroundBrowserState'), backgroundBrowserStart: call('backgroundBrowserStart'), backgroundBrowserCancel: call('backgroundBrowserCancel'), onBackgroundBrowserProgress: callback => ipcRenderer.on('backgroundBrowserProgress', (_, step) => callback(step)),
  dataCancel: call('dataCancel'), showFile: call('showFile'), onDataProgress: callback => ipcRenderer.on('dataProgress', (_, progress) => callback(progress)),
  onStoreMoveProgress: callback => ipcRenderer.on('storeMoveProgress', (_, progress) => callback(progress)),
  onLeadStep: callback => ipcRenderer.on('leadStep', (_, step) => callback(step)),
  onPrepStep: callback => ipcRenderer.on('prepStep', (_, step) => callback(step)),
  onPrepBuilt: callback => ipcRenderer.on('prepBuilt', (_, done) => callback(done)),   // a kit built ahead (lib/auto-prep.js)
  markOutcome: call('markOutcome'),
  searchCoverage: call('searchCoverage'), roleIdeas: call('roleIdeas'), addRoles: call('addRoles'), editTargets: call('editTargets'), editGoal: call('editGoal'), stopTask: call('stopTask'), unqueueTask: call('unqueueTask'), loosenSearch: call('loosenSearch'), explainCoverage: call('explainCoverage'), addPlaces: call('addPlaces'),
  dismissReason: call('dismissReason'), intelSnapshot: call('intelSnapshot'), benchmarkLines: call('benchmarkLines'),
  license: call('license'), licenseSet: call('licenseSet'), licenseRemove: call('licenseRemove'), planState: call('planState'), planCheckout: call('planCheckout'), planSignin: call('planSignin'), planRedeem: call('planRedeem'), proWaitlistJoin: call('proWaitlistJoin'),
  onAllowance: callback => ipcRenderer.on('allowance', (_, state) => callback(state)),
  onAiStopped: callback => ipcRenderer.on('aiStopped', (_, stop) => callback(stop)), aiRetry: call('aiRetry'),   // any AI call stopped for good (lib/app-allowance.js tellStop): the app-wide pop-up
  onAiKeyRenewed: callback => ipcRenderer.on('aiKeyRenewed', () => callback()),   // the app made Built-in AI's key again (lib/ai-free.js keepKey)
  onAiKeyRejected: callback => ipcRenderer.on('aiKeyRejected', (_, info) => callback(info)),   // the provider refused the saved AI key (lib/ai-key-health.js): one pop-up that opens Connections → AI
  onAiCap: callback => ipcRenderer.on('aiCap', (_, cap) => callback(cap)),   // a Free AI line reached (lib/ai-caps.js): the top-up dialog
  onFewJobs: callback => ipcRenderer.on('few-jobs', (_, info) => callback(info)),
  onVisitRead: callback => ipcRenderer.on('visit-read', (_, answer) => callback(answer)),
  onVisitClaudeDone: callback => ipcRenderer.on('visit-claude-done', (_, result) => callback(result)),
  telemetryRecord: call('telemetryRecord'), telemetryShown: call('telemetryShown'), telemetrySet: call('telemetrySet'), testerLogsSet: call('testerLogsSet'), practiceInfo: call('practiceInfo'), practiceCaught: call('practiceCaught'),
  reportFormGet: call('reportFormGet'), reportFormSet: call('reportFormSet'), reportFormSent: call('reportFormSent'), reportFormDeleteAll: call('reportFormDeleteAll'),
  poolShareGet: call('poolShareGet'), poolShareSet: call('poolShareSet'), poolShareShown: call('poolShareShown'),
  updateState: call('updateState'), updateStatus: call('updateStatus'), updateCheck: call('updateCheck'), updateInstall: call('updateInstall'), updateProgress: call('updateProgress'), updateTold: call('updateTold'), changelogLink: call('changelogLink'), betaState: call('betaState'), betaSet: call('betaSet'), testSet: call('testSet'), betaRollback: call('betaRollback'),
  buildState: call('buildState'), restartApp: call('restartApp'),
  onUpdate: callback => ipcRenderer.on('update', (_, offer) => callback(offer)),
  onUpdateChannel: callback => ipcRenderer.on('updateChannel', (_, channel) => callback(channel)),   // the menu's Update Channel changed it
  sendFeedback: call('sendFeedback'), sendTesterBug: call('sendTesterBug'), feedbackPrepare: call('feedbackPrepare'), connectTries: call('connectTries'), feedbackReplies: call('feedbackReplies'), feedbackReplyClose: call('feedbackReplyClose'),
  asksPending: call('asksPending'), asksAnswer: call('asksAnswer'), onAskMoment: callback => ipcRenderer.on('askMoment', () => callback()),
  feedbackProfile: call('feedbackProfile'), leaveReason: call('leaveReason'),
  onAskWhyLeaving: callback => ipcRenderer.on('askWhyLeaving', () => callback()),
  startFreeAi: call('startFreeAi'),
  claudeCodeStatus: call('claudeCodeStatus'), verifyClaudeCode: call('verifyClaudeCode'), setAiEngine: call('setAiEngine'), useAiEngine: call('useAiEngine'),
  antigravityStatus: call('antigravityStatus'), verifyAntigravity: call('verifyAntigravity'), checkGemini: call('checkGemini'), checkOpenRouter: call('checkOpenRouter'), openRouterModels: call('openRouterModels'), setOpenRouterModel: call('setOpenRouterModel'),
  codexStatus: call('codexStatus'), verifyCodex: call('verifyCodex'), planChooseFile: call('planChooseFile'), planInstall: call('planInstall'), planSignIn: call('planSignIn'), planCancel: call('planCancel'), planOpenGuide: call('planOpenGuide'), desktopAiApp: call('desktopAiApp'), desktopAiHelp: call('desktopAiHelp'), desktopAiState: call('desktopAiState'), desktopAiConnect: call('desktopAiConnect'), desktopAiDisconnect: call('desktopAiDisconnect'), desktopAiChanges: call('desktopAiChanges'), desktopAiUndo: call('desktopAiUndo'), planSupportDetails: call('planSupportDetails'), checkOpenAI: call('checkOpenAI'),
  setAiFallback: call('setAiFallback'), dismissEngineOffer: call('dismissEngineOffer'),
  onOpenFeedback: callback => ipcRenderer.on('openFeedback', () => callback()),
  onFind: callback => ipcRenderer.on('find', (_, what) => callback(what)),
  onOpenInterviews: callback => ipcRenderer.on('openInterviews', () => callback()),
  onUpdateProgress: callback => ipcRenderer.on('updateProgress', (_, state) => callback(state)),
  onUpdateShow: callback => ipcRenderer.on('updateShow', () => callback()),
  onNotionProgress: callback => ipcRenderer.on('notionProgress', (_, progress) => callback(progress)),
  onDraftProgress: callback => ipcRenderer.on('draftProgress', (_, progress) => callback(progress)),
  onSaveProgress: callback => ipcRenderer.on('saveProgress', (_, progress) => callback(progress)),
  onSettingsProgress: callback => ipcRenderer.on('settingsProgress', (_, progress) => callback(progress)),   // a Search settings save, as it goes (renderer/save-progress.js)
  onApplyProgress: callback => ipcRenderer.on('applyProgress', (_, text) => callback(text)),
  onApplyBatch: callback => ipcRenderer.on('applyBatch', (_, state) => callback(state)),   // the Apply batch while it prepares (lib/apply-batch-state.js)
  retrySave: call('retrySave'),
  onRunEnded: callback => ipcRenderer.on('runEnded', (_, run) => callback(run)),   // a finished run for the window to announce (lib/app-notify.js announceRuns)
  noticesList: call('noticesList'), noticeKeep: call('noticeKeep'), noticesRead: call('noticesRead'),
  onNotices: callback => ipcRenderer.on('notices', () => callback()),   // the history has a new line (lib/notice-history.js)
  onToast: callback => ipcRenderer.on('toast', (_, toast) => callback(toast)),
  onToastGone: callback => ipcRenderer.on('toastGone', (_, words) => callback(words)),   // macOS showed the notification after all (lib/app-notify.js)
  onOpenTarget: callback => { ipcRenderer.on('openTarget', (_, target) => callback(target)); ipcRenderer.send('appLinksReady'); },   // a clicked notification (lib/targets.js)
  onReview: callback => ipcRenderer.on('review', (_, state) => callback(state)),
  reviewWatch: call('reviewWatch'), reviewStates: call('reviewStates'), reviewFocus: call('reviewFocus'), reviewReload: call('reviewReload'),
  onSession: callback => ipcRenderer.on('session', (_, event, payload) => callback(event, payload)),
  onTelegramWaiting: callback => ipcRenderer.on('telegramWaiting', (_, username) => callback(username)),
  command: call('command'),
  interviews: {drafts: call('ivDrafts'), transcript: call('ivTranscript'), add: call('ivAdd'), recordStart: call('ivRecordStart'),
    recordChunk: call('ivRecordChunk'), recordStop: call('ivRecordStop'), transcribe: call('ivTranscribe'), prefetch: call('ivPrefetch'), saveDraft: call('ivSaveDraft'),
    discard: call('ivDiscard'), save: call('ivSave'), saved: call('ivSaved'), link: call('ivLink'), review: call('ivReview'), insights: call('ivInsights'), insightStep: call('ivInsightStep'), remove: call('ivDelete'), copyInfo: call('ivCopyInfo'), saveCopy: call('ivSaveCopy'),
    remindGet: call('ivRemindGet'), remindSet: call('ivRemindSet'), recordings: call('ivRecordings'), access: call('mediaAccess'), tapAvailable: call('ivTapAvailable'), tapStart: call('ivTapStart'), openPrivacy: call('openPrivacy'), relaunch: call('relaunch')},
  onInterviewProgress: callback => ipcRenderer.on('ivProgress', (_, step) => callback(step)),
  onCallLevel: callback => ipcRenderer.on('ivLevel', (_, level) => callback(level)),
  linkedinImportState: call('linkedinImportState'), linkedinImportRun: call('linkedinImportRun'), linkedinImportApply: call('linkedinImportApply'), linkedinImportCancel: call('linkedinImportCancel'), linkedinImportDisconnect: call('linkedinImportDisconnect'),
  onLinkedinImportStep: callback => ipcRenderer.on('linkedinImportStep', (_, step) => callback(step)),
  linkedinJobsState: call('linkedinJobsState'), linkedinJobsAsked: call('linkedinJobsAsked'), linkedinJobsAnswer: call('linkedinJobsAnswer'), linkedinJobsConnect: call('linkedinJobsConnect'), linkedinJobsSignIn: call('linkedinJobsSignIn'), linkedinJobsOn: call('linkedinJobsOn'), linkedinJobsOff: call('linkedinJobsOff'),
  alwaysOnGmailState: call('alwaysOnGmailState'), alwaysOnGmailSet: call('alwaysOnGmailSet'),   // Gmail on Always on (lib/hosted-gmail.js)
  accountDevices: call('accountDevices'), accountDeviceSignOut: call('accountDeviceSignOut'), accountSignIn: call('accountSignIn'), welcomeSignIn: call('welcomeSignIn'), accountRefused: call('accountRefused'), accountRefusedAct: call('accountRefusedAct'),   // the account's signed-in devices (lib/account-devices-handlers.js)
  linkedinMessagesState: call('linkedinMessagesState'), linkedinMessagesSet: call('linkedinMessagesSet'), linkedinMessagesReadNow: call('linkedinMessagesReadNow'),   // LinkedIn messages, read directly (lib/linkedin-messages.js)
  extensionUpdate: call('extensionUpdate'),
  easyApplyState: call('easyApplyState'), easyApplyOn: call('easyApplyOn'), easyApplyOff: call('easyApplyOff'),
  hostedState: call('hostedState'), hostedMoment: call('hostedMoment'), hostedMomentShown: call('hostedMomentShown'), serverDataKept: call('serverDataKept'), hostedKey: call('hostedKey'), restoreOffered: call('restoreOffered'), restoreStart: call('restoreStart'), restoreVerify: call('restoreVerify'), restoreTake: call('restoreTake'), restoreApply: call('restoreApply'), restoreDrop: call('restoreDrop'), restoreNotices: call('restoreNotices'), restoreNoticeAnswer: call('restoreNoticeAnswer'), hostedOn: call('hostedOn'), cloudConsent: call('cloudConsent'), storeCopyState: call('storeCopyState'), storeConsentOpen: call('storeConsentOpen'), storeConsentGive: call('storeConsentGive'), hostedOff: call('hostedOff'), hostedDelete: call('hostedDelete'), hostedPush: call('hostedPush'), hostedExport: call('hostedExport'), hostedTestStart: call('hostedTestStart'), hostedTestRead: call('hostedTestRead'), storeAskDue: call('storeAskDue'), storeAskShown: call('storeAskShown'), storeConsentHeld: call('storeConsentHeld'), storeConsentWithdraw: call('storeConsentWithdraw'),
  onHostedArrived: callback => ipcRenderer.on('hostedArrived', (_, arrived) => callback(arrived)),
  ownPopup: call('ownPopup'), onOwnPopup: callback => ipcRenderer.on('ownPopup', (_, view) => callback(view)),   // the app's questions as our own pop-up (lib/own-popup-handlers.js)
  quitPopup: call('quitPopup'), onQuitPopup: callback => ipcRenderer.on('quitPopup', (_, view) => callback(view)),   // the app's own quit pop-up (lib/quit-popup-handlers.js)
  onScheduleBrowser: callback => ipcRenderer.on('scheduleBrowser', () => callback()),   // a scheduled run is about to be skipped for the missing browser (lib/scheduled-apply.js)
  onHostedMoment: callback => ipcRenderer.on('hostedMoment', (_, pressed) => callback(pressed === true)),
  cloudConnect: call('cloudConnect'), cloudOff: call('cloudOff'), cloudTurnOffConfirmed: call('cloudTurnOffConfirmed'), cloudTestCheck: call('cloudTestCheck'), telegramCloudOn: call('telegramCloudOn'), telegramCloudOff: call('telegramCloudOff'),
  openExternal: call('openExternal'), openVisit: call('openVisit'), visitsList: call('visitsList'), visitsStuck: call('visitsStuck'), visitsDismiss: call('visitsDismiss'), visitsRun: call('visitsRun'), refusedReadStart: call('refusedReadStart'), visitWithClaude: call('visitWithClaude'), visitsWithClaude: call('visitsWithClaude'), focusBrowser: call('focusBrowser'), visitShowTab: call('visitShowTab'), visitAgain: call('visitAgain'), showBrowser: call('showBrowser'), openNotion: call('openNotion'), showFolder: call('showFolder'), extensionInfo: call('extensionInfo'),
  onLog: callback => ipcRenderer.on('log', (_, line) => callback(line)),
  onStoreCopied: callback => ipcRenderer.on('storeCopied', () => callback()),   // a round of the account's copy ended (lib/store-run.js)
  onMoved: callback => ipcRenderer.on('moved', (_, steps) => callback(steps)),
  onGmailOffer: callback => ipcRenderer.on('gmail-offer', (_, offer) => callback(offer)),   // lib/gmail-offer.js: the first Submit, or a page asking for a mailed code
});
