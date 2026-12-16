"""The `antigravity` engine: the user's own signed-in Antigravity CLI (`agy`, their Google AI plan), headless. Shared CLI rules: cli_base.py.

One call is one `agy` in the call's own temp folder: the prompt as one stream-json line on stdin (never on a command line, where any local process could
read it), the system prompt as an agent file in that folder that leaves out Antigravity's own tools and prompt, the schema as a file and in the question, the
terminal sandbox on. The floor is here too: an answer it reached by using a tool is thrown away (a web page's text inside a prompt could ask
it to open a file). Its headless input takes text only: a PDF, an image and a web search are refused with a clear error. It drops the API keys the app
gives Python, so it runs on the user's own sign-in; never signs in for them, never reads ~/.gemini. The app's twin: desktop/lib/ai/antigravity-cli.js.
Guarded by tests/unit/ai/test_ai_engines_more.py (recorded output shapes, no real agy).
"""
import json
import os
import re
import shutil
import subprocess
from pathlib import Path

from ..slots import Slots
from .cli_base import CliAdapter, CliError, CliLimitError, CliUnusable, conversation, without_ai_keys as cli_env
from .contract import SUBSCRIPTION, AiError, Usage
from .schema import drop_nulls, parse_json, problems, without_limits

PARALLEL = 2
OLDEST = (1, 2, 1)   # the first agy whose own tools can be left out (antigravity.google/docs/changelog, 11 Sep 2026); an older one opens files instead of answering, so it is not asked
AGENT = 'jobadabra'
# agy's own task list, the one tool `excludeDefaultComponents` does not take away (google-antigravity/antigravity-cli#1015: 1.2.2, still on 1.5.22). It reads no file, page or
# command, so an answer after it is still from the text it was given. Why (15 Dec 2026, JOBADABRA-APP-63/-66, an adopter on Windows, agy on 0.9.57): every Tailor CV and kit failed
# as "used a tool (manage_task)". Only this exact name: any other tool still throws the answer away.
OWN_TASK_LIST = 'manage_task'
LIMIT = re.compile(r'resource_exhausted|quota|usage limit|limit reached|rate.?limit|too many requests|\b429\b', re.I)
SIGNED_OUT = re.compile(r'authentication required|not (?:signed|logged) in|sign in|log ?in again|unauthenticated|\b401\b', re.I)
LIMIT_TEXT = "Antigravity: your Google AI plan's usage limit is reached, so this AI step is paused; try again later, when the limit resets."
SIGNED_OUT_TEXT = ('Antigravity is not signed in on this computer: open Terminal, run `agy` and sign in with your Google account, '
                   'then try again. Or switch to a Gemini API key in Settings → Connections → AI.')
NOT_ANSWERING_TEXT = ('Antigravity did not answer twice in a row (each waited {seconds} s), so this AI step stops instead of waiting for every job. '
                      'Open Terminal, run `agy`, check it answers, then run again. Or switch to a Gemini API key in Settings → Connections → AI.')
MISSING_TEXT = ('Antigravity was not found on this computer: install its command line (antigravity.google/product/antigravity-cli) and sign in with `agy`, '
                'or switch to a Gemini API key in Settings → Connections → AI.')
CANNOT = 'Antigravity cannot {what} when an app asks it: use a Gemini API key or another AI engine for this step (Settings → Connections → AI).'
# Its models per tier, best first; the first one this install lists is used (a plan may not have them all), none listed: its own default.
MODELS = {'small': ('gemini-4-hydrogen-low', 'gemini-3.8-flash-medium', 'gemini-3.6-flash-medium'),
          'main': ('gemini-4-hydrogen-medium', 'gemini-3.8-flash-high', 'gemini-3.6-flash-high'),
          'big': ('gemini-4-carbon-high', 'gemini-4-hydrogen-high', 'gemini-3.8-flash-high')}
TOO_OLD_TEXT = 'Antigravity is too old for Jobadabra (version {version}): update it in Settings → Connections → AI, or run `agy update`.'
_models, _versions = {}, {}


NATIVE = (b'\xcf\xfa\xed\xfe', b'\xca\xfe\xba\xbe', b'\x7fELF', b'MZ')   # how a Mac, universal Mac, Linux or Windows program starts


def foreign(path):
    """Is this `agy` another program's (cmux puts a script of that name on PATH)? Google's is a native program, or Homebrew's script that starts it. The same rule as
    desktop/lib/ai/antigravity-cli.js foreignAgy; a file that cannot be read is left to the call itself."""
    try:
        with open(path, 'rb') as file:
            head = file.read(16384)
    except OSError:
        return False
    return not head.startswith(NATIVE) and b'/Caskroom/antigravity-cli/' not in head


