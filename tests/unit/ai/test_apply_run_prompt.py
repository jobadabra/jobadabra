"""Guard: the Codex run of "Apply with Claude" never sends a person whose data is in the app to Notion."""
import unittest

from src.ai import apply_run


class PromptTests(unittest.TestCase):
    def test_the_prompt_says_where_the_data_is(self):
        there = apply_run._prompt('https://jobs.example.test/1', in_app=True)
        self.assertIn('never use Notion', there)
        self.assertNotIn('Notion kit', there)
        self.assertIn('using its Notion kit', apply_run._prompt('https://jobs.example.test/1'))
