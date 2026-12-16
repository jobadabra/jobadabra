// The Antigravity engine ('antigravity'): the app's own AI calls on the user's own signed-in Antigravity CLI (`agy`, their Google AI plan), in its headless mode.
// Google moved people's free and AI Pro/Ultra plans from Gemini CLI to it on 18 June 2026, so Gemini CLI is not an engine here.
// One call is one `agy` in the call's own folder (cli-base.js), the prompt as one stream-json line on stdin (never on a command line, where any local
// process could read it), the system prompt as an agent file in that folder that leaves out Antigravity's own tools and prompt, the schema as a file and in the question, the
// terminal sandbox on. The floor is here too: an answer it reached by using a tool is thrown away (a web page's text inside a
// prompt could ask it to open a file). Its headless input takes text only: a PDF goes as its text; a picture, a scanned PDF and a web search are refused with a
// clear error. It never reads or copies ~/.gemini and never signs in for the user; the env drops the API keys the app holds. Mirror: src/ai/providers/antigravity_cli.py.
// Guarded by test/unit/main/ai-engines-more.test.js (recorded output shapes from antigravity.google/docs/cli/headless, no real agy).
import {cliExecFile as execFile} from '../win-cli-start.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {chosenFile} from '../cli-files.js';
import {AiError, attachments, usage as usageOf} from './contract.js';
import {CliAdapter, cliError, conversation, jsonLine, runProcess, slots} from './cli-base.js';
import {withPdfsAsPages} from './codex-cli.js';
import {failureOf} from '../plan-failure.js';
import {withoutAiKeys} from './keys.js';
import {tierOf} from './models.js';
import {dropNulls, parseJson, problems, withoutLimits} from './schema.js';

const AGENT = 'jobadabra';
const LIMIT = /resource_exhausted|quota|usage limit|limit reached|rate.?limit|too many requests|\b429\b/i;
const SIGNED_OUT = /authentication required|not (?:signed|logged) in|sign in|log ?in again|unauthenticated|\b401\b/i;
export const LIMIT_TEXT = 'Antigravity: your Google AI plan\'s usage limit is reached, so this AI step is paused; try again later, when the limit resets.';
export const SIGNED_OUT_TEXT = 'Antigravity is not signed in on this computer: open Terminal, run `agy` and sign in with your Google account, '
  + 'then try again. Or switch to a Gemini API key in Settings → Connections → AI.';
export const MISSING_TEXT = 'Antigravity was not found on this computer: install its command line (antigravity.google/product/antigravity-cli) and sign in with `agy`, '
  + 'or switch to a Gemini API key in Settings → Connections → AI.';
const CANNOT = what => `Antigravity cannot ${what} when an app asks it: use a Gemini API key or another AI engine for this step (Settings → Connections → AI).`;
// Its models per tier, best first; the first one this install lists is used (a plan may not have them all), none listed: its own default.
const MODELS = {
  small: ['gemini-4-hydrogen-low', 'gemini-3.8-flash-medium', 'gemini-3.6-flash-medium'],
  main: ['gemini-4-hydrogen-medium', 'gemini-3.8-flash-high', 'gemini-3.6-flash-high'],
  big: ['gemini-4-carbon-high', 'gemini-4-hydrogen-high', 'gemini-3.8-flash-high'],
};

