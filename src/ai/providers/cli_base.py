"""What every engine that runs the user's own signed-in CLI shares (Claude Code `claude -p`, Codex `codex exec`).

The user's OWN, unmodified, already signed-in binary runs on this computer exactly as the user could run it themselves, on their plan's
usage limits, not API credits. It never reads, copies, stores, logs or forwards the CLI's credentials, never sets auth variables for it
(each subclass drops the API keys the app gives Python), and never signs in for the user. Each call gets a fresh temp folder (its working
directory and the only place the CLI may read: attached images/PDFs are written there), a hard timeout, a cap on processes at once, and
one repair when a structured answer does not match its schema. Subclasses say how to call their binary (`command`, `parse`, `answer`,
`usage`, `env`). Guarded by tests/unit/ai/test_ai_engine.py (Claude Code) and tests/unit/ai/test_ai_providers.py (both).
"""
import base64
import json
import os
import subprocess
import tempfile
import time
from pathlib import Path

from ...press.clock import Late
from ..slots import Slots
from .contract import Adapter, AiError, AiUnusable, AiLimit, Attachment, Response, SUBSCRIPTION, TextBlock, plus
from .schema import parse_json, problems

TIMEOUT_S = 240        # a hard stop per call; a call that reads files gets at least FILES_TIMEOUT_S
FILES_TIMEOUT_S = 600
EVERY_FIELD = 'Give every field listed under "required", also when the text does not say it (use the value the schema offers for unknown).'
TIMEOUTS_BEFORE_STOP = 2  # in a row: the CLI is not answering at all, so the run stops instead of waiting for every job
EXT = {'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'application/pdf': 'pdf'}


CLOCK_UP = "the search's time was up before"   # the clock rule's message starts here; tools/persona-search/same_inputs_report.py counts it apart from faults (one owner of the words)


# The AI keys and addresses the app may give Python. Every command-line engine starts without them: it runs on the user's own sign-in, and no key reaches another
# company's program. A new engine's key is added here (test_ai_engines_more.py reads every key of providers.ENGINES). The app's twin: desktop/lib/ai/keys.js.
AI_KEYS = ('ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL', 'OPENAI_API_KEY', 'OPENAI_BASE_URL', 'CODEX_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'OPENROUTER_API_KEY')


def without_ai_keys(parent=None):
    """The user's own environment minus the keys the app added for Python's API calls, and the licence: only src/trial.py needs it, and a CLI reads untrusted pages."""
    return {name: value for name, value in (os.environ if parent is None else parent).items() if name not in (*AI_KEYS, 'JOBADABRA_LICENSE_KEY')}


class CliError(AiError):
    """The CLI didn't give an answer (timeout, a crash, unreadable output)."""


class CliLate(CliError, Late):
    """The call's slot came free after the search's time was over: not asked."""


class CliUnusable(CliError, AiUnusable):
    """The CLI answered, and its answer cannot be used (contract.AiUnusable)."""


class CliLimitError(CliError, AiLimit):
    """The user's plan limit is reached, or the CLI can't run (not signed in, not installed). Like the API's spend limit
    (cost.limit_reached): every other call would fail too, so the run stops and says why."""


def write_files(request, folder):
    """The request's images/PDFs written into folder, in order: their names."""
    names = []
    for part in request.attachments:
        name = f"{'image' if part.kind == 'image' else 'document'}-{len(names) + 1}.{EXT.get(part.media_type, 'bin')}"
        (Path(folder) / name).write_bytes(base64.b64decode(part.data))
        names.append(name)
    return names


def conversation(request, names=()):
    """The messages as one prompt; an attachment becomes `[attached file: ./<name>]` where it was."""
    many, parts, files = len(request.messages) > 1, [], iter(names)
    for message in request.messages:
        texts = [part if isinstance(part, str) else f'[attached file: ./{next(files)}]' for part in message.parts
                 if isinstance(part, Attachment) or part]
        text = '\n\n'.join(texts)
        parts.append(f'{message.role.upper()}:\n{text}' if many else text)
    return '\n\n'.join(parts)


class CliAdapter(Adapter):
    billing = SUBSCRIPTION
    tool = ''                  # the CLI's name, in words ("Claude Code")
    folder = ''                # the call folders' name: jobadabra-<folder>-…
    timeout_env = 'JOBADABRA_CLI_TIMEOUT'
    missing_text = not_answering_text = ''
    action = ''                # the step that asks: providers.build names it; '' for a client made by hand (no step's own rule)
    _slots = Slots(2)   # a subclass sets its own (served by priority: src/ai/slots.py)

    def __init__(self, binary='', fallback=None, run=subprocess.run, timeout=None, log=None):
        super().__init__(fallback=fallback, log=log)
        self.binary, self.run = binary, run
        self.timeout = timeout or int(os.getenv(self.timeout_env) or TIMEOUT_S)
        self._timeouts = 0  # consecutive calls that timed out

    # ----- what a subclass says -----
    def build(self, request, folder, files):
        """(args, prompt, native): the command line, the prompt on stdin, and whether the CLI enforces the schema itself."""
        raise NotImplementedError

    def parse(self, out, args, queued_s, ran_s):
        """(data, stop) from a finished process, or raise the contract's error."""
        raise NotImplementedError

    def answer(self, data, schema):
        raise NotImplementedError

    def usage(self, data):
        raise NotImplementedError

    def env(self, args):
        return dict(os.environ)

    def reads_files(self, args):
        return False

    def coming(self, args):
        """Told before a call waits for its slot: the key of the process started ahead for it (providers/warm.py), or None (each call starts its own)."""
        return None

    def left(self, key):
        """A call told by coming() that will not be asked after all."""

    def ask(self, args, prompt, folder, wait, key=None):
        """One call's finished process (stdout, stderr, returncode): the CLI started for it, in its own folder, with the hard timeout."""
        return self.run(args, input=prompt, capture_output=True, text=True, timeout=wait, cwd=folder, env=self.env(args))

    # ----- shared -----
    def call(self, args, prompt, folder):
        if not self.binary:
            raise CliLimitError(self.missing_text, final=True, stopped=f'{self.tool} is not installed', why='missing')
        if self._timeouts >= TIMEOUTS_BEFORE_STOP:  # it already failed to answer: nothing waits again in this run
            raise CliLimitError(self.not_answering_text.format(seconds=self.timeout), stopped=f'{self.tool} did not answer', why='silent')
        wait = max(self.timeout, FILES_TIMEOUT_S) if self.reads_files(args) and not os.getenv(self.timeout_env) else self.timeout
        asked = time.monotonic()
        key = self.coming(args)   # a warm engine starts this call's process now, while it waits for its slot
        reached = False   # whether ask() (which takes the call's process) was reached: on every other way out, the call stops waiting
        try:
            with self._slots:
                began = time.monotonic()
                # Why (sa, 11 Nov 2026, local p10 search): calls asked at 36-46 s got their slot at 141-163 s, after the search's AI steps had stopped at 135 s, and
                # ran the search to 173 s. The clock's rule is that no AI call starts once the run's time is over (src/press/clock.py ended): a call that was asked
                # in time and waited past it is not started; the item waits for the next search, and score and enrich count it as late, not failed (CliLate; Sentry APP-6J).
                from ... import time_budget
                if time_budget.ended(now=began) and not time_budget.ended(now=asked):
                    raise CliLate(f"{CLOCK_UP} {self.tool} had a free slot")
                reached = True
                try:
                    out = self.ask(args, prompt, folder, wait, key)
                except subprocess.TimeoutExpired:
                    self._timeouts += 1
                    if self._timeouts >= TIMEOUTS_BEFORE_STOP:
                        raise CliLimitError(self.not_answering_text.format(seconds=wait), stopped=f'{self.tool} did not answer', why='silent') from None
                    raise CliError(f'{self.tool} did not answer within {wait} s') from None
                except OSError as error:
                    raise CliLimitError(self.missing_text, final=True, stopped=f'{self.tool} is not installed', why='missing') from error
        finally:
            if not reached:
                self.left(key)
        self._timeouts = 0
        return self.parse(out, args, began - asked, time.monotonic() - began)

    def complete(self, request):
        schema = request.schema
        with tempfile.TemporaryDirectory(prefix=f'jobadabra-{self.folder or self.name}-') as folder:
            files = write_files(request, folder)
            args, prompt, native = self.build(request, folder, files)
            if schema is not None and not native:
                prompt += ('\n\nAnswer with only one JSON object (no prose, no code fence) that matches this JSON '
                           f'schema:\n{json.dumps(schema)}\n{EVERY_FIELD}')
            data, stop = self.call(args, prompt, folder)
            usage = self.usage(data)
            text = self.answer(data, schema)
            if schema is not None and stop == 'end_turn':
                try:
                    found = problems(parse_json(text), schema)
                except ValueError:
                    found = ['not JSON']
                if found:  # repaired once: the same question, with what was wrong
                    self.log(f'Warning: {self.tool} answer did not match the schema ({"; ".join(found[:3])}); asking once more')
                    again = (f'{prompt}\n\nYour previous answer was not valid ({"; ".join(found[:5])}):\n{text[:6000]}\n\n'
                             'Answer again with only the corrected JSON object.')
                    if native:   # the first ask left the schema to the CLI, and that answer missed it: now it is said
                        again += f' It must match this JSON schema:\n{json.dumps(schema)}\n{EVERY_FIELD}'
                    data, stop = self.call(args, again, folder)
                    usage = plus(usage, self.usage(data))
                    text = self.answer(data, schema)
                    try:
                        found = problems(parse_json(text), schema)
                    except ValueError:
                        found = ['not JSON']
                    if found:   # fields left out and no JSON at all read the same in the first real Antigravity log (14 Dec 2026): say which; a wrong value is not repeated, only that field's name
                        raise CliUnusable(f'{self.tool} gave no valid JSON answer for this step (twice): {"; ".join(one.partition(": ")[0] if one.startswith("$") else one for one in found[:3])}')
                text = json.dumps(parse_json(text), ensure_ascii=False)
        return Response(content=[TextBlock(text)], usage=usage, model=request.model, stop_reason=stop, engine=self.name,
                        raw=data if isinstance(data, dict) else {})
