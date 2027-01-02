// What every engine that runs the user's own signed-in CLI shares (Claude Code `claude -p`, Codex `codex exec`): the app mirror of
// src/ai/providers/cli_base.py. The user's OWN, unmodified, already signed-in binary runs exactly as they could run it themselves, on their
// plan's limits, not API credits. Nothing here reads, copies, stores, logs or forwards the CLI's credentials, sets auth variables for it
// (each subclass's env() drops the API keys the app holds), or signs in for the user. Each call gets a fresh temp folder (its working
// directory and the only place the CLI may read: attached images/PDFs are written there), a hard timeout, at most 2 processes at once per
// CLI plus one kept for an open form's own questions (slots, below; #2674), and one repair when a structured answer does not match its schema. A subclass says how to call its binary (build, parse, answer,
// usage). Guarded by test/unit/main/ai-contract.test.js (both CLIs) and test/unit/main/claude-code.test.js.
import {cliSpawn as spawn} from '../win-cli-start.js';   // an npm claude.cmd / codex.cmd starts too (Windows, 3 Dec 2026)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Adapter, AiError, AiLimit, SUBSCRIPTION, attachments, plus, response} from './contract.js';
import {parseJson, problems} from './schema.js';
import {noteAiLimiter} from '../ext-http-timing.js';
import {planHeard} from './refusals.js';

export const TIMEOUT_MS = 10 * 60 * 1000;
// A form ask has a person waiting at a dimmed page: it gives up sooner, and the fill goes on without it (Sentry JOBADABRA-APP-7R, 2 Jan 2027: 10 minutes).
export const PAGE_TIMEOUT_MS = 5 * 60 * 1000;
const ANSWERED_CLOSE_MS = 30000;   // a process that answered and has not closed down by then is killed
const EVERY_FIELD = 'Give every field listed under "required", also when the text does not say it (use the value the schema offers for unknown).';   // the same words as src/ai/providers/cli_base.py
const TIMEOUTS_BEFORE_STOP = 2;  // in a row: the CLI is not answering at all, so nothing waits again in this run
const EXT = {'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif'};

// A CLI's own failure, with its kind ('limit' | 'signed-out' | 'missing' | 'timeout' | 'failed'): the first three are AiLimit.
export function cliError({kind, text}) {
  const error = ['limit', 'signed-out', 'missing'].includes(kind) ? new AiLimit(text, {final: kind !== 'limit'}) : new AiError(text);
  return Object.assign(error, {kind});
}

// The request's images/PDFs written into folder, in order: their names (image-1.png, document-2.pdf).
export function writeFiles(request, folder) {
  return attachments(request).map((part, i) => {
    const name = `${part.kind === 'image' ? 'image' : 'document'}-${i + 1}.${EXT[part.mediaType] || 'bin'}`;
    fs.writeFileSync(path.join(folder, name), Buffer.from(part.data, 'base64'));
    return name;
  });
}

// The messages as one prompt; an attachment becomes `[attached file: ./<name>]` where it was.
export function conversation(request, names = []) {
  const files = names[Symbol.iterator](), many = request.messages.length > 1;
  return request.messages.map(message => {
    const text = message.parts.filter(part => typeof part !== 'string' || part)
      .map(part => (typeof part === 'string' ? part : `[attached file: ./${files.next().value}]`)).join('\n\n');
    return many ? `${String(message.role).toUpperCase()}:\n${text}` : text;
  }).join('\n\n');
}

