"""The site facts an install shares have the shape the pool takes, so a share never turns the person's run into one "with warnings" (Sentry APP-5H)."""
import unittest

from src import site_facts_gate, warning_lines


class SiteFactsGate(unittest.TestCase):
    def test_what_the_pool_refuses_is_not_sent(self):
        board = {'host': 'jobs.test', 'kind': 'board', 'url': 'https://www.jobs.test/s?q={role}&l={place}', 'board': {'countries': ['ch']}}
        good = [{'host': 'a.test', 'kind': 'jobpage', 'url': 'https://a.test/jobs'}, {'host': 'a.test', 'kind': 'browser'}, board,
                {'host': 'a.test', 'kind': 'route', 'route': 'api'}, {'host': 'a.test', 'kind': 'browser_read', 'read': {'outcome': 'opened'}}]
        bad = [{'host': 'localhost', 'kind': 'route', 'route': 'api'}, {'host': 'B.test', 'kind': 'route', 'route': 'api'},
               {'host': 'b.xn--p1ai', 'kind': 'route', 'route': 'api'}, {'host': 'b.test', 'kind': 'jobpage', 'url': 'https://b.test/a b'},
               {'host': 'b.test', 'kind': 'jobpage'}, {**board, 'host': 'other.test'}, {**board, 'host': 'b.test', 'url': 'https://b.test/{role}?' + 'x' * 200},
               {'host': 'b.test', 'kind': 'board', 'url': 'https://b.test/{what}/{role}', 'board': {'countries': ['ch']}},
               {'host': 'b.test', 'kind': 'board', 'url': 'https://b.test/{role}', 'board': {'countries': []}}, {'host': 'b.test', 'kind': 'new'}]
        self.assertEqual(site_facts_gate.shareable(good + bad + good[:1]), good)

    def test_a_refused_fact_is_never_the_persons_warning(self):
        import contextlib
        import io
        import pathlib
        import tempfile
        from src import contribute
        said = io.StringIO()
        with tempfile.TemporaryDirectory() as folder, contextlib.redirect_stdout(said):
            self.assertTrue(contribute.send({'feeds': []}, url='https://pool.test', post=lambda _: (200, '{"ok": true, "dropped": {"sites": 1}}'), stamp=pathlib.Path(folder) / 's.json'))
        line = said.getvalue().strip()
        self.assertIn('dropped 1 sites', line)
        self.assertIsNone(warning_lines.WARNING.search(line))


if __name__ == '__main__':
    unittest.main()
