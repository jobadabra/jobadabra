"""The person's own AI whose answers cannot be used: the step stops after the first five in a row and says why (owner, 14 Dec 2026: "Stop + ask"), it never goes through all 60 jobs to score none."""
import unittest
from unittest import mock

from src.ai import cost
from src.ai.providers import contract


class Scripted(contract.Adapter):
    name, label, tool = 'antigravity', 'Antigravity (your Google AI plan)', 'Antigravity'

    def __init__(self, *answers, **options):
        super().__init__(log=lambda text: None, **options)
        self.answers, self.asked = list(answers), 0

    def complete(self, request):
        self.asked += 1
        answer = self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]
        if isinstance(answer, Exception):
            raise answer
        return answer


BAD, GOOD = contract.AiUnusable('no valid answer (twice)'), contract.Response([], contract.Usage(), 'm')


class StopAfterFive(unittest.TestCase):
    def setUp(self):
        contract.forget_unusable()

    def ask(self, client, times):
        """The errors of `times` calls, in order (None: it answered)."""
        out = []
        for _ in range(times):
            try:
                client.create(model='claude-opus', messages=[{'role': 'user', 'content': 'x'}])
                out.append(None)
            except contract.AiError as error:
                out.append(error)
        return out

    def test_the_fifth_unusable_answer_stops_the_step_and_nothing_is_asked_again(self):
        client = Scripted(BAD)
        client.action = 'score'
        errors = self.ask(client, 8)
        self.assertEqual([isinstance(error, contract.AiLimit) for error in errors], [False] * 4 + [True] * 4)
        self.assertEqual(client.asked, 5)
        self.assertEqual(cost.stop_line(errors[4]), "AI stopped: Antigravity's answers could not be used")
        later = Scripted(GOOD)   # the step's next pass, with a client of its own
        later.action = 'score'
        self.assertIsInstance(self.ask(later, 1)[0], contract.AiLimit)
        other = Scripted(GOOD)
        other.action = 'enrich'
        self.assertEqual(self.ask(other, 1), [None], 'another step still runs')

    def test_a_stop_for_answers_we_could_not_use_is_reported_to_us(self):
        """The toast says "this one is on our side, and it was reported to us" (owner, 16 Dec 2026): the stop sends one warning, engine and step, never what the AI wrote."""
        client = Scripted(contract.AiUnusable('Antigravity gave no valid JSON answer for this step (twice): $.languages'))
        client.action = 'kit'
        with mock.patch('src.crash_reporting.warn') as warn:
            self.ask(client, 6)
        warn.assert_called_once()
        topic, details = warn.call_args.args
        self.assertEqual((topic, details['engine'], details['step']), ('antigravity answers unusable', 'antigravity', 'kit'))
        self.assertIn('$.languages', details['error'])

    def test_one_good_answer_and_the_step_never_stops_for_this(self):
        client = Scripted(BAD, BAD, BAD, BAD, GOOD, BAD)
        self.assertFalse([error for error in self.ask(client, 20) if isinstance(error, contract.AiLimit)])

    def test_time_never_counts(self):
        client = Scripted(contract.AiError("the search's time was up before Antigravity had a free slot"))
        self.assertFalse([error for error in self.ask(client, 12) if isinstance(error, contract.AiLimit)])

    def test_it_never_switches_by_itself(self):
        """Even with the person's own "use my key at the limit" tick: that tick is for a plan limit (owner: "Never switch by itself")."""
        client = Scripted(BAD, fallback=lambda: self.fail('switched'))
        self.ask(client, 8)
