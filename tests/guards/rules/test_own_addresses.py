"""Guard: safety — without it a text can send a person to a web address that is not ours, where a stranger could offer their own download of the app.

Why (1 Jan 2027): the engine told people to install the latest Jobadabra from the .com address, which was never ours and was free to register."""
import re
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
# The domains we own. A new one is added here only when it is registered to us.
OURS = {'jobadabra.top', 'jobpilotto.top'}
TLDS = 'com|app|io|net|org|dev|ch|eu|co|ai|info|xyz|me|jobs|de|fr|it|es|pt|nl|uk|us|sg|in|top|site|online'
# Our name (old or new) followed by a domain ending, and nothing that would make it a longer name: `jobadabra.google.client-id` is a Keychain service.
ADDRESS = re.compile(rf'(?<![\w])(job-?adabra|job-?pilott?o)\.({TLDS})(?![\w-])(?!\.[a-z])', re.I)
# Not addresses: the Mac bundle's file name, and reverse-DNS ids (com.jobadabra.app).
NOT_ADDRESS = re.compile(r'Jobadabra\.app|Job ?Pilotto\.app|(?:com|ch|top|io)\.(?:jobadabra|jobpilotto)\.\w+')


def foreign(text):
    return [m[0] for m in ADDRESS.finditer(NOT_ADDRESS.sub(' ', text)) if m[0].lower() not in OURS]


class OwnAddresses(unittest.TestCase):
    def test_no_text_names_an_address_we_do_not_own(self):
        files = subprocess.run(['git', 'ls-files', '-z'], cwd=ROOT, capture_output=True, text=True, check=True).stdout.split('\0')
        hits = []
        for name in filter(None, files):
            path = ROOT / name
            if path == Path(__file__).resolve():
                continue
            try:
                text = path.read_text(encoding='utf-8')
            except (OSError, UnicodeDecodeError):
                continue   # a picture or another binary file
            hits += [f'{name}:{n}: {found}' for n, line in enumerate(text.split('\n'), 1) for found in foreign(line)]
        self.assertEqual(hits, [], 'not a domain of ours; use https://www.jobadabra.top')

    def test_the_guard_sees_an_address_and_leaves_ids_and_file_names(self):
        self.assertEqual(foreign('from jobadabra.com, then'), ['jobadabra.com'])
        self.assertEqual(foreign('https://www.JobAdabra.io/x'), ['JobAdabra.io'])
        self.assertEqual(foreign('www.jobadabra.top/open Applications/Jobadabra.app com.jobadabra.app jobadabra.google.client-id jobadabra.sqlite'), [])


if __name__ == '__main__':
    unittest.main()
