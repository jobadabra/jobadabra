"""A small fake Gmail IMAP server on 127.0.0.1 for the GmailImap tests (tests/unit/sources/test_gmail_imap.py): never Google, never a real mailbox.
It speaks the part of IMAP that src/sources/gmail_imap.py uses: LOGIN, LIST, EXAMINE, UID SEARCH (X-GM-RAW as a literal, X-GM-MSGID),
UID FETCH (UID, X-GM-MSGID, X-GM-LABELS, FLAGS, INTERNALDATE, BODY[]), LOGOUT; and records every command it was sent."""
import re
import socketserver
import threading

TOKEN = re.compile(rb'"((?:[^"\\]|\\.)*)"|(\S+)')


def _quoted(label):
    """An IMAP quoted string, as Gmail writes system labels and labels with spaces: "\\\\Sent", "Jobs (2026)"."""
    return '"' + label.replace('\\', '\\\\').replace('"', '\\"') + '"'


class FakeGmail:
    """messages: dicts {uid, msgid (int), raw (bytes), labels (list), flags (list), date}. match(query, message) says which ones a
    Gmail search finds (default: all). folders: (flags, name) as LIST answers them; All Mail is the one flagged \\All."""

    def __init__(self, messages=(), address='sam@example.com', password='abcdefghijklmnop', match=None, folders=None):
        self.messages, self.address, self.password = list(messages), address, password
        self.match = match or (lambda query, message: True)
        self.folders = folders or [(r'\HasNoChildren', 'INBOX'), (r'\HasNoChildren \All', '[Gmail]/Alle Nachrichten'),
                                   (r'\HasNoChildren \Sent', '[Gmail]/Gesendet')]
        self.commands, self.queries, self.selected = [], [], None
        outer = self

        class Handler(socketserver.StreamRequestHandler):
            def handle(self):
                outer._serve(self.rfile, self.wfile)

        self.server = socketserver.ThreadingTCPServer(('127.0.0.1', 0), Handler)
        self.server.daemon_threads = True
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, args=(0.05,), daemon=True).start()

    def close(self):
        self.server.shutdown()
        self.server.server_close()

    def _serve(self, rfile, wfile):
        say = lambda line: (wfile.write(line if isinstance(line, bytes) else line.encode() + b'\r\n'), wfile.flush())
        say('* OK Gimap ready for requests')
        while True:
            line = rfile.readline()
            if not line:
                return
            line = line.rstrip(b'\r\n')
            literal = re.search(rb'\{(\d+)\}$', line)
            if literal:   # the query comes as a literal: ask for it, then read it and the rest of the line
                say('+ go ahead')
                data = rfile.read(int(literal.group(1)))
                line = line[:literal.start()] + b'"' + data.replace(b'\\', b'\\\\').replace(b'"', b'\\"') + b'"' + rfile.readline().rstrip(b'\r\n')
            tag, _, rest = line.partition(b' ')
            words = [re.sub(r'\\(.)', r'\1', q.decode()) if not a else a.decode() for q, a in TOKEN.findall(rest)]
            self.commands.append(' '.join(words))
            if not self._answer(tag.decode(), words, say):
                return

    def _answer(self, tag, words, say):
        command = words[0].upper()
        if command == 'CAPABILITY':
            say('* CAPABILITY IMAP4rev1 UNSELECT IDLE NAMESPACE QUOTA ID XLIST CHILDREN X-GM-EXT-1 UIDPLUS COMPRESS=DEFLATE')
        elif command == 'LOGIN':
            if words[1:3] != [self.address, self.password]:
                say(f'{tag} NO [AUTHENTICATIONFAILED] Invalid credentials (Failure)')
                return True
        elif command == 'LIST':
            for flags, name in self.folders:
                say(f'* LIST ({flags}) "/" "{name}"')
        elif command in ('EXAMINE', 'SELECT'):
            self.selected = words[1]
            say(f'* {len(self.messages)} EXISTS')
            say(f'{tag} OK [READ-ONLY] {words[1]} selected. (Success)')
            return True
        elif command == 'UID' and words[1].upper() == 'SEARCH':
            say('* SEARCH ' + ' '.join(str(m['uid']) for m in self._search(words[2:])))
        elif command == 'UID' and words[1].upper() == 'FETCH':
            wanted = {int(u) for u in words[2].split(',')}
            for seq, message in enumerate(self.messages, 1):
                if message['uid'] in wanted:
                    say(self._fetch(seq, message, ' '.join(words[3:])))
        elif command == 'LOGOUT':
            say('* BYE LOGOUT Requested')
            say(f'{tag} OK 73 good day (Success)')
            return False
        else:
            say(f'{tag} BAD Unknown command')
            return True
        say(f'{tag} OK Success')
        return True

    def _search(self, criteria):
        if self.selected is None:
            return []
        upper = [c.upper() for c in criteria]
        if 'X-GM-MSGID' in upper:
            wanted = int(criteria[upper.index('X-GM-MSGID') + 1])
            return [m for m in self.messages if m['msgid'] == wanted]
        query = criteria[upper.index('X-GM-RAW') + 1]
        self.queries.append(query)
        return [m for m in self.messages if self.match(query, m)]

    def _fetch(self, seq, message, items):
        labels = ' '.join(_quoted(label) if re.search(r'[\s()"\\]', label) else label for label in message.get('labels', []))
        head = (f'* {seq} FETCH (UID {message["uid"]} X-GM-MSGID {message["msgid"]} X-GM-LABELS ({labels}) '
                f'FLAGS ({" ".join(message.get("flags", []))}) INTERNALDATE "{message.get("date", "08-Dec-2026 09:00:00 +0000")}"')
        if 'BODY' not in items.upper():
            return head + ')'
        partial = re.search(r'<0\.(\d+)>', items)
        raw = message['raw'][:int(partial.group(1))] if partial else message['raw']
        return (head + f' BODY[]{"<0>" if partial else ""} {{{len(raw)}}}\r\n').encode() + raw + b')\r\n'
