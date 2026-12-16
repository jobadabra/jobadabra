"""Why a Gmail check read nothing, in the app's words (NOT_CHECKED, failure_cause, failure_warning).
Guarded by tests/test_mail_run.py."""
from . import cost


# Why a check read nothing, in the app's words (desktop/lib/run-result.js MAIL_SKIPPED, held equal by desktop/test/unit/renderer/engine-message-contract.test.js).
NOT_CHECKED = {
    'spend': 'not checked: the Anthropic API spend limit was reached',
    'plan': 'not checked: your Claude usage window is exhausted; it runs again later',
    'claude': 'not checked: Claude Code is not ready (Settings → Connections → AI)',
    'google': 'not checked: the Google sign-in expired (Settings → Connections)',
    'offline': 'not checked: no internet connection; it runs again later',
    # Asked twice and no answer in time (src/slow_read.py NoAnswer): said, and the next check tries again.
    'silent-gmail': 'not checked: Gmail did not answer; it runs again later',
    'silent-google': 'not checked: Google did not answer; it runs again later',
    'silent-notion': 'not checked: Notion did not answer; it runs again later',
    # The AI answered and its answers could not be used (providers/contract.AiUnusable), Sentry APP-6H: the emails stay unread and the next check reads them.
    'unusable': "not checked: the AI's answers could not be used; it runs again later",
}
# The same reasons when the chosen engine is OpenAI's (the OpenAI API key or Codex): desktop/lib/run-result.js MAIL_SKIPPED_OPENAI.
NOT_CHECKED_OPENAI = {
    'spend': 'not checked: the OpenAI API credit or spend limit was reached',
    'plan': "not checked: your ChatGPT plan's Codex limit is reached; it runs again later",
    'claude': 'not checked: Codex is not ready (Settings → Connections → AI)',
    'google': NOT_CHECKED['google'],
    'offline': NOT_CHECKED['offline'],
    **{cause: words for cause, words in NOT_CHECKED.items() if cause.startswith('silent-')},
    'unusable': NOT_CHECKED['unusable'],
}
# The same reasons on a Google engine (Gemini API, Antigravity) and on OpenRouter; every family has its own row, so none reads as another company's.
NOT_CHECKED_GEMINI = dict(NOT_CHECKED, spend='not checked: the Gemini API credit or quota was reached',
                          plan="not checked: your Google AI plan's Antigravity limit is reached; it runs again later",
                          claude='not checked: Gemini is not ready (Settings → Connections → AI)')
NOT_CHECKED_OPENROUTER = dict(NOT_CHECKED, spend='not checked: the OpenRouter credit is used up', plan='not checked: the OpenRouter credit is used up',
                              claude='not checked: OpenRouter is not ready (Settings → Connections → AI)')
BY_FAMILY = {'claude': NOT_CHECKED, 'openai': NOT_CHECKED_OPENAI, 'google': NOT_CHECKED_GEMINI, 'openrouter': NOT_CHECKED_OPENROUTER}


def not_checked(cause, env=None):
    """The words for a cause, in the chosen engine's family."""
    from . import providers
    return BY_FAMILY[providers.spec(env).family][cause]


def failure_cause(error):
    """'offline', 'silent-gmail' (or -google, -notion), 'google', 'plan', 'claude', 'spend', 'unusable' or '' (an unknown failure)."""
    from .. import offline, slow_read
    from .providers.contract import AiUnusable
    if isinstance(error, slow_read.NoAnswer):
        return f'silent-{error.who.lower()}'
    if isinstance(error, AiUnusable):   # e.g. a CLI gave no valid JSON twice (APP-6H): the AI's own state, said in the app; never a crashed check
        return 'unusable'
    if offline.is_offline(error):   # no DNS or network: not our failure (src/offline.py)
        return 'offline'
    if 'invalid_grant' in str(error):
        return 'google'
    if cost.cli_limit(error):   # an engine's own limit (AiLimit): its plan, its key or credit, or it cannot run; told apart by the engine's own texts
        text = str(error)
        if 'usage window' in text or 'usage limit' in text:
            return 'plan'
        if 'spend limit' in text or 'no credit left' in text:
            return 'spend'
        return 'claude'
    return 'spend' if cost.limit_reached(error) else ''


def failure_warning(error):
    """The run row's warning for a check that failed: a known cause in the app's words; only an unknown one keeps its text, for whoever debugs it.
    #314: a revoked sign-in wrote Google's answer ("invalid_grant … Token has been expired or revoked") into the user's Notion run row."""
    from ..sources.google_scopes import MissingScope, PART_NAMES
    if isinstance(error, MissingScope):   # a part left unticked on Google's screen: named, with the way back, never a raw 403
        return f'not checked: {PART_NAMES[error.part]} was not allowed in the Google sign-in (Settings → Connections → Gmail & Calendar → Reconnect)'
    cause = failure_cause(error)
    return not_checked(cause) if cause else f'check failed: {type(error).__name__}: {str(error)[:200]}'
