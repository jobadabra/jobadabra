"""Requests to our site over connections that stay open: `Line.open(request, timeout)` answers as urllib's opener does (site_http.py).

Why (2 Jan 2027, the owner's move): a new connection for every request, hundreds of them in one comparing round.
A connection the server closed while it was idle is asked again once on a new one: every step has its id (site_http.py), so one asked twice is done once.
A request marked `once` (a write over a version the caller names, whose second asking the site would refuse) goes by the opener, on a connection of its own, and is never asked again.
Behind a proxy the opener is used as before. No redirect is followed. Guard: tests/unit/stores/test_store_move_speed.py.
"""
import http.client
import io
import select
import threading
import urllib.error
import urllib.parse
import urllib.request

# what an idle connection the server closed looks like; a line that hangs is not among them
CLOSED = (http.client.RemoteDisconnected, http.client.CannotSendRequest, BrokenPipeError, ConnectionResetError, ConnectionAbortedError)


class Line:
    def __init__(self, opener):
        self.opener, self.idle, self.lock = opener, [], threading.Lock()

    def open(self, request, timeout=None):
        parts = urllib.parse.urlsplit(request.full_url)
        if getattr(request, 'once', False) or (urllib.request.getproxies().get(parts.scheme) and not urllib.request.proxy_bypass(parts.hostname)):
            return self.opener.open(request, timeout=timeout)
        while True:
            connection, used = self._take(parts, timeout)
            try:
                connection.request(request.get_method(), parts.path or '/', body=request.data, headers=dict(request.header_items()))
                answer = connection.getresponse()
                body = answer.read()
            except (OSError, http.client.HTTPException) as error:
                connection.close()
                if used and isinstance(error, CLOSED):
                    continue
                if isinstance(error, (TimeoutError, ConnectionError, http.client.HTTPException)):
                    raise
                raise urllib.error.URLError(error) from error
            except BaseException:
                connection.close()
                raise
            with self.lock:
                self.idle.append((parts.netloc, connection))
            if answer.status >= 300:
                raise urllib.error.HTTPError(request.full_url, answer.status, answer.reason, answer.headers, io.BytesIO(body))
            return io.BytesIO(body)

    def _take(self, parts, timeout):
        """-> (a connection, whether it already carried a request)."""
        with self.lock:
            while self.idle:
                netloc, connection = self.idle.pop()
                # readable before anything was asked: the other end closed it (or sent what nobody asked for)
                if netloc == parts.netloc and connection.sock and not select.select([connection.sock], [], [], 0)[0]:
                    connection.sock.settimeout(timeout)
                    return connection, True
                connection.close()
        kind = http.client.HTTPSConnection if parts.scheme == 'https' else http.client.HTTPConnection
        return kind(parts.netloc, timeout=timeout), False
