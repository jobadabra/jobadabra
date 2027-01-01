"""What the app is told about a run's AI (src/ai/outcome.py): the engine that answered or stopped, and one key for why. Every key has words in the app."""
import re
import unittest
from pathlib import Path

from src.ai import outcome
from src.ai.providers import contract

ASK = {'model': 'claude-sonnet-5-5', 'max_tokens': 10, 'messages': [{'role': 'user', 'content': 'x'}]}


class Fake(contract.Adapter):
    """An engine that gives the answers it was handed, in order; an exception is raised."""

    def __init__(self, name, *answers, **options):
        super().__init__(**options)
        self.name, self.answers = name, list(answers)

    def complete(self, request):
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer


def ask(client, times=1):
    for _ in range(times):
        try:
            client.messages.create(**ASK)
        except contract.AiError:
            pass


class OutcomeTests(unittest.TestCase):
    def setUp(self):
        outcome.reset()
        contract.forget_unusable()
        self.addCleanup(outcome.reset)
        self.addCleanup(contract.forget_unusable)

    def test_no_call_says_nothing(self):
        self.assertIsNone(outcome.now())

    def test_every_call_failing_says_the_ai_did_not_answer(self):
        ask(Fake('cli', *[contract.AiUnavailable('down') for _ in range(2)]), 2)
        self.assertIsNone(outcome.now(), 'two failed calls may be chance')
        ask(Fake('cli', contract.AiError('Claude Code failed: API Error: 500 Internal server error')))
        self.assertEqual(outcome.now(), {'engine': 'cli', 'answered': 0, 'stopped': 'silent'})
        ask(Fake('cli', 'good'))
        self.assertEqual(outcome.now()['stopped'], '')

    def test_rejected_requests_and_our_own_errors_are_no_outage(self):
        ask(Fake('api', contract.AiError('Claude Code failed: API Error: 400 prompt is too long'), contract.AiError('e2e stand-in: no stored answer'),
                 contract.AiError('did not answer within 5 s')), 3)
        self.assertIsNone(outcome.now())

    def test_a_limit_names_the_engine_that_was_asked(self):
        ask(Fake('gemini', contract.AiLimit('x', final=True, why='freeLimit')))
        self.assertEqual(outcome.now(), {'engine': 'gemini', 'answered': 0, 'stopped': 'freeLimit'})

    def test_a_fallback_that_answers_is_no_stop(self):
        other = Fake('api', 'good')
        ask(Fake('cli', contract.AiLimit('x'), fallback=lambda: other, log=lambda text: None))
        self.assertEqual(outcome.now(), {'engine': 'api', 'answered': 1, 'stopped': ''})

    def test_five_unusable_answers_stop_and_another_steps_answer_does_not_mend_them(self):
        ask(Fake('antigravity', *[contract.AiUnusable('x') for _ in range(5)]), 5)
        ask(Fake('antigravity', 'good'))
        self.assertEqual(outcome.now()['stopped'], 'unusable')

    def test_a_short_run_whose_only_answers_were_unusable_says_so_and_one_good_answer_does_not(self):
        ask(Fake('antigravity', contract.AiUnusable('x')))
        self.assertEqual(outcome.now(), {'engine': 'antigravity', 'answered': 0, 'stopped': 'unusable'})
        ask(Fake('antigravity', 'good'))
        self.assertEqual(outcome.now()['stopped'], '')

    def test_a_time_out_is_no_stop(self):
        ask(Fake('gemini', contract.AiError('time')))
        self.assertIsNone(outcome.now())

    def test_every_reason_has_words_in_the_app(self):
        source = (Path(__file__).resolve().parents[3] / 'desktop/renderer/ai-stop.js').read_text()
        words = re.search(r'const WORDS = \{(.+?)\};', source, re.S).group(1)
        self.assertEqual(set(re.findall(r'(\w+): \[', words)), set(outcome.REASONS) - {'builtIn'})


if __name__ == '__main__':
    unittest.main()
