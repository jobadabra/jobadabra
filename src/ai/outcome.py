"""How this process's AI did: which engine answered, how many calls it answered, and the one key for what stopped it.

The app reads it from the run's result file (src/run_result.py `ai`) and words it (desktop/renderer/ai-stop.js), so no screen guesses an engine or a reason from log text.
Why (14 Dec 2026, owner: "why the user doesn't see the clear problem?"): a Gemini key over its quota was headlined as an Anthropic spending limit, and its toast said "12 steps did not finish".
Told by the one place every AI call passes (providers/contract.py Adapter.create). Guard: tests/unit/ai/test_ai_outcome.py.
"""
import re
import threading

# The keys of AiLimit.why; desktop/renderer/ai-stop.js has words for each (the test reads both).
REASONS = ('limit', 'freeLimit', 'credits', 'refused', 'signedOut', 'missing', 'silent', 'tooOld', 'unusable', 'builtIn')
# Calls the AI's service failed (a server error, no connection), with none answered: from this many the run says its AI did not answer.
FAILED_STOP = 3
# A command-line engine's own words for the same, inside its CliError (claude_code.classify): an HTTP 5xx or no connection, never a rejected request.
_CLI_DOWN = re.compile(r'API Error: (5\d\d\b|Connection)')


def _unusable(error):
    from .providers.contract import AiUnusable   # here: the contract imports this module when a call is made
    return isinstance(error, AiUnusable)


def _down(error):
    """Whether the AI's service failed, not this request: a rejected request (HTTP 400), a bug of ours or a run's deadline is no outage."""
    from .providers.anthropic_api import transient_errors
    from .providers.contract import AiUnavailable
    return isinstance(error, (AiUnavailable, ConnectionError, *transient_errors())) or bool(_CLI_DOWN.search(str(error)))


def _spend(error):
    text = str(error).lower()
    return 'credits' if 'credit balance' in text else 'limit' if 'usage limit' in text else ''


class Outcome:
    """One run's AI calls in its own attributes, part of the Run's `ai` (decide.OUTCOME, src/press/run.py), never module-level containers (tests/guards/rules/test_run_state_only_shrinks.py)."""

    def __init__(self):
        self.lock = threading.Lock()
        self.reset()

    def reset(self):
        """Tests only: one process is one run."""
        self.calls, self.stop = {}, {}
        self.useless = {}   # engine -> answers that could not be used: the reason when none of a short run's answers could (one insight, one added job)
        # Why (31 Dec 2026, AI-stop walkthrough): every call answered 500, no pop-up, no line, and the app said "Nothing new".
        self.failed = {}   # engine -> calls its service failed (_down)

    def answered(self, engine):
        """One call answered. A later answer ends a stop (a pause that was over, the person's own fallback), except answers that could not be used: another step's good one does not mend the step that stopped."""
        with self.lock:
            self.calls[engine] = self.calls.get(engine, 0) + 1
            if self.stop and self.stop['reason'] != 'unusable':
                self.stop = {}

    def stopped(self, engine, error):
        """An AI limit or a cause that ends the step, from the error itself (AiLimit.why, or an API's own spend limit); a call the service failed is counted."""
        reason = getattr(error, 'why', '') or _spend(error)
        with self.lock:
            if reason:
                self.stop = {'engine': engine, 'reason': reason}
            elif _unusable(error):
                self.useless[engine] = self.useless.get(engine, 0) + 1
            elif _down(error):
                self.failed[engine] = self.failed.get(engine, 0) + 1

    def now(self):
        """{engine, answered, stopped} of this run so far; None when no AI was asked."""
        with self.lock:
            down = not (self.calls or self.useless) and sum(self.failed.values()) >= FAILED_STOP
            asked = self.calls or self.useless or (self.failed if down else {})
            if not (asked or self.stop):
                return None
            engine = self.stop.get('engine') or max(asked, key=asked.get)
            return {'engine': engine, 'answered': sum(self.calls.values()),
                    'stopped': self.stop.get('reason') or ('' if self.calls else 'silent' if down else 'unusable')}


RUN = Outcome()   # this process's run: every engine command is one process
answered, stopped, now, reset = RUN.answered, RUN.stopped, RUN.now, RUN.reset