/** Where the user's `agy` may be: PATH, then where Google's installer puts it. */
export function antigravitySearchDirs(env = process.env, platform = process.platform) {
  const win = platform === 'win32', p = win ? path.win32 : path.posix, home = win ? env.USERPROFILE || os.homedir() : env.HOME || os.homedir();
  return [...String(env.PATH || '').split(win ? ';' : ':').filter(Boolean),
    ...(win ? [env.LOCALAPPDATA && p.join(env.LOCALAPPDATA, 'agy', 'bin')].filter(Boolean) : [p.join(home, '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin'])];
}
export const OWN_TASK_LIST = 'manage_task';   // Why (15 Dec 2026, JOBADABRA-APP-63/-66): agy keeps it whatever the agent file says; the twin of antigravity_cli.py OWN_TASK_LIST
const NATIVE = ['cffaedfe', 'cafebabe', '7f454c46', '4d5a'];   // how a Mac, universal Mac, Linux or Windows program starts
/** Is this `agy` another program's? Google ships a native program; the only script that starts it is Homebrew's. Read, never run; a file that cannot be read is left to the real check.
 *  Why (14 Dec 2026, owner's screen): cmux puts its own `agy` script on PATH; it was taken for Google's, and its failure read as "We could not check Antigravity just now". */
export function foreignAgy(file) {
  let handle;
  try {
    handle = fs.openSync(file, 'r');
    const start = Buffer.alloc(16384), head = start.subarray(0, fs.readSync(handle, start, 0, start.length, 0));
    return !NATIVE.some(magic => head.toString('hex', 0, magic.length / 2) === magic) && !head.toString('utf8').includes('/Caskroom/antigravity-cli/');
  } catch { return false; } finally { if (handle !== undefined) fs.closeSync(handle); }
}
/** The `agy` file to run: the one the person chose, else the first found that is Google's; '' when none is. */
export function antigravityBinary(env = process.env, exists = fs.existsSync, platform = process.platform, chosen = chosenFile('google')) {
  if (chosen && exists(chosen) && !foreignAgy(chosen)) return chosen;
  const p = platform === 'win32' ? path.win32 : path.posix;
  return antigravitySearchDirs(env, platform).map(dir => p.join(dir, platform === 'win32' ? 'agy.exe' : 'agy')).find(file => exists(file) && !foreignAgy(file)) || '';
}

export const agyEnv = (parent = process.env) => withoutAiKeys(parent);   // it runs on the user's sign-in, never on a key the app holds

const listed = new Map();
/** The model names this Antigravity offers (`agy models`), once per binary; empty when it does not answer. */
export function models(binary, run = execFile) {
  if (!listed.has(binary)) {
    // An empty answer (not signed in yet) is not kept: the list is there once the person has signed in.
    const asked = new Promise(resolve => {
      try {
        run(binary, ['models'], {timeout: 30000, env: agyEnv()}, (error, stdout) =>
          resolve(new Set(error ? [] : String(stdout || '').split('\n').map(line => line.trim().split(/\s+/)[0]).filter(Boolean))));
      } catch { resolve(new Set()); }
    });
    listed.set(binary, asked);
    asked.then(names => { if (!names.size) listed.delete(binary); });
    return asked;
  }
  return listed.get(binary);
}
/** The model for the Claude id a caller sent, among the ones this install lists; '' for Antigravity's own default. */
export const pickModel = (id, known) => MODELS[tierOf(id)].find(name => known.has(name)) || '';

/** What a failed call said, as {kind, text}. */
export function classify(text) {
  if (SIGNED_OUT.test(text || '')) return {kind: 'signed-out', text: SIGNED_OUT_TEXT};
  if (LIMIT.test(text || '')) return {kind: 'limit', text: LIMIT_TEXT};
  return {kind: 'failed', text: `Antigravity failed: ${String(text || 'no output').trim().slice(0, 300)}`};
}

// The PDFs as their text; what its text-only input cannot carry is refused before anything runs.
async function asText(request, read) {
  if (request.webSearch) throw new AiError(CANNOT('search the web'));
  const files = attachments(request);
  if (files.some(part => part.kind === 'image')) throw new AiError(CANNOT('look at a picture'));
  if (!files.length) return request;
  const {messages} = await withPdfsAsPages(request, read);
  for (const part of messages.flatMap(message => message.parts)) if (typeof part === 'string' && /^\[attached PDF [^\]]+, its text:\]\s*$/.test(part)) throw new AiError(CANNOT('read a scanned PDF'));
  return {...request, messages: messages.map(message => ({...message, parts: message.parts.filter(part => typeof part === 'string')}))};
}