// One process: {stdout, stderr, code}, or {error: {kind: 'timeout' | 'missing', text}}. The prompt goes on stdin. started: a process already
// started with these args (cli-spares.js), used instead of starting one. answered(line): a stdout line that completes the answer; the call
// returns there, as a run that ended well with the stderr written so far, and the process closes down by itself (killed if it has not after
// ANSWERED_CLOSE_MS); a non-zero exit or stderr after the answer is said through late(text), never dropped (Gitar on #3937): the answer stands.
// Why (as, 12 Nov 2026; owner: "let's make sure we cover all AI calls"): `codex exec` closed down 0.7-1.5 s after its answer line, Claude Code
// ~0.25-0.8 s after its result (telemetry, then exit) on the owner's Mac. A failed answer is never cut short: it waits for the exit code and stderr.
// own: the process's working directory is a folder of its own, removed once it has closed (a process that answers before it closes must not
// run in the call's folder, which the call removes at once: Windows refuses to remove a running process's working directory).
export function runProcess(binary, args, prompt, {cwd, env, timeout = TIMEOUT_MS, spawnFn = spawn, tool = 'The AI', started = null, answered = null, own = '', late = null} = {}) {
  return new Promise(resolve => {
    let child = started;
    const folder = !child && own ? fs.mkdtempSync(path.join(os.tmpdir(), own)) : '';
    const tidy = () => { if (folder) fs.rmSync(folder, {recursive: true, force: true}); };
    try { child ||= spawnFn(binary, args, {cwd: folder || cwd, env, stdio: ['pipe', 'pipe', 'pipe']}); }
    catch (error) { tidy(); resolve({error: {kind: 'missing', text: `${tool} could not start: ${error.message}`}}); return; }
    if (folder) child.on('close', tidy);
    let stdout = '', stderr = '', done = false, seen = 0;
    const finish = value => { if (!done) { done = true; clearTimeout(timer); resolve(value); } };
    const timer = setTimeout(() => { child.kill('SIGKILL'); finish({error: {kind: 'timeout', text: `${tool} did not answer within ${Math.round(timeout / 1000)} s`}}); }, timeout);
    child.stdout.on('data', chunk => {
      stdout += chunk;
      if (!answered || done) return;
      for (let end = stdout.indexOf('\n', seen); end >= 0; end = stdout.indexOf('\n', seen)) {
        const line = stdout.slice(seen, end);
        seen = end + 1;
        if (answered(line)) {
          const said = stderr.length;
          finish({stdout: stdout.slice(0, seen), stderr, code: 0});
          const guard = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* already gone */ } }, ANSWERED_CLOSE_MS);
          guard.unref?.();
          child.on('close', code => {
            clearTimeout(guard);
            const after = stderr.slice(said).trim();
            if (late && (code !== 0 || after)) late(`${tool} closed with exit code ${code ?? 'killed'} after its answer${after ? `: ${after.slice(0, 500)}` : ''}`);
          });
          return;
        }
      }
    });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', error => finish({error: {kind: 'missing', text: `${tool} could not start: ${error.message}`}}));
    child.on('close', code => finish({stdout, stderr, code}));
    child.stdin.on('error', () => {});
    child.stdin.end(prompt);
  });
}

// One stdout line as an object, or {} (not a JSON object).
export function jsonLine(line) {
  try { const item = JSON.parse(line); return item && typeof item === 'object' ? item : {}; } catch { return {}; }
}

// At most `size` callers at once; the rest wait their turn. A 'page' ask (the extension's questions while a form is open: page kind, digest,
// judges, answers) is served before waiting side work and has one more slot of its own, so it never waits behind the app's background
// asks (details from the CV, contact keys: 11.5 s measured ahead of a page's first question, 11 Oct 2026). Guard: test/unit/main/ai-lanes.test.js.
export function slots(size = 2) {
  let busy = 0;
  const waiting = [];   // [{lane, go}], page asks first
  const fits = lane => busy < size + (lane === 'page' ? 1 : 0);
  const next = () => {
    const at = waiting.findIndex(item => item.lane === 'page' && fits('page'));
    const pick = at >= 0 ? at : waiting.findIndex(item => fits(item.lane));
    if (pick >= 0) { busy += 1; waiting.splice(pick, 1)[0].go(); }
  };
  return async (work, lane) => {
    const page = lane === 'page', ahead = page ? waiting.filter(item => item.lane === 'page').length : waiting.length, queuedAt = Date.now();
    if (!ahead && fits(lane)) busy += 1;
    else await new Promise(go => waiting.splice(ahead, 0, {lane, go}));   // page asks stay in front, in order
    const startedAt = Date.now();
    try { return await work(); } finally { noteAiLimiter(startedAt - queuedAt, Date.now() - startedAt); busy -= 1; next(); }   // evidence only (ext-http-timing.js)
  };
}

export class CliAdapter extends Adapter {
  static billing = SUBSCRIPTION;
  static tool = '';      // the CLI's name, in words ("Claude Code")
  static folder = '';    // the call folders' name: jobadabra-<folder>-…
  static missingText = '';

  constructor({binary = '', lane, timeout = lane === 'page' ? PAGE_TIMEOUT_MS : TIMEOUT_MS, spawnFn = spawn, ...options} = {}) {
    super(options);
    Object.assign(this, {binary, timeout, spawnFn, lane, timeouts: 0});   // lane: 'page' for the extension's questions (slots)
  }

