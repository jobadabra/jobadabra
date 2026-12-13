"""Built-in AI's own line (a day's use) is a limit in its own words, never "busy, wait a few minutes" (owner's Insight, 14 Dec 2026)."""
import unittest
from types import SimpleNamespace

from src.ai import cost
from src.ai.providers.anthropic_api import AnthropicApi
from src.ai.providers.contract import AiLimit

DAY = "You reached today's Free AI use. It resets tomorrow, or add your own key."


def asked(body):
    class Refusal(Exception):
        status_code = 429
    error = Refusal('429')
    error.body = {'type': 'error', 'error': body}

    def create(**_):
        raise error
    AnthropicApi(client=SimpleNamespace(messages=SimpleNamespace(create=create))).complete(SimpleNamespace(params={}))


class FreeAiLine(unittest.TestCase):
    def test_a_days_line_is_a_limit_that_names_itself(self):
        with self.assertRaises(AiLimit) as caught:
            asked({'type': 'rate_limit_error', 'message': DAY, 'capped': 'day'})
        self.assertTrue(cost.limit_reached(caught.exception))
        self.assertIn('free-ai-day', cost.stop_line(caught.exception))
        self.assertEqual(str(caught.exception), DAY)

    def test_a_busy_minute_or_provider_stays_busy(self):
        for body in ({'type': 'rate_limit_error', 'message': 'too many requests in a minute'}, {'type': 'rate_limit_error', 'message': 'x', 'capped': 'new'}):
            with self.assertRaises(Exception) as caught:
                asked(body)
            self.assertNotIsInstance(caught.exception, AiLimit)


if __name__ == '__main__':
    unittest.main()
