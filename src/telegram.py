"""Sending Telegram messages; the bot token comes from the environment or the macOS Keychain."""
import html
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

from . import notify, secret_store


def credentials():
    """(token, chat) to send with. (None, None) when the person chose e-mail instead of (or without) Telegram: send() then only e-mails (src/notify.py)."""
    token, chat_id = os.getenv('TELEGRAM_BOT_TOKEN') or keychain_token(), os.getenv('TELEGRAM_CHAT_ID')
    if notify.wants_email() and not (notify.wants_telegram() and token and chat_id):
        return None, None
    if not token or not chat_id:
        raise SystemExit('--send requires TELEGRAM_CHAT_ID and either TELEGRAM_BOT_TOKEN or the local Keychain entry')
    return token, chat_id


# Without Telegram, a message goes to whoever ran us: the desktop app reads the text between these markers
# from the output and shows it (Actions page, Recent activity). reply_markup (buttons) has no meaning there.
APP_MESSAGE = ('<<<message', 'message>>>')


TELEGRAM_TAG = re.compile(r'</?(?:b|strong|i|em|u|ins|s|strike|del|code|pre|blockquote|tg-spoiler|span)(?:\s[^>]*)?>', re.I)
LINK = re.compile(r'<a\s[^>]*href="([^"]*)"[^>]*>(.*?)</a>', re.I | re.S)


def plain(text):
    """A Telegram HTML message as readable text (the terminal, logs): Telegram's tags removed, a link as
    "text (url)", entities such as &#x27; turned back into characters. Same rules as the app's readable()."""
    text = LINK.sub(lambda m: f'{m[2]} ({m[1]})' if m[2] and m[2] != m[1] else m[1], str(text or ''))
    return html.unescape(TELEGRAM_TAG.sub('', text))


# Every message this run produced (sent or shown in the app), for its ⏱️ Search runs page (cron_runs.log_run).
MESSAGES = []


def to_app(text, reply_markup=None):
    MESSAGES.append(text)
    print(f'{APP_MESSAGE[0]}\n{plain(text)}\n{APP_MESSAGE[1]}')


def api_base():
    """Telegram's Bot API, or the end-to-end tests' fake (desktop/e2e/lib/telegram-fake.mjs): only in a test run."""
    override = os.environ.get('JOBADABRA_E2E_TELEGRAM_BASE_URL', '')
    return override.rstrip('/') if os.environ.get('JOBADABRA_E2E') and override else 'https://api.telegram.org'


def send(text, token, chat_id, reply_markup=None, urgent=False, kind='activity', *, mail='', email=None, display_text=None, display_reply_markup=None):
    """Deliver a message by the chosen channels: Telegram (when there is a token) and/or e-mail (kind 'matches' = the run's one new-matches e-mail, 'weekly' = the weekly report, 'activity' = the digest, urgent = at once; src/notify.py)."""
    MESSAGES.append(text)
    # Why (7 Nov 2026, end-user language design): only an explicit producer projection localizes delivery; stored messages and unprojected operational calls stay canonical.
    outbound_text = text if display_text is None else display_text
    outbound_markup = reply_markup if display_reply_markup is None else display_reply_markup
    # email: (text, presses), the message's own e-mail form with its Done / Dismiss buttons (src/focus_cards.py mail_presses).
    notify.queue(email[0] if email else outbound_text, outbound_markup, urgent, kind, **({'mail': mail} if mail else {}), **({'presses': email[1]} if email else {}))   # mail: the person's switch for this urgent message (src/notify.py ROW_OF); named only when set, so every other caller keeps its call shape
    if not (token and chat_id) or not notify.wants_telegram() or (kind in notify.IN_DAILY and not urgent and notify.daily('telegram')):
        return {'ok': True, 'channel': 'email'}
    endpoint = f"{api_base()}/bot{token}/sendMessage"
    fields = {'chat_id': chat_id, 'text': outbound_text, 'parse_mode': 'HTML', 'disable_web_page_preview': 'true'}
    if outbound_markup:
        fields['reply_markup'] = json.dumps(outbound_markup)
    body = urllib.parse.urlencode(fields).encode()
    request = urllib.request.Request(endpoint, data=body, method='POST')
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            payload = json.load(response)
    except urllib.error.HTTPError as error:   # Telegram's refusals (403 blocked bot, 400 bad chat or HTML, 401 bad token) come as HTTP errors
        log_sent(outbound_text, f'failed: {_refusal(error)}')
        raise
    except Exception as error:  # noqa: BLE001  (logged, then raised as before: deliver() and the digest decide what the person is told)
        log_sent(outbound_text, f'failed: {type(error).__name__}')
        raise
    log_sent(outbound_text, 'ok' if payload.get('ok') else f"failed: {payload.get('description', '')}")
    if not payload.get('ok'):
        raise RuntimeError(payload.get('description', 'Telegram API rejected the message'))
    return payload