def find_binary(env=None, exists=os.path.exists):
    """The user's `agy`: as the app found it (JOBADABRA_AGY_BIN), else on PATH, else where Google's installer puts it; never another program's."""
    env = os.environ if env is None else env
    given = env.get('JOBADABRA_AGY_BIN')
    if given and exists(given) and not foreign(given):
        return given
    places = [Path(env.get('HOME') or Path.home()) / '.local' / 'bin' / 'agy', Path('/opt/homebrew/bin/agy'), Path('/usr/local/bin/agy')]
    if env.get('LOCALAPPDATA'):
        places.append(Path(env['LOCALAPPDATA']) / 'agy' / 'bin' / 'agy.exe')
    on_path = (shutil.which('agy', path=folder) for folder in (env.get('PATH') or '').split(os.pathsep) if folder)
    return next((found for found in on_path if found and not foreign(found)), '') or next((str(place) for place in places if exists(str(place)) and not foreign(str(place))), '')


def listed(binary, run=subprocess.run):
    """The model names this Antigravity offers (`agy models`), once per binary; empty when it does not answer."""
    if binary not in _models:
        try:
            out = run([binary, 'models'], capture_output=True, text=True, timeout=30, env=cli_env())
            _models[binary] = set() if out.returncode else {line.split()[0] for line in (out.stdout or '').splitlines() if line.strip()}
        except (OSError, subprocess.SubprocessError):
            _models[binary] = set()
    return _models[binary]


def version_of(binary, run=subprocess.run):
    """This agy's version as (1, 2, 1), once per binary and run; () when it does not say (then it is asked as usual)."""
    if binary not in _versions:
        try:
            out = run([binary, '--version'], capture_output=True, text=True, timeout=15, env=cli_env())
            said = re.search(r'(\d+)\.(\d+)\.(\d+)', out.stdout or '')
        except (OSError, subprocess.SubprocessError):
            said = None
        _versions[binary] = tuple(int(part) for part in said.groups()) if said else ()
    return _versions[binary]


def classify(text):
    """What a failed `agy` call said (its error and stderr) as the contract's error: signed out, the plan's limit, or any other failure with its first 300 characters."""
    if SIGNED_OUT.search(text or ''):
        return CliLimitError(SIGNED_OUT_TEXT, final=True, stopped='Antigravity is not signed in', why='signedOut')
    if LIMIT.search(text or ''):
        return CliLimitError(LIMIT_TEXT)
    return CliError(f'Antigravity failed: {(text or "no output").strip()[:300]}')


def events(stdout):
    """The JSON events `agy` printed, in order; a line that is not a JSON object is skipped."""
    found = []
    for line in (stdout or '').splitlines():
        try:
            item = json.loads(line)
        except ValueError:
            continue
        if isinstance(item, dict):
            found.append(item)
    return found


