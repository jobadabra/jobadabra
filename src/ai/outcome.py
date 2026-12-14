"""How this process's AI did: which engine answered, how many calls it answered, and the one key for what stopped it.

The app reads it from the run's result file (src/run_result.py `ai`) and words it (desktop/renderer/ai-stop.js), so no screen guesses an engine or a reason from log text.
Why (14 Dec 2026, owner: "why the user doesn't see the clear problem?"): a Gemini key over its quota was headlined as an Anthropic spending limit, and its toast said "12 steps did not finish".
Told by the one place every AI call passes (providers/contract.py Adapter.create). Guard: tests/unit/ai/test_ai_outcome.py.
"""
import threading

# The keys of AiLimit.why; desktop/renderer/ai-stop.js has words for each (the test reads both).
REASONS = ('limit', 'freeLimit', 'credits', 'refused', 'signedOut', 'missing', 'silent', 'tooOld', 'unusable', 'builtIn')
_lock = threading.Lock()
_calls, _stop = {}, {}
_useless = {}   # engine -> answers that could not be used: the reason when none of a short run's answers could (one insight, one added job)


def answered(engine):
    """One call answered. A later answer ends a stop (a pause that was over, the person's own fallback), except answers that could not be used: another step's good one does not mend the step that stopped."""
    with _lock:
        _calls[engine] = _calls.get(engine, 0) + 1
        if _stop and _stop['reason'] != 'unusable':
            _stop.clear()


def stopped(engine, error):
    """An AI limit or a cause that ends the step, from the error itself (AiLimit.why, or an API's own spend limit); any other error says nothing here."""
    reason = getattr(error, 'why', '') or _spend(error)
    with _lock:
        if reason:
            _stop.update(engine=engine, reason=reason)
        elif _unusable(error):
            _useless[engine] = _useless.get(engine, 0) + 1


def _unusable(error):
    from .providers.contract import AiUnusable   # here: the contract imports this module when a call is made
    return isinstance(error, AiUnusable)


def _spend(error):
    text = str(error).lower()
    return 'credits' if 'credit balance' in text else 'limit' if 'usage limit' in text else ''


def now():
    """{engine, answered, stopped} of this process so far; None when no AI was asked."""
    with _lock:
        if not (_calls or _stop or _useless):
            return None
        engine = _stop.get('engine') or max(_calls or _useless, key=(_calls or _useless).get)
        return {'engine': engine, 'answered': sum(_calls.values()), 'stopped': _stop.get('reason') or ('' if _calls else 'unusable')}


def reset():
    """Tests only: one process is one run."""
    with _lock:
        _useless.clear()
        _calls.clear()
        _stop.clear()
