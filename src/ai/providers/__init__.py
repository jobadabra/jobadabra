"""The AI engines a user can choose, each an adapter behind one contract (contract.py), and how each is built from the environment.

JOBADABRA_AI_ENGINE names the engine, as the user chose it in the app (Settings → Connections → AI). Nothing is chosen for the user and nothing switches
by itself: an engine's `fallback` (another engine of the SAME family, billed) is used only on the user's own tick (`fallback_env`).
A new provider is one adapter file plus one `Engine` row here; engine.py and every AI module stay as they are. Guarded by
tests/unit/ai/test_ai_providers.py (every engine meets the contract) and tests/unit/ai/test_ai_engine.py.
"""
from dataclasses import dataclass
import os

from .contract import API, SUBSCRIPTION  # noqa: F401 (callers read them here)


@dataclass(frozen=True)
class Engine:
    name: str
    family: str          # 'claude', 'openai', 'google' or 'openrouter'
    billing: str         # API (per token) or SUBSCRIPTION (the user's plan)
    key: str = ''        # the secret it needs, for an API engine
    local_only: bool = False   # runs the user's own CLI: this computer only, never GitHub (Always on)
    fallback: str = ''   # the engine the user may tick as the fallback when the plan's limit is hit
    fallback_env: str = 'JOBADABRA_AI_FALLBACK'
    missing: str = ''    # what to say when it can't run
    label: str = ''      # how its calls are paid for, in words ("Billed to", a run's log)
    limit: str = ''      # its limit in a few words: "AI limit reached: <limit>"
    plan: str = ''       # a plan engine in words: "Claude Code, on your Claude plan"
    who: str = 'Claude'  # who answers, in what the user reads ("Claude placed 240 locations"): the app says the same word


ENGINES = {
    'api': Engine('api', 'claude', API, key='ANTHROPIC_API_KEY', label='Anthropic API', limit='the Anthropic API spending limit was reached',
                  missing='This needs your Anthropic API key (Settings → Connections → AI), or choose Claude Code there.'),
    'cli': Engine('cli', 'claude', SUBSCRIPTION, local_only=True, fallback='api', label='Claude Code (your plan)',
                  plan='Claude Code, on your Claude plan',
                  limit='your Claude Code plan limit was reached',
                  missing='Claude Code is chosen but not found on this computer: install it (claude.com/claude-code) or switch to '
                          'an API key in Settings → Connections → AI.'),
    'openai': Engine('openai', 'openai', API, key='OPENAI_API_KEY', label='OpenAI API', who='OpenAI',
                     limit='the OpenAI API credit or spending limit was reached (or the key was refused)',
                     missing='This needs your OpenAI API key (Settings → Connections → AI), or choose Codex there.'),
    'codex': Engine('codex', 'openai', SUBSCRIPTION, local_only=True, fallback='openai', label='Codex (your ChatGPT plan)', who='Codex',
                    plan='Codex, on your ChatGPT plan',
                    limit='your Codex (ChatGPT plan) limit was reached',
                    missing='Codex is chosen but not found on this computer: install it (developers.openai.com/codex) or switch to '
                            'an OpenAI API key in Settings → Connections → AI.'),
    'gemini': Engine('gemini', 'google', API, key='GEMINI_API_KEY', label='Gemini API', who='Gemini',
                     limit='the Gemini API credit or quota was reached (or the key was refused)',
                     missing='This needs your Gemini API key (Settings → Connections → AI), or choose Antigravity there.'),
    'antigravity': Engine('antigravity', 'google', SUBSCRIPTION, local_only=True, fallback='gemini', label='Antigravity (your Google AI plan)', who='Antigravity',
                          plan='Antigravity, on your Google AI plan',
                          limit='your Antigravity (Google AI plan) limit was reached',
                          missing='Antigravity is chosen but not found on this computer: install it (antigravity.google) or switch to '
                                  'a Gemini API key in Settings → Connections → AI.'),
    'openrouter': Engine('openrouter', 'openrouter', API, key='OPENROUTER_API_KEY', label='OpenRouter', who='OpenRouter',
                         limit='the OpenRouter credit was used up (or the key was refused)',
                         missing='This needs your OpenRouter API key (Settings → Connections → AI).'),
}
# How a family's calls are paid for, in the run log's "Billed to" words: the user's own plan, and their API key (src/notion/cron_report.py; the app's twin:
# app-core/src/extension-run-record.js billedTo).
PLAN_BILLED = {'claude': 'Claude subscription', 'openai': 'ChatGPT plan', 'google': 'Google AI plan'}
API_BILLED = {'claude': 'Anthropic API credits', 'openai': 'OpenAI API credits', 'google': 'Gemini API credits', 'openrouter': 'OpenRouter credits', 'free': 'Free AI'}
DEFAULT = 'api'