/** The first agy whose own tools can be left out (antigravity.google/docs/changelog, 11 Sep 2026): an older one opens files instead of answering, so it is never asked (owner, 14 Dec 2026). */
export const OLDEST = [1, 2, 1];
const versions = new Map();
/** Is this agy older than OLDEST? Its version is read once per binary; a too old one is read again each time (the person may have just updated it); one that does not say is asked as usual. -> '1.1.0' or ''. */
export async function tooOld(binary, run = execFile) {
  if (versions.has(binary)) return '';
  const said = await new Promise(resolve => {
    try { run(binary, ['--version'], {timeout: 15000, env: agyEnv()}, (error, stdout) => resolve(error ? '' : String(stdout || ''))); } catch { resolve(''); }
  });
  const version = /(\d+)\.(\d+)\.(\d+)/.exec(said), parts = version?.slice(1).map(Number);
  const at = parts ? parts.findIndex((part, i) => part !== OLDEST[i]) : -1;
  if (at >= 0 && parts[at] < OLDEST[at]) return version[0];
  versions.set(binary, version?.[0] || '');
  return '';
}

export class Antigravity extends CliAdapter {
  static engine = 'antigravity';
  static family = 'google';
  static label = 'Antigravity (your Google AI plan)';
  static fallbackLabel = 'your Gemini API key';
  static tool = 'Antigravity';
  static folder = 'antigravity';
  static missingText = MISSING_TEXT;
  static queue = slots(2);
  static readsPdf = false;   // PDFs arrive here as text (asText)

  constructor({run = execFile, env: parentEnv = process.env, pdfReader, ...options} = {}) { super(options); Object.assign(this, {run, parentEnv, pdfReader}); }

  env() { return agyEnv(this.parentEnv); }

  async complete(request) {
    const old = this.binary && await tooOld(this.binary, this.run);
    if (old) throw cliError({kind: 'too-old', text: `Antigravity is too old for Jobadabra (version ${old}): update it in Settings → Connections → AI, or run \`agy update\`.`});
    return super.complete(await asText(request, this.pdfReader));
  }

  async build(request, folder) {
    const args = ['--input-format', 'stream-json', '--output-format', 'stream-json', '--agent', AGENT, '--sandbox', '--disable-slash-commands'];
    const model = pickModel(request.model, this.binary ? await models(this.binary, this.run) : new Set());
    if (model) args.push('--model', model);
    const agent = path.join(folder, '.agents', 'agents', AGENT);
    fs.mkdirSync(agent, {recursive: true});
    // Why (owner, 14 Dec 2026, 0 of 60 jobs scored): an empty `tools` list is agy's default and takes nothing away; excludeDefaultComponents drops its own tools and prompt
    // (antigravity.google/docs/subagents; added in agy 1.2.1, 11 Sep 2026: antigravity.google/docs/changelog). An older agy keeps its tools; parse() still throws such an answer away.
    fs.writeFileSync(path.join(agent, 'agent.md'), `---\nname: ${AGENT}\ndescription: Answers one question from the text it is given.\ntools: []\nexcludeDefaultComponents: true\ncommandExecutionPolicy: off\nsubagent: false\n---\n`
      + (request.system || 'Answer the question from the text you are given.'));
    if (request.schema) {
      const file = path.join(folder, 'answer-schema.json');
      fs.writeFileSync(file, JSON.stringify(withoutLimits(request.schema)));
      args.push('--json-schema', file);
    }
    // Why false (the same run): answers came without required fields although --json-schema was given, so the question says the schema too (cli-base.js complete).
    return {args, prompt: conversation(request), native: false};
  }

  runCall(args, prompt, folder) {
    const line = `${JSON.stringify({event: 'user', message: {content: prompt}})}\n`;
    return runProcess(this.binary, args, line, {cwd: folder, env: this.env(), timeout: this.timeout, spawnFn: this.spawnFn, tool: this.constructor.tool});
  }

