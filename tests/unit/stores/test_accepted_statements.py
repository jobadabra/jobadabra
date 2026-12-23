"""Guard: safety — a sent application lists, in full words, every statement the Consent boxes setting accepted for the person (owner, 23 Dec 2026, "All, never ask")."""
import unittest
from types import SimpleNamespace

from src import ledger_store
from src.notion.ledger_record import answers_for

URL = 'https://jobs.example.com/acme/1'
CERTIFY = 'I hereby certify that I have not knowingly withheld any information ' + 'that might matter ' * 20


def stores_with(rows):
    run = {'url': URL, 'fields': {'started': '2026-12-23T09:00:00', 'data': {'fields': rows}}}
    return SimpleNamespace(agent_runs=SimpleNamespace(list=lambda transcript=False: [run]))


class AcceptedStatements(unittest.TestCase):
    def test_what_the_setting_accepted_is_marked_and_whole(self):
        form = ledger_store.sent_form(stores_with([
            {'label': 'Email', 'value': 'alex@example.com', 'source': 'your details', 'outcome': 'filled'},
            {'label': CERTIFY, 'value': 'Yes', 'source': 'your consent setting', 'outcome': 'filled', 'accepted': True},
            {'label': 'I agree to the terms', 'value': 'Yes', 'source': 'your consent setting', 'outcome': 'filled'},
            {'label': 'I agree to arbitration', 'source': 'your consent setting', 'outcome': 'left'}]), URL)
        rows, how = answers_for(None, form)
        self.assertEqual(how, 'Form')
        self.assertEqual([(row['question'], row.get('accepted')) for row in rows], [('Email', None), (CERTIFY, 'sent'), ('I agree to the terms', 'filling')])

    def test_a_box_the_person_ticked_is_not_said_to_be_accepted_for_them(self):
        form = ledger_store.sent_form(stores_with([{'label': 'I agree', 'value': 'Yes', 'source': 'you', 'outcome': 'filled'}]), URL)
        self.assertNotIn('accepted', answers_for(None, form)[0][0])


if __name__ == '__main__':
    unittest.main()
