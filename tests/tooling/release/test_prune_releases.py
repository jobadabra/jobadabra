"""Keep the newest published builds when several release tags share a commit date."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[3]


class PruneReleasesTests(unittest.TestCase):
    def prune(self, releases, keep=3, approved=()):
        """Run the real pruning script against a local gh stand-in; never contact GitHub."""
        with tempfile.TemporaryDirectory() as folder:
            tmp = Path(folder)
            (tmp / 'releases.json').write_text(json.dumps(releases))
            (tmp / 'approved.json').write_text(json.dumps([
                {'tag_name': tag, 'prerelease': True, 'draft': False,
                 'body': 'Beta-approved: unit suites passed'} for tag in approved]))
            binary = tmp / 'gh'
            binary.write_text(f'#!{sys.executable}\n' + '''import json, os, pathlib, sys
root = pathlib.Path(os.environ['PRUNE_FIXTURE'])
args = sys.argv[1:]
if args[:2] == ['release', 'list']:
    fields = args[args.index('--json') + 1].split(',')
    print(json.dumps([{k: v for k, v in row.items() if k in fields}
                      for row in json.loads((root / 'releases.json').read_text())]))
elif args[0] == 'api':
    print((root / 'approved.json').read_text())
elif args[:2] == ['release', 'delete']:
    with (root / 'deleted.txt').open('a') as out:
        out.write(args[2] + '\\n')
else:
    raise SystemExit('unexpected gh call: ' + repr(args))
''')
            binary.chmod(0o755)
            done = subprocess.run(['bash', str(ROOT / 'tools/prune-releases.sh'), str(keep)],
                                  env={**os.environ, 'PATH': f'{tmp}{os.pathsep}{os.environ["PATH"]}',
                                       'PRUNE_FIXTURE': str(tmp), 'JOBADABRA_NO_DOTENV': '1'},
                                  text=True, capture_output=True, timeout=10)
            self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
            deleted = tmp / 'deleted.txt'
            return deleted.read_text().splitlines() if deleted.exists() else []

    def test_builds_from_one_commit_keep_the_three_latest_publications(self):
        # Guard: release verdict. Run 44978660026 pruned its own build before its failed jobs were retried.
        releases = [{'tagName': f'desktop-v0.9.{number}', 'isPrerelease': True,
                     'isDraft': False, 'isLatest': False, 'createdAt': '2026-11-14T12:00:00Z',
                     'publishedAt': f'2026-11-{number - 13:02d}T03:06:00Z'}
                    for number in (35, 34, 33, 32)]
        self.assertEqual(self.prune(releases), ['desktop-v0.9.32'])

    def test_empty_and_short_lists_delete_nothing(self):
        self.assertEqual(self.prune([]), [])
        self.assertEqual(self.prune([{'tagName': 'desktop-v0.9.35', 'isPrerelease': True,
                                     'isDraft': False, 'isLatest': False,
                                     'createdAt': '2026-11-14T12:00:00Z',
                                     'publishedAt': '2026-11-22T03:06:00Z'}]), [])

    def test_drafts_stable_other_assets_and_latest_approved_beta_stay(self):
        releases = [{'tagName': tag, 'isPrerelease': pre, 'isDraft': draft, 'isLatest': False,
                     'createdAt': '2020-01-01T00:00:00Z', 'publishedAt': '2020-01-01T01:00:00Z'}
                    for tag, pre, draft in [('desktop-v0.9.35', True, True),
                                            ('desktop-v0.9.34', False, False),
                                            ('pr-assets-example', True, False),
                                            ('desktop-v0.9.32', True, False)]]
        self.assertEqual(self.prune(releases, keep=0, approved=['desktop-v0.9.32']), [])