  parse({stdout, stderr, code}, folder, args = []) {
    const found = String(stdout || '').split('\n').map(jsonLine);
    const result = found.findLast(item => item.event === 'result')?.result;
    if (!result || result.status !== 'SUCCESS' || code !== 0) throw cliError(classify(`${result?.error || ''}\n${stderr || ''}`.trim() || `exit code ${code}`));
    // agy's own task list is kept even with excludeDefaultComponents (antigravity-cli#1015) and reads nothing: allowed by its exact name only (src/ai/providers/antigravity_cli.py OWN_TASK_LIST).
    const used = found.find(item => ['tool', 'subagent'].includes(item.step_update?.step_type) && !(item.step_update.step_type === 'tool' && item.step_update.tool_name === OWN_TASK_LIST))?.step_update;
    const name = String(used?.tool_name || used?.step_type || '').replace(/\W/g, '').slice(0, 40);   // its name only, never what it read: the line goes to the log
    if (used) throw cliError({kind: 'failed', text: `Antigravity used a tool (${name}) instead of only answering, so its answer was not kept.`});
    const said = new Map();   // the model's own messages by step (agent_response, text_delta); result.response is only the last one (src/ai/providers/antigravity_cli.py)
    for (const step of found.map(item => item.step_update).filter(step => step?.step_type === 'agent_response' && typeof step.text_delta === 'string')) said.set(step.step_index, (said.get(step.step_index) || '') + step.text_delta);
    return {data: {...result, model: args.includes('--model') ? args[args.indexOf('--model') + 1] : '', said: [...said.values()]}, stop: 'end_turn'};
  }

  /** The answer, as the engine's twin (antigravity_cli.py answer): with a schema, the newest candidate that is JSON AND matches it; else the first that is JSON; else the final message.
   * Why (16 Dec 2026, JOBADABRA-APP-6E/-5K): the JSON came before a task-list step and a closing sentence, and structured_output can be a JSON string. */
  answer(data, schema) {
    const final = data.response || '', earlier = [...(data.said || [])].reverse();
    if (!schema) return final || earlier.find(text => text.trim()) || '';
    const read = [];
    const sources = ['structured_output', 'final', ...earlier.map(() => 'earlier step')];   // final ones first: a final answer wins over an earlier step's
    for (const [at, one] of [data.structured_output ?? '', final, ...earlier].entries()) {
      let value;
      try { value = dropNulls(one && typeof one === 'object' ? one : parseJson(one), schema); } catch { continue; }   // as the contract checks it: a null optional field is not a wrong one
      if (!problems(value, schema).length) { this.log?.(`Antigravity answer source: ${sources[at]}`); return JSON.stringify(value); }   // one word, never the text
      read.push(value);
    }
    return read.length ? JSON.stringify(read[0]) : final;
  }
  normalize(value, schema) { return dropNulls(value, schema); }

  usage(data) {
    const used = data.usage || {}, cached = used.cache_read_tokens || 0;
    return {...usageOf({input: Math.max(0, (used.input_tokens || 0) - cached), output: (used.output_tokens || 0) + (used.thinking_tokens || 0), cacheRead: cached, provider: 'google'}), model: data.model};
  }
}

const VERIFY_TIMEOUT_MS = 90 * 1000;
/** Installed? Signed in? One tiny call on the person's own plan, kept in settings.antigravity for the status block and for jobs. Antigravity has no "am I signed in"
 *  command, so the call says it: signed out, it stops before any model is asked (free). -> {installed, path, authenticated, failure, error, login}. */
export async function verifyAntigravity(storage, {binary = antigravityBinary, spawnFn, run = execFile, now = () => new Date()} = {}) {
  const file = binary();
  let result = {installed: !!file, path: file, authenticated: false, failure: '', error: file ? '' : 'agy was not found', login: ''};
  if (file) {
    const failed = await new Antigravity({binary: file, run, timeout: VERIFY_TIMEOUT_MS, ...(spawnFn ? {spawnFn} : {})})
      .messages.create({model: 'claude-haiku', max_tokens: 20, messages: [{role: 'user', content: 'Reply with the single word OK.'}]}).then(() => null, error => error);
    const failure = failed && {kind: failed.kind || 'failed', text: failed.message}, signedOut = failure?.kind === 'signed-out';
    // Over the plan's limit still means installed and signed in: say so, it works again later.
    result = {...result, installed: failure?.kind !== 'missing', authenticated: !failure || failure.kind === 'limit', login: signedOut ? 'signed-out' : !failure || failure.kind === 'limit' ? 'signed-in' : 'unknown',
      failure: failureOf(failure), error: failure?.text || ''};
  }
  storage.saveSettings({antigravity: {...result, checkedAt: now().toISOString()}});
  return result;
}