def _refusal(error):
    """Telegram's own reason for an HTTP refusal (the "description" of its JSON body), else "HTTP <code>"; failure_words() reads
    only the code, so reading the body here takes nothing from it."""
    try:
        return json.loads(error.read() or b'{}').get('description') or f'HTTP {error.code}'
    except (OSError, ValueError, AttributeError):
        return f'HTTP {getattr(error, "code", "?")}'


def log_sent(text, outcome, method='sendMessage'):
    """One line per message sent to Telegram in the app's telegram-sent.log (desktop/lib/sent-log.js has the format), when the app gave
    its path (JOBADABRA_SENT_LOG). Appends only: the app rolls the file by day and caps it (desktop/lib/log-days.js).
    Why (owner, 2 Dec 2026): \"do we have a way to see all the notifications sent?\" The Telegram chat was the only record."""
    target = os.getenv('JOBADABRA_SENT_LOG')
    if not target:
        return
    flat = re.sub(r'<[^>]+>', '', re.sub(r'<br\s*/?>', '\n', str(text or '')))
    flat = re.sub(r'\s*\n\s*', ' ⏎ ', flat).replace('\t', ' ').replace('\r', ' ').strip()
    flat = flat if len(flat) <= 2000 else flat[:2000] + '…'
    stamp = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.%f')[:-3] + 'Z'
    try:
        with open(target, 'a', encoding='utf-8') as handle:
            handle.write('\t'.join([stamp, 'engine', method, str(outcome).replace('\t', ' ').replace('\n', ' '), flat]) + '\n')
    except OSError:
        pass


def deliver(text, token, chat_id, *args, **kwargs):
    """send() for every site that has no use for the refusal itself: a blocked bot, a bad token, a Telegram error or no network
    is ONE plain line in the run's log (failure_words), never a traceback or the person's paths, and the run goes on.
    Returns Telegram's answer, or None when it was not delivered (a caller that records "sent" asks `is not None`).
    Why (1 Nov 2026, #2908): a46307b guarded only the daily search's send; the employer finder and ten more sites crashed with a traceback on any refusal."""
    try:
        return send(text, token, chat_id, *args, **kwargs)
    except Exception as error:  # noqa: BLE001  (urllib's HTTPError/URLError, a timeout, Telegram's "not ok" RuntimeError)
        print(f'Warning: {failure_words(error, subject="message", retry=False)}', flush=True)
        return None


def failure_words(error, subject='digest', retry=True):
    """What to tell the person when Telegram did not take a message: one plain sentence, never Telegram's own JSON or the error class.
    subject: what was being sent; retry: whether it is listed again next time (true only for the digest)."""
    again = ' It is listed again next time.' if retry else ''
    code = getattr(error, 'code', None)
    if code in (401, 404):
        return f'Telegram refused the {subject}: the bot token is not valid. Connect Telegram again in Settings.'
    if code == 403:
        return f'Telegram refused the {subject}: the bot was blocked or removed from the chat. Start the bot again in Telegram, or connect it again in Settings.'
    if code == 429:
        return f'Telegram is limiting the bot for a moment, so the {subject} was not sent.{again}'
    if code:
        return f'Telegram did not accept the {subject} (error {code}).{again}'
    if isinstance(error, RuntimeError):   # Telegram answered 200 with ok: false (send raises it)
        return f'Telegram did not accept the {subject}.{again}'
    return f'Telegram could not be reached, so the {subject} was not sent.{again}'


def keychain_token():
    """Read the optional local macOS Keychain token without printing it."""
    # sys.platform, not os.uname(): Windows has no os.uname, so `focus remind --send` crashed on every Windows run (found in the Windows e2e log, 3 Oct 2026)
    if sys.platform != 'darwin' or os.getenv('JOBADABRA_E2E'):  # the end-to-end journey never reaches the owner's real bot
        return None
    try:
        return secret_store.get('jobadabra.telegram.bot-token') or None   # also finds the item an older install made under the pre-rename name
    except OSError:
        return None