  // ----- what a subclass says -----
  async build(request, folder, files) { throw new Error('not implemented'); }
  parse(finished, folder, args) { throw new Error('not implemented'); }   // {data, stop} or throws
  answer(data, schema) { throw new Error('not implemented'); }
  usage(data) { throw new Error('not implemented'); }
  normalize(value, schema) { return value; }   // a structured answer back in the caller's schema's shape
  env() { return {...process.env}; }
  coming(args) { return null; }   // told before a call waits for its turn: the key of the process started ahead for it (cli-spares.js), or null
  left(key) {}                    // a call told by coming() that will not run after all
  runCall(args, prompt, folder, key) {   // one process for one call (Claude Code: one started ahead, by key)
    return runProcess(this.binary, args, prompt, {cwd: folder, env: this.env(), timeout: this.timeout, spawnFn: this.spawnFn, tool: this.constructor.tool});
  }

  // ----- shared -----
  async call(args, prompt, folder) {
    const {tool} = this.constructor;
    if (!this.binary) throw cliError({kind: 'missing', text: this.constructor.missingText});
    if (this.timeouts >= TIMEOUTS_BEFORE_STOP) throw cliError({kind: 'limit', text: `${tool} is not answering (it timed out twice in a row); this run stops here.`});
    const key = this.coming(args);   // its process starts now, while it waits for its turn
    let reached = false, finished;
    try { finished = await this.constructor.queue(() => { reached = true; return this.runCall(args, prompt, folder, key); }, this.lane); }
    finally { if (!reached) this.left(key); }
    if (finished.error?.kind === 'timeout') {
      this.timeouts += 1;
      if (this.timeouts >= TIMEOUTS_BEFORE_STOP) throw cliError({kind: 'limit', text: `${finished.error.text}, twice in a row; this run stops here.`});
    } else this.timeouts = 0;
    // A real task's answer tells Settings whether the plan is still signed in (lib/plan-health.js); the adapters name a sign-out while parsing, so the parse is heard too.
    const {family} = this.constructor;
    if (finished.error) { planHeard(family, finished.error); throw cliError(finished.error); }
    let parsed;
    try { parsed = this.parse(finished, folder, args); } catch (error) { planHeard(family, error); throw error; }
    planHeard(family, null);
    return parsed;
  }

  async complete(request) {
    const {tool, folder: name} = this.constructor;
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), `jobadabra-${name || this.engine}-`));
    try {
      const files = writeFiles(request, folder);
      const {args, prompt: base, native} = await this.build(request, folder, files);
      const schema = request.schema;
      const prompt = schema && !native
        ? `${base}\n\nAnswer with only one JSON object (no prose, no code fence) matching this JSON schema:\n${JSON.stringify(schema)}\n${EVERY_FIELD}` : base;
      let {data, stop} = await this.call(args, prompt, folder);
      let used = this.usage(data), text = this.answer(data, schema);
      if (schema && stop === 'end_turn') {
        const check = candidate => { try { const value = this.normalize(parseJson(candidate), schema); return {value, found: problems(value, schema)}; } catch { return {value: null, found: ['not JSON']}; } };
        let {value, found} = check(text);
        if (found.length) {  // repaired once, never a loop
          this.log(`Warning: ${tool} answer did not match the schema (${found.slice(0, 3).join('; ')}); asking once more`);
          const say = native ? ` It must match this JSON schema:\n${JSON.stringify(schema)}\n${EVERY_FIELD}` : '';   // the first ask left the schema to the CLI, and that answer missed it
          ({data, stop} = await this.call(args, `${prompt}\n\nYour previous answer was not valid (${found.slice(0, 5).join('; ')}):\n${String(text).slice(0, 6000)}\n\nAnswer again with only the corrected JSON object.${say}`, folder));
          used = plus(used, this.usage(data));
          text = this.answer(data, schema);
          ({value, found} = check(text));
          if (found.length) throw cliError({kind: 'failed', text: `${tool} gave no valid answer for this step (twice): ${found.slice(0, 3).map(one => (one.startsWith('$') ? one.split(': ')[0] : one)).join('; ')}`});
        }
        text = JSON.stringify(value);
      }
      return response({text, usage: used, model: request.model, stopReason: stop, engine: this.engine});
    } finally { fs.rmSync(folder, {recursive: true, force: true}); }
  }
}