def choice(env=None):
    """The chosen engine's name, as set (anything else, or nothing: the default)."""
    env = os.environ if env is None else env
    value = (env.get('JOBADABRA_AI_ENGINE') or DEFAULT).strip().lower()
    return value if value in ENGINES else DEFAULT


def spec(env=None):
    return ENGINES[choice(env)]


def who(env=None):
    """Who answers, in words the user reads: 'Claude' (Anthropic key or Claude Code), 'OpenAI', 'Codex', 'Gemini', 'Antigravity' or 'OpenRouter'. Every engine-written line that names
    the AI says this word (tests/guards/rules/test_engine_words.py), never a hard-coded "Claude"; Claude-only features (Apply with Claude) keep theirs."""
    env = os.environ if env is None else env
    chosen = spec(env)
    # Free AI is the API engine on the app's install key (JPF1.…, our relay): named "Free AI", as the app does (desktop/renderer/ai-name.js);
    # 26 Oct 2026, the log said "Titles: Claude sorted 21" where the panel said "Free AI checked 21".
    return 'Free AI' if chosen.name == 'api' and (env.get('ANTHROPIC_API_KEY') or '').startswith('JPF1.') else chosen.who


def chosen_line(env=None):
    """A run's first line about its AI: which engine answers and who decided it. Why (14 Dec 2026, a person who believed they had switched to Claude): the log named Antigravity
    but not that Settings still said so."""
    env = os.environ if env is None else env
    chosen, named = spec(env), (env.get('JOBADABRA_AI_ENGINE') or '').strip().lower() in ENGINES
    name = 'Built-in AI' if who(env) == 'Free AI' else chosen.label
    if env.get('GITHUB_ACTIONS'):
        why = 'the engine set for this online run'
    else:
        why = 'the AI in use in Settings → Connections → AI' if named else 'no AI was named for this run, so the default'
    return f'AI for this run: {name} ({why})'



def say_chosen(quiet=False):
    """Print chosen_line at a run's start; nothing for a preview (quiet) or when no AI can run."""
    if not quiet and ready():
        print(chosen_line(), flush=True)


def fallback_allowed(env=None):
    """The user ticked "use my API key when my plan's limit is hit", and that key is there."""
    env = os.environ if env is None else env
    chosen = spec(env)
    target = ENGINES.get(chosen.fallback)
    return bool(target) and (env.get(chosen.fallback_env) or '').strip().lower() == target.name and bool(env.get(target.key))


def ready(env=None):
    """Can an AI step run at all: a CLI engine chosen (it says itself when it is missing), or the chosen API engine's key present."""
    env = os.environ if env is None else env
    chosen = spec(env)
    return chosen.local_only or bool(env.get(chosen.key))


def build(env=None, action='', log=None):
    """The chosen engine's client: an adapter whose `messages.create` every AI module calls."""
    env = os.environ if env is None else env
    name = choice(env)
    fallback = (lambda: build(dict(env, JOBADABRA_AI_ENGINE=ENGINES[name].fallback), action, log)) if fallback_allowed(env) else None
    if name == 'cli':
        from .claude_code import ClaudeCode, find_binary
        client = ClaudeCode(binary=find_binary(env), log=log, fallback=fallback, warm=ClaudeCode._warm)
    elif name == 'codex':
        from .codex_cli import Codex, find_binary
        client = Codex(binary=find_binary(env), log=log, fallback=fallback)
    elif name == 'openai':
        from .openai_api import OpenAIApi
        client = OpenAIApi(action=action, log=log)
    elif name == 'gemini':
        from .gemini_api import GeminiApi
        client = GeminiApi(api_key=env.get('GEMINI_API_KEY', ''), log=log)
    elif name == 'antigravity':
        from .antigravity_cli import Antigravity, find_binary
        client = Antigravity(binary=find_binary(env), log=log, fallback=fallback)
    elif name == 'openrouter':
        from .openrouter_api import OpenRouterApi
        client = OpenRouterApi(log=log)
    else:
        from .anthropic_api import AnthropicApi
        client = AnthropicApi(action=action, log=log)
    client.action = action   # the run log's call lines name the step (src/ai/call_log.py)
    return client


def transient_errors():
    """Every engine's "down or busy, the next run continues" errors: the contract's own (the OpenAI and CLI adapters raise those) and
    the Anthropic SDK's (that adapter passes the SDK's own errors through untouched)."""
    from .anthropic_api import transient_errors as anthropic
    from .contract import AiUnavailable
    return (AiUnavailable, *anthropic())


def permanent_errors():
    from .anthropic_api import permanent_errors as anthropic
    from .contract import AiError
    return (AiError, *anthropic())
