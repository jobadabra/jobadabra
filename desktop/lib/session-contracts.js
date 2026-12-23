// Runtime contracts for session IPC requests, responses and public session views; errors never contain values.
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const string = value => typeof value === 'string';
const id = value => string(value) && value.trim().length > 0;
const boolean = value => typeof value === 'boolean';
const integer = value => Number.isInteger(value) && value > 0;
const optional = check => value => value === undefined || check(value);
const nullable = check => value => value === null || check(value);
const array = check => value => Array.isArray(value) && value.every(check);
const oneOf = values => value => values.includes(value);
const shape = fields => value => object(value) && Object.entries(fields).every(([name, check]) => check(value[name]));

export class ContractError extends TypeError {
  constructor(channel, direction, field) {
    super(`Session contract: ${channel} ${direction} ${field}`);
    this.channel = channel; this.direction = direction; this.field = field;
  }
}
const sessionFields = {
  id, kind: optional(oneOf(['claude', 'form', 'read'])), url: string, title: string, company: string, jobCode: optional(string),
  status: oneOf(['running', 'input', 'done', 'ended', 'failed']), note: string, startedAt: string,
  stuck: optional(string), stuckAt: optional(string), stopSource: optional(string), earlier: optional(array(shape({at: string, what: string}))), stage: optional(string), accountHost: optional(string), accountTerms: optional(array(string)), accountCode: optional(boolean), question: optional(string), brief: optional(string), location: optional(string), workMode: optional(string), outcome: optional(string),
  live: optional(boolean), cancelling: optional(boolean), resumable: optional(boolean), askAtStart: optional(boolean), inChrome: optional(boolean),
  sentAt: optional(Number.isInteger), endedAt: optional(nullable(string)), needsYouSince: optional(nullable(string)), exitCode: optional(nullable(Number.isInteger)),
};
export function assertSession(value, channel = 'session', direction = 'response') {
  if (!object(value)) throw new ContractError(channel, direction, 'object');
  for (const [field, check] of Object.entries(sessionFields)) if (!check(value[field])) throw new ContractError(channel, direction, field);
  return value;
}
const session = shape(sessionFields);
const result = shape({ok: boolean, error: optional(string), cancelled: optional(boolean), submitted: optional(boolean), reset: optional(boolean), focused: optional(boolean), session: optional(session)});
const voidResult = value => value === undefined;
const snapshot = shape({data: string, cols: integer, rows: integer});
const message = value => object(value) && optional(string)(value.at) && optional(string)(value.time) && (
  (['you', 'claude'].includes(value.kind) && string(value.text)) || (value.kind === 'steps' && array(string)(value.steps)));
const leftOpen = shape({choice: oneOf(['keep', 'each', 'reset']), kept: integerOrZero,
  asked: optional(array(id)), reset: optional(array(string)), failed: optional(array(shape({url: string, error: optional(string)})))});
function integerOrZero(value) { return Number.isInteger(value) && value >= 0; }

export const sessionContracts = Object.freeze({
  sessions: {args: [], response: array(session)},
  sessionOutput: {args: [id], response: string},
  sessionTranscript: {args: [id], response: nullable(array(message))},
  sessionSnapshot: {args: [id], response: snapshot},
  sessionWrite: {args: [id, string], response: voidResult},
  sessionResize: {args: [id, integer, integer], response: voidResult},
  sessionStop: {args: [id], response: voidResult},
  sessionRemove: {args: [id], response: voidResult},
  sessionSubmitted: {args: [id], response: nullable(id)},
  sessionResume: {args: [id], response: result},
  sessionCancel: {args: [id], response: result},
  sessionSkip: {args: [id], response: result},
  sessionRestart: {args: [id], response: result},
  sessionAnswerHeld: {args: [id, array(shape({label: string, value: optional(string), key: optional(string), picks: optional(array(string)), tick: optional(boolean), text: optional(string)})), optional(boolean)], response: object},   // Continue filling on a held form: the answers into its own page (lib/held-answer.js)
  sessionDrafts: {args: [id], response: value => !!value && typeof value.drafts === 'object'},   // what they picked or typed in this session's drawer (lib/kept-drafts.js)
  sessionDraft: {args: [id, string, value => value === null || typeof value === 'string', string, optional(string)], response: result},
  sessionFillAgain: {args: [id], response: result},   // Fill it again: a background application whose form page is gone, filled again to wait at Ready for the person's Submit (lib/fill-again.js)
  sessionReopen: {args: [id, boolean], response: result},
  sessionsCancelAll: {args: [], response: result},   // the header's Cancel all applications: every unfinished session, after one question (lib/session-handlers.js)
  sessionsStopExtension: {args: [], response: result},   // the Stop button (sessions page, ⌘K): the extension is asked to stop everything; live forms say Stopped (lib/stop-all.js)
  sessionFillField: {args: [id, string, string, optional(boolean)], response: value => result(value)
    && optional(boolean)(value.remembered) && optional(boolean)(value.unavailable) && optional(boolean)(value.afterCheck)},
  sessionRememberQueuedAnswer: {args: [id, string, string], response: value => result(value) && optional(boolean)(value.remembered)},
  sessionProposalUse: {args: [id, string, string], response: result},   // lib/proposal-use.js: what was done with a proposed answer (fixed words)
  sessionFinish: {args: [id, optional(oneOf(['notSent']))], response: result},   // 'notSent': the button "It was not sent" is the answer, so nothing is asked
  sessionsLeftOpen: {args: [array(id)], response: leftOpen},
});

export function validateSessionCall(channel, args) {
  const contract = sessionContracts[channel];
  if (!contract) throw new ContractError(channel, 'request', 'unknown channel');
  if (args.length > contract.args.length || contract.args.slice(args.length).some(check => !check(undefined))) throw new ContractError(channel, 'request', 'argument count');
  contract.args.forEach((check, index) => { if (!check(args[index])) throw new ContractError(channel, 'request', `argument ${index + 1}`); });
}
export function validateSessionResult(channel, value) {
  if (!sessionContracts[channel]?.response(value)) throw new ContractError(channel, 'response', 'shape');
  return value;
}
export function sessionIpc(ipcMain, log = () => {}) {
  return {handle(channel, handler) {
    if (!sessionContracts[channel]) throw new ContractError(channel, 'registration', 'unknown channel');
    ipcMain.handle(channel, async (event, ...args) => {
      try {
        validateSessionCall(channel, args);
        return validateSessionResult(channel, await handler(event, ...args));
      } catch (error) {
        if (error instanceof ContractError) log('sessions', 'IPC contract rejected', {channel, direction: error.direction, field: error.field});
        throw error;
      }
    });
  }};
}
