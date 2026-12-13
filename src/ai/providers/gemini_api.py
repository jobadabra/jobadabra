"""The `gemini` engine: the Gemini API with the user's own Google key (GEMINI_API_KEY), by plain HTTPS (no SDK to install). Billed per token.

It translates the contract's Request into Google's generateContent call and the answer back: system → systemInstruction; text, images and PDFs →
inline parts; a JSON schema → responseFormat.text.schema; effort → thinkingLevel; max_tokens → maxOutputTokens with headroom (Gemini's thinking
counts towards it); the web search tool → google_search. generateContent and not the newer Interactions API: it keeps no copy of the
conversation at Google for later turns. The key goes in a header only, never in a URL, an error or a log. A refused key or a day's spent quota is AiLimit;
busy, 5xx and no connection are asked again twice, then AiUnavailable. The app's twin: desktop/lib/ai/gemini-api.js.
Guarded by tests/unit/ai/test_ai_engines_more.py (recorded answers, no network).
"""
import json
import os
import re
import time
import urllib.error
import urllib.request

from .contract import API, Adapter, AiError, AiLimit, AiUnavailable, Attachment, Response, TextBlock, Usage
from .schema import drop_nulls, parse_json, without_limits

BASE = 'https://generativelanguage.googleapis.com/v1beta/models'
TIMEOUT_S = 600
TRIES, WAIT_S, MAX_WAIT_S = 3, 1.0, 10.0   # a busy answer: asked again twice, waiting what Google asks, at most 10 s
EFFORTS = {'low': 'low', 'medium': 'medium', 'high': 'high', 'max': 'high'}
HEADROOM = {None: 4000, 'low': 4000, 'medium': 8000, 'high': 16000}
REFUSED = ('SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'RECITATION')
LIMIT_TEXT = ('Gemini: your Google API key has no credit left or reached its quota, so this AI step is paused. Check it in Google AI Studio '
              '(aistudio.google.com → Usage), or switch engines in Settings → Connections → AI.')
KEY_TEXT = 'Google refused the Gemini API key (Settings → Connections → AI): check it, or switch engines there.'
MISSING_TEXT = 'This needs your Gemini API key (Settings → Connections → AI).'


def send(url, headers, body, timeout):
    """One POST -> (status, the JSON it answered); a refusal is returned with its status, never raised."""
    from ...sources.ats import USER_AGENT   # here, not at the top: the source readers import the AI engines
    request = urllib.request.Request(url, data=body, headers={'User-Agent': USER_AGENT, **headers}, method='POST')
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status, json.loads(response.read())
    except urllib.error.HTTPError as error:
        try:
            return error.code, json.loads(error.read())
        except ValueError:
            return error.code, {}


def part_of(part):
    """One message part (text or an Attachment) as Google takes it."""
    return {'inlineData': {'mimeType': part.media_type, 'data': part.data}} if isinstance(part, Attachment) else {'text': part}


def body_of(request, effort):
    """The generateContent body for a contract Request; effort: a thinkingLevel, or None to leave Google's default."""
    config = {'maxOutputTokens': (request.max_tokens or 4000) + HEADROOM[effort]}
    if effort:
        config['thinkingConfig'] = {'thinkingLevel': effort}
    if request.schema is not None:
        config['responseFormat'] = {'text': {'mimeType': 'APPLICATION_JSON', 'schema': without_limits(request.schema)}}
    body = {'contents': [{'role': 'model' if message.role == 'assistant' else 'user', 'parts': [part_of(part) for part in message.parts if part]}
                         for message in request.messages], 'generationConfig': config}
    if request.system:
        body['systemInstruction'] = {'parts': [{'text': request.system}]}
    if request.web_search:
        body['tools'] = [{'google_search': {}}]
    return body


def _details(answer):
    said = answer.get('error') if isinstance(answer, dict) else None
    said = said if isinstance(said, dict) else {}
    return str(said.get('status') or ''), [one for one in said.get('details') or [] if isinstance(one, dict)]


def wait_asked(details):
    """The seconds Google asks to wait (RetryInfo), or 0."""
    found = next((re.fullmatch(r'([\d.]+)s', str(one.get('retryDelay') or '')) for one in details if one.get('retryDelay')), None)
    return float(found.group(1)) if found else 0.0


def error_of(status, answer):
    """Google's refusal as the contract's error, from its own fields; its message is left out (it can repeat what was sent). A bad key is a 400 there: kept as a 401."""
    code, details = _details(answer)
    if any(one.get('reason') == 'API_KEY_INVALID' for one in details):
        status, code = 401, 'API_KEY_INVALID'
    daily = any('PerDay' in str(one.get('quotaId')) for detail in details for one in detail.get('violations') or [])
    if status in (401, 403):
        error = AiLimit(KEY_TEXT, final=True, stopped='Gemini API key was refused')
    elif status == 402 or daily:
        error = AiLimit(LIMIT_TEXT, final=True)
    elif status == 429 or status >= 500:
        error = AiUnavailable(f'Gemini unavailable (HTTP {status})')
    else:
        error = AiError(f'Gemini refused the call (HTTP {status} {code})')
    error.ai_status, error.code = status, code
    return error


def answer_of(answer, request):
    """(text, stop_reason) from Google's answer, without the model's thoughts."""
    candidate = (answer.get('candidates') or [None])[0]
    reason = (candidate or {}).get('finishReason') or ''
    if (answer.get('promptFeedback') or {}).get('blockReason') or reason in REFUSED:
        return '', 'refusal'
    if candidate is None:
        raise AiError('Gemini gave no answer for this step')
    text = ''.join(part.get('text', '') for part in (candidate.get('content') or {}).get('parts') or [] if not part.get('thought'))
    if reason == 'MAX_TOKENS':
        return text, 'max_tokens'
    if request.schema is not None:
        try:
            text = json.dumps(drop_nulls(parse_json(text), request.schema), ensure_ascii=False)
        except ValueError:
            raise AiError('Gemini gave no valid JSON answer for this step') from None
    return text, 'end_turn'


def usage_of(answer, model):
    """Google's token counts as the contract's Usage: cached input apart from the rest (as Anthropic counts it), thinking counted as output. No counts: zeros."""
    used = answer.get('usageMetadata') or {}
    number = lambda key: int(used.get(key) or 0)
    cached = number('cachedContentTokenCount')
    return Usage(max(0, number('promptTokenCount') - cached), number('candidatesTokenCount') + number('thoughtsTokenCount'), cached, 0, API, 'google', model)


class GeminiApi(Adapter):
    name, family = 'gemini', 'google'
    label = 'Gemini API'

    def __init__(self, api_key=None, post=send, sleep=time.sleep, log=None, models=None):
        super().__init__(log=log)
        self.api_key = os.environ.get('GEMINI_API_KEY', '') if api_key is None else api_key
        self.post, self.sleep = post, sleep
        from .. import models as default_models
        self.models = models or default_models

    def complete(self, request):
        if not self.api_key:
            raise AiLimit(MISSING_TEXT, final=True)
        model, effort = self.models.for_family(request.model, 'google', request.effort)
        body = json.dumps(body_of(request, EFFORTS.get(effort))).encode()
        headers = {'content-type': 'application/json', 'x-goog-api-key': self.api_key}
        for tried in range(1, TRIES + 1):
            wait = 0.0
            try:
                status, answer = self.post(f'{BASE}/{model}:generateContent', headers, body, TIMEOUT_S)
            except (OSError, ValueError) as error:   # no connection, a time-out, or an answer cut off
                failed = AiUnavailable(f'Gemini unavailable ({type(error).__name__})')
            else:
                if status == 200:
                    text, stop = answer_of(answer, request)
                    return Response(content=[TextBlock(text)], usage=usage_of(answer, model), model=model, stop_reason=stop, engine=self.name)
                failed, wait = error_of(status, answer), wait_asked(_details(answer)[1])
            if not isinstance(failed, AiUnavailable) or tried == TRIES:
                raise failed
            self.sleep(min(wait or WAIT_S * 2 ** (tried - 1), MAX_WAIT_S))
