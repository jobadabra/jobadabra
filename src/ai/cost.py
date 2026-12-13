"""API prices and per-call cost, shared by the AI stages and the cronjob run report.

USD per million tokens: (input, output, cache read); a cache write costs 1.25x input.
Anthropic first-party rates, checked 2026-09-26; OpenAI rates below. An unpriced model counts as 0.
"""
import sys
import threading
from html import escape
from .. import notification_cards as cards

PRICES = {
    'claude-opus-5-5': (4.00, 20.00, 0.20),  # interview reviews and insights (checked 2026-09-30)
    'claude-sonnet-5-5': (2.00, 10.00, 0.20),  # the model the app runs (checked 2026-10-02)
    'claude-sonnet-5': (2.00, 10.00, 0.20),    # runs logged before the switch to 5.5
    'claude-haiku-5-5': (0.10, 0.50, 0.01),    # the small AI steps (8 Oct 2026); above 100k input tokens a call costs 5x, none come close
    'claude-haiku-4-5': (1.00, 5.00, 0.10),    # runs logged before the switch to 5.5
    # OpenAI (developers.openai.com/api/docs/pricing, checked 2026-10-09; its cached input is the "cache read" column; no cache-write charge)
    'gpt-6-luna': (0.10, 0.50, 0.01),          # the small tier on the OpenAI engine (= Haiku 5.5's price)
    'gpt-6.1-sol': (2.00, 10.00, 0.10),        # the main and big tiers (= Sonnet 5.5's price)
    'gpt-6-astra': (10.00, 50.00, 1.00),       # not a default tier (2.5x Opus); priced in case a user sets it
    # Google (ai.google.dev/gemini-api/docs/pricing, paid tier, checked 2026-12-14). OpenRouter needs no row: it says what it billed (usd).
    'gemini-3.5-flash-lite': (0.30, 2.50, 0.03),
    'gemini-4-hydrogen': (1.50, 7.50, 0.075),
    'gemini-4-carbon': (4.00, 20.00, 0.20),
}


WEB_SEARCH_USD = 0.01   # Anthropic's web search tool: $10 per 1,000 searches, on top of the tokens (checked 19 Oct 2026)


def usd(model, usage):
    """API cost of one call in USD, from its usage. A Claude Code call (src/ai/engine.py, billing 'subscription') is
    on the user's Claude plan, not API credits: $0."""
    if getattr(usage, 'billing', None) == 'subscription':
        return 0.0
    if getattr(usage, 'provider', '') == 'openrouter':   # what OpenRouter really billed for this call
        return float(getattr(usage, 'cost', 0) or 0)
    model = getattr(usage, 'model', '') or model   # the model that answered (an OpenAI engine maps a Claude tier to its own)
    price_in, price_out, price_cache = PRICES.get(model, (0, 0, 0))
    cached = getattr(usage, 'cache_read_input_tokens', 0) or 0
    written = getattr(usage, 'cache_creation_input_tokens', 0) or 0
    searches = getattr(getattr(usage, 'server_tool_use', None), 'web_search_requests', 0) or 0   # the web search tool's own fee
    return (usage.input_tokens * price_in + written * price_in * 1.25 + cached * price_cache
            + usage.output_tokens * price_out) / 1e6 + searches * WEB_SEARCH_USD


def answered(model, usage):
    """The model that answered a call: an OpenAI engine maps the Claude tier it was asked for to its own (usage.model); a Claude engine
    answers with the one asked. Whatever a step saves or shows as its model uses this, never the requested name (9 Oct 2026: OpenAI
    scores and Insights pages said claude-sonnet-5-5)."""
    return getattr(usage, 'model', '') or model


def combined(first, second):
    """Two calls for one item (an answer asked again) as one usage: tokens summed, and who answered and how it was paid kept (model, provider,
    billing), so the run's cost and "Billed to" stay right. Guard: tests/unit/ai/test_enrich_ask_again.py."""
    from types import SimpleNamespace
    keep = {name: getattr(first, name) for name in ('model', 'provider', 'billing', 'server_tool_use') if getattr(first, name, None) is not None}
    numbers = ('input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens') + (('cost',) if getattr(first, 'provider', '') == 'openrouter' else ())
    return SimpleNamespace(**keep, **{name: (getattr(first, name, 0) or 0) + (getattr(second, name, 0) or 0) for name in numbers})

def add(stats, model, usage):
    """Accumulate one call's tokens and cost into a stage's stats dict (no-op when stats is None)."""
    if stats is None:
        return
    stats['model'] = getattr(usage, 'model', '') or model
    if getattr(usage, 'provider', ''):
        stats['provider'] = usage.provider
    stats['tokens_in'] = stats.get('tokens_in', 0) + usage.input_tokens
    stats['tokens_out'] = stats.get('tokens_out', 0) + usage.output_tokens
    stats['cache_read'] = stats.get('cache_read', 0) + (getattr(usage, 'cache_read_input_tokens', 0) or 0)
    stats['usd'] = stats.get('usd', 0.0) + usd(model, usage)
    # How the calls were paid for (⏱️ Search runs "Billed to"): Claude Code on the user's plan, or the API key.
    kind = 'cli_calls' if getattr(usage, 'billing', None) == 'subscription' else 'api_calls'
    stats[kind] = stats.get(kind, 0) + 1