class Antigravity(CliAdapter):
    name, family, tool, folder = 'antigravity', 'google', 'Antigravity', 'antigravity'
    label = 'Antigravity (your Google AI plan)'
    fallback_label = 'your Gemini API key'
    reads_pdf = False
    missing_text, not_answering_text = MISSING_TEXT, NOT_ANSWERING_TEXT
    _slots = Slots(PARALLEL)

    def __init__(self, binary=None, fallback=None, run=subprocess.run, timeout=None, log=None):
        super().__init__(binary if binary is not None else find_binary(), fallback=fallback, run=run, timeout=timeout, log=log)

    def complete(self, request):
        if request.web_search:
            raise AiError(CANNOT.format(what='search the web'))
        if request.attachments:
            raise AiError(CANNOT.format(what='look at a picture'))
        version = version_of(self.binary, self.run) if self.binary else ()
        if version and version < OLDEST:
            raise CliLimitError(TOO_OLD_TEXT.format(version='.'.join(map(str, version))), final=True, stopped='Antigravity is too old for Jobadabra: update it', why='tooOld')
        return super().complete(request)

    def build(self, request, folder, files):
        from ..models import tier
        args = [self.binary, '--input-format', 'stream-json', '--output-format', 'stream-json', '--agent', AGENT, '--sandbox', '--disable-slash-commands']
        known = listed(self.binary, self.run) if self.binary else set()
        model = next((name for name in MODELS[tier(request.model) or 'main'] if name in known), '')
        if model:
            args += ['--model', model]
        agent = Path(folder) / '.agents' / 'agents' / AGENT
        agent.mkdir(parents=True)
        # Why (owner, 14 Dec 2026, 0 of 60 jobs scored): an empty `tools` list is agy's default and takes nothing away; excludeDefaultComponents drops its own tools and prompt
        # (antigravity.google/docs/subagents; added in agy 1.2.1, 11 Sep 2026: antigravity.google/docs/changelog). An older agy keeps its tools; parse() still throws such an answer away.
        (agent / 'agent.md').write_text(f'---\nname: {AGENT}\ndescription: Answers one question from the text it is given.\ntools: []\n'
                                        'excludeDefaultComponents: true\ncommandExecutionPolicy: off\nsubagent: false\n---\n'
                                        + (request.system or 'Answer the question from the text you are given.'), encoding='utf-8')
        if request.schema is not None:
            path = Path(folder) / 'answer-schema.json'
            path.write_text(json.dumps(without_limits(request.schema)), encoding='utf-8')
            args += ['--json-schema', str(path)]
        # Why False (the same run): answers came without required fields although --json-schema was given, so the question says the schema too (cli_base.complete).
        return args, conversation(request), False

    def env(self, args):
        return cli_env()

    def ask(self, args, prompt, folder, wait, key=None):
        line = json.dumps({'event': 'user', 'message': {'content': prompt}}) + '\n'
        # UTF-8 both ways: a locale codec (cp1252 on Windows) would mangle accents.
        return self.run(args, input=line, capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=wait, cwd=folder, env=self.env(args))

    def parse(self, out, args, queued_s, ran_s):
        found = events(out.stdout)
        result = next((item['result'] for item in reversed(found) if item.get('event') == 'result' and isinstance(item.get('result'), dict)), {})
        if result.get('status') != 'SUCCESS' or out.returncode != 0:
            raise classify(f'{result.get("error") or ""}\n{out.stderr or ""}'.strip() or f'exit code {out.returncode}')
        used = next((step for step in (item.get('step_update') or {} for item in found)
                     if step.get('step_type') in ('tool', 'subagent') and not (step.get('step_type') == 'tool' and step.get('tool_name') == OWN_TASK_LIST)), None)
        if used:   # its name only, never what it read: the line goes to the log
            name = re.sub(r'\W', '', str(used.get('tool_name') or used['step_type']))[:40]
            raise CliUnusable(f'Antigravity used a tool ({name}) instead of only answering, so its answer was not kept.')
        model = args[args.index('--model') + 1] if '--model' in args else ''
        said = {}   # the model's own messages, by step: agy streams them as agent_response steps (text_delta), and result.response is only the last one
        for step in (item.get('step_update') or {} for item in found):
            if step.get('step_type') == 'agent_response' and isinstance(step.get('text_delta'), str):
                said[step.get('step_index')] = said.get(step.get('step_index'), '') + step['text_delta']
        self.log(f'Antigravity {model or "(its own model)"}: answered in {ran_s:.0f} s{f", waited {queued_s:.0f} s for a free slot" if queued_s >= 1 else ""}')
        return dict(result, model=model, said=list(said.values())), 'end_turn'

    def answer(self, data, schema):
        """The answer: with a schema, the newest of its own JSON-schema output, its final message and its earlier messages that is JSON AND matches the schema;
        none does: the first that is JSON (cli_base names its wrong fields and asks once more), else the final message. Never a guess beyond that.
        Why (16 Dec 2026, two adopters on 0.9.62, Windows and macOS, JOBADABRA-APP-6E/-5K: "not JSON", twice): the model wrote its JSON, then updated its own task
        list (manage_task) and closed with a short sentence, so the final result held no JSON; and structured_output can come as a JSON string, not an object."""
        final = data.get('response') or ''
        if schema is None:
            return final or next((text for text in reversed(data.get('said') or []) if text.strip()), '')
        given = data.get('structured_output')
        earlier = list(reversed(data.get('said') or []))
        candidates = [given if isinstance(given, (dict, list, str)) else '', final, *earlier]   # a number or a boolean is no answer (Claude review on #4803)
        sources = ['structured_output', 'final', *['earlier step'] * len(earlier)]   # final ones first: a final answer wins over an earlier step's (coordinator 27)
        read = []
        for source, one in zip(sources, candidates):
            try:
                value = one if isinstance(one, (dict, list)) else parse_json(one)
            except ValueError:
                continue
            value = drop_nulls(value, schema)   # as cli_base checks it: a null optional field is not a wrong one
            if not problems(value, schema):
                self.log(f'Antigravity answer source: {source}')   # one word, never the text: which of agy's shapes people's installs meet
                return json.dumps(value, ensure_ascii=False)
            read.append(value)
        return json.dumps(read[0], ensure_ascii=False) if read else final

    def usage(self, data):
        used = data.get('usage') or {}
        number = lambda key: int(used.get(key) or 0)
        cached = number('cache_read_tokens')
        return Usage(max(0, number('input_tokens') - cached), number('output_tokens') + number('thinking_tokens'), cached, 0, SUBSCRIPTION, 'google', data.get('model', ''))
