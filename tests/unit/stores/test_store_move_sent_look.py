"""Guard: data. An application Notion holds as sent is sent on the account after a move, so it is never sent again (src/stores/move_sent.py). Made-up data."""
import unittest

from src.stores import memory, move_sent


def job(number, **more):
    return {'url': f'https://jobs.example.com/{number}', 'title': f'Job {number}', **more}


class SentLookTests(unittest.TestCase):
    def setUp(self):
        self.notion, self.account = memory.open_store({}).applications, memory.open_store({}).applications

    def held(self, number):
        row = self.account.get(job(number)['url'])
        return row and (row['stage'], row['applied_on'] or '')

    def test_what_notion_says_was_sent_comes_over_once(self):
        self.notion.create(job(1, applied_on='2027-01-02'), 'Applied')
        self.account.create(job(1), 'Saved')
        self.notion.create(job(2), 'Interview scheduled')
        self.account.create(job(2), 'Dismissed')
        self.notion.create(job(3, applied_on='2027-01-01'), 'Applied')   # not on the account at all
        self.notion.create(job(4), 'Saved')
        self.assertEqual(move_sent.bring(self.notion, self.account), {'brought': 3})
        self.assertEqual([self.held(n) for n in (1, 2, 3, 4)],
                         [('Applied', '2027-01-02'), ('Interview scheduled', ''), ('Applied', '2027-01-01'), None])
        self.assertEqual(move_sent.bring(self.notion, self.account), {'brought': 0})

    def test_nothing_goes_back(self):
        self.notion.create(job(1), 'Saved')
        self.account.create(job(1), 'Applied')
        self.notion.create(job(2, applied_on='2027-01-02'), 'Applied')
        self.account.create(job(2), 'Rejected')
        self.assertEqual(move_sent.bring(self.notion, self.account), {'brought': 1})
        self.assertEqual([self.held(1), self.held(2)], [('Applied', ''), ('Rejected', '2027-01-02')])

    def test_one_job_that_cannot_be_written_does_not_keep_the_others(self):
        for number in (1, 2):
            self.notion.create(job(number), 'Applied')
            self.account.create(job(number), 'Saved')
        update, first = self.account.update, self.account.get(job(1)['url'])['id']

        def refuses(row_id, fields):
            if row_id == first:
                raise RuntimeError('refused')
            return update(row_id, fields)
        self.account.update = refuses
        self.assertEqual(move_sent.bring(self.notion, self.account), {'brought': 1, 'failed': 1})
        self.assertEqual(self.held(2), ('Applied', ''))


if __name__ == '__main__':
    unittest.main()