# The AI that helps find sources (page reader, link chooser, alert emails, scout ideas) runs inside other steps; its cost is gathered here and
# logged as the run's "sources" stage, so it counts in the run's AI cost and the monthly budget like every other step.
SIDE = {}
TOPICS = {}   # Why (5 Nov 2026, #2915): {topic: calls} of SIDE's calls; 40 calls a run were spent and no log said on what
TOPICS_LOCK = threading.Lock()


def side(model, usage, topic=''):
    """Count one source-finding call under its topic, by default the calling module's name (no-op without usage: a test's fake model)."""
    if usage is not None and hasattr(usage, 'input_tokens'):
        add(SIDE, model, usage)
        name = topic or sys._getframe(1).f_globals.get('__name__', '').rsplit('.', 1)[-1]
        with TOPICS_LOCK:
            TOPICS[name] = TOPICS.get(name, 0) + 1
        from .. import read_methods
        read_methods.ai(usd(model, usage))   # the source being read, if any (src/read_methods.py)
        SIDE['done'] = SIDE.get('done', 0) + 1


def limit_reached(error):
    """True when an API error is the account's spend limit or an empty credit balance, not a bug; or when the user's
    Claude Code can't go on (its plan's usage limit, not signed in, not installed: engine.CliLimitError)."""
    if getattr(error, 'ai_limit', False):
        return True
    text = str(error).lower()
    return 'usage limit' in text or 'credit balance' in text


def refused_key(error):
    """The AI answered 401: the key is not accepted (the contract's AiLimit keeps the API's status, contract.error_facts). A 403 can be a model the key may not use, so it is not this."""
    return getattr(error, 'ai_status', None) == 401


def limit_kind(error):
    """What stopped the step, for its stats: 'key' (the key was refused), 'cli' (the engine's own limit or sign-in) or True (the API account's spend limit)."""
    return 'key' if refused_key(error) else 'cli' if cli_limit(error) else True


def cli_limit(error):
    """The limit was the user's Claude Code (its plan, its sign-in), not the API account."""
    return bool(getattr(error, 'ai_limit', False))


def limit_reason(error):
    """The limit in a few words, for the run's log ("AI limit reached: …"): the chosen engine's, when it can't go on."""
    if not cli_limit(error):
        from .providers.contract import error_facts
        said = error_facts(error)
        return 'Anthropic API spending limit' + (f' ({said})' if said else '')
    from . import providers
    from .providers.contract import error_facts
    chosen = providers.spec()
    said = error_facts(error)   # status, code, model, engine: tells a spent limit from a refused key or a model the key may not use
    if refused_key(error):   # a refused key is not "cannot go on" (Sentry APP-42/43/44); the engine that answered, not the chosen one (Claude Code with an API fallback)
        answered = providers.ENGINES.get(getattr(error, 'ai_engine', '') or '', chosen)
        return f'{answered.label} key was refused' + (f' ({said})' if said else '')
    return ('Claude Code (your Claude plan) cannot go on' if chosen.name in ('api', 'cli') else f'{chosen.label} cannot go on') + (f' ({said})' if said else '')


def stopped(error):
    """What stopped the step in a few words when it is no limit ("Claude Code is not signed in"); '' for a limit."""
    return getattr(error, 'stopped', '') or ('the AI key was refused (Settings → Connections → AI)' if refused_key(error) else '')


def stop_line(error):
    """The run's log line for what stopped an AI step. Why (5 Nov 2026, #3059): every stop read "AI limit reached", so a person signed out was told to wait for a limit.
    The app reads both heads: desktop/renderer/run-warnings.js."""
    if refused_key(error):
        return f'AI stopped: {limit_reason(error)}'   # its status and model: a refused key is debugged from this line
    return f'AI stopped: {stopped(error)}' if stopped(error) else f'AI limit reached: {limit_reason(error)}'


def limit_message(error, what, retry='', *, notice=None):
    """Keep canonical pause diagnostics; an explicit known end-user context adds only immutable presentation facts."""
    if cli_limit(error):
        text, key = f'⚠️ {what[0].upper()}{what[1:]} is paused. {error}', 'limit.cli.'
    else:
        text, key = LIMIT_MESSAGE.format(what=what, retry=retry), 'limit.api.'
    if notice not in ('interview', 'insight', 'weekly'):
        return text
    return cards.canonical(text, cards.words(key + notice, {'error': escape(str(error)), 'retry': retry}))



LIMIT_MESSAGE = ('⚠️ The Anthropic API spend limit is reached, so {what} is paused. Raise the limit in the '
                 'Anthropic console (Settings → Limits); otherwise it resumes when the limit resets.{retry}')
