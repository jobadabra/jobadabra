"""The `openrouter` engine: one key (OPENROUTER_API_KEY), many companies' models, paid per use from the user's OpenRouter credit.

It speaks OpenRouter's Anthropic-shaped Messages API with the Anthropic SDK, so a call goes as its module wrote it, prompt caching marks included; only
the model id is OpenRouter's own (models.py: Claude per tier, or the one model the user picked, JOBADABRA_OPENROUTER_MODEL). Every request allows only
providers that do not keep or train on what they are sent (a CV is personal) and that take every parameter (the JSON schema). A PDF is read by the model itself
('native'): OpenRouter's default for other models is a reader billed per page. The answer carries what OpenRouter really billed (usage.cost, read by cost.usd).
The app's twin: desktop/lib/ai/openrouter-api.js. Guarded by tests/unit/ai/test_ai_engines_more.py.
"""
import os

from .anthropic_api import for_api
from .contract import API, Adapter, AiError, AiLimit, AiUnavailable

SITE = 'https://openrouter.ai/api'
LIMIT_TEXT = ('OpenRouter: your account or key has no credit left, so this AI step is paused. Add credit at openrouter.ai (Settings → Credits), '
              'or switch engines in Settings → Connections → AI.')
KEY_TEXT = 'OpenRouter refused the API key (Settings → Connections → AI): check it, or switch engines there.'
MISSING_TEXT = 'This needs your OpenRouter API key (Settings → Connections → AI).'


def sdk(key):
    """The Anthropic SDK pointed at OpenRouter. The address is always given and the Anthropic key is taken out by name: left alone, the SDK reads
    ANTHROPIC_API_KEY and ANTHROPIC_BASE_URL from the environment, and the user's Anthropic key would be sent to OpenRouter."""
    import anthropic
    return anthropic.Anthropic(api_key=None, auth_token=key, base_url=SITE, default_headers={'X-Api-Key': anthropic.Omit()})


def error_of(error):
    """An SDK error as the contract's, by its HTTP status; OpenRouter's own words stay out of the person's text."""
    status = getattr(error, 'status_code', None)
    if status == 401:
        mapped = AiLimit(KEY_TEXT, final=True, stopped='OpenRouter API key was refused', why='refused')
    elif status == 402:
        mapped = AiLimit(LIMIT_TEXT, final=True, why='credits')
    elif status is None or status in (408, 429) or status >= 500:
        mapped = AiUnavailable(f'OpenRouter unavailable ({f"HTTP {status}" if status else type(error).__name__})')
    else:
        mapped = AiError(f'OpenRouter refused the call (HTTP {status})')
    mapped.ai_status = status
    return mapped


class OpenRouterApi(Adapter):
    name, family = 'openrouter', 'openrouter'
    label = 'OpenRouter'

    def __init__(self, client=None, log=None, models=None):
        super().__init__(log=log)
        self.client = client
        from .. import models as default_models
        self.models = models or default_models

    def model_of(self, request):
        return self.models.for_family(request.model, 'openrouter')[0]

    def params_of(self, request):
        params = {key: value for key, value in for_api(request.params).items() if key != 'extra_headers'}   # the AI step's name is for our own relay only
        body = {'provider': {'data_collection': 'deny', 'require_parameters': True}}
        if any(part.kind == 'pdf' for part in request.attachments):
            body['plugins'] = [{'id': 'file-parser', 'pdf': {'engine': 'native'}}]
        return dict(params, model=self.model_of(request), extra_body=body)

    def complete(self, request):
        if self.client is None:
            key = os.environ.get('OPENROUTER_API_KEY', '')
            if not key:
                raise AiLimit(MISSING_TEXT, final=True, why='missing')
            self.client = sdk(key)
        try:
            response = self.client.messages.create(**self.params_of(request))
        except Exception as error:
            if type(error).__module__.split('.')[0] == 'anthropic':
                raise error_of(error) from error
            raise
        usage = getattr(response, 'usage', None)
        if usage is not None:
            usage.billing, usage.provider, usage.model = API, 'openrouter', getattr(response, 'model', '') or ''
        return response
