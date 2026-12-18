"""LinkedIn messages read directly -> the Gmail check's own classification and records (owner, 15 Dec 2026: "let's not rely on gmail. Let's
read it directly from linkedin"). desktop/lib/linkedin-messages.js reads LinkedIn messaging read-only in the app's hidden browser and writes
the conversations that changed to a private file; this reads that file, keeps each message from someone else that neither this read nor the
Gmail check has had (src/ai/linkedin_ledger.py), and gives one item per conversation, with the whole text, to src/ai/mail_inbox.py handle():
a recruiter's pitch becomes the same "Recruiter outreach" lead, Focus to-do and daily item as its notification mail would, linked to the
conversation. The first read only notes what is there (the past is the Gmail check's).
Privacy: a message's text is only in the AI request and the job's own message section; it is never printed (lines name the job and a summary).

Usage: python -m src.ai.linkedin_messages --items FILE [--send] [--dry-run]
Last line printed: {"handled": n, "pending": n, "items": n} (JSON), which the app reads.
"""
import argparse
from datetime import datetime, timedelta, timezone
import hashlib
import json
import sys

from .. import notification_cards as cards, telegram
from ..stores import open_stores
from . import linkedin_ledger as ledgers
from .mail_config import DEFAULT_MODEL
from .mail_inbox import handle
from .mail_lines import blocks
from .mail_read import applications
from .mail_record import _events_index
from .mail_sent import review_rejections

MAX_TEXT = 6000   # the classifier reads 3000 characters of an item; the lead keeps more


def key_of(thread, message_id):
    """A message's id in the ledger and its event's Source ID part: short, and never the message itself."""
    return hashlib.sha256(f'{thread}\0{message_id}'.encode()).hexdigest()[:16]


def items_of(payload, ledger):
    """[(item, keys)]: one item per conversation with new messages from someone else; `keys` are the messages it carries.
    Messages the Gmail check already turned into an item are dropped here, their keys returned in `taken`. -> (items, taken keys)."""
    read_at = ledgers.when(payload.get('readAt')) or datetime.now(timezone.utc)
    since = ledgers.when(payload.get('since')) or read_at - timedelta(seconds=ledgers.FRESH_S)
    seen, items, taken = set(ledger['seen']), [], []
    for conversation in payload.get('conversations') or []:
        thread, name = str(conversation.get('thread') or ''), str(conversation.get('name') or '').strip()
        new, keys = [], []
        if not thread:
            continue
        for message in conversation.get('messages') or []:
            text = str(message.get('text') or '').strip()
            key = key_of(thread, message.get('id'))
            if message.get('mine') or not text or key in seen:
                continue
            sender = ledgers.name_key(message.get('from') or name)
            if ledgers.take_gmail_match(ledger['items'], sender, thread, since - timedelta(seconds=ledgers.SLACK_S),
                                       read_at + timedelta(seconds=ledgers.SLACK_S), text):
                taken.append(key)
            else:
                new.append(message)
                keys.append(key)
        if not new:
            continue
        sender = ledgers.name_key(new[-1].get('from') or name)
        who = str(new[-1].get('from') or name or 'Someone').strip()
        body = '\n\n'.join(str(m['text']).strip() for m in new)[:MAX_TEXT]
        items.append(({'id': f'li:{thread}:{keys[-1]}', 'from': f'{who} (LinkedIn message) <linkedin.com/messaging>', 'subject': f'LinkedIn message from {who}',
                       'date': read_at.isoformat(timespec='seconds'), 'body': body, 'source': 'LinkedIn', 'link': str(conversation.get('url') or ''),
                       'sender': sender, 'thread': thread}, keys))
    return items, taken


def run(stores, payload, *, client=None, model=DEFAULT_MODEL, stats=None, dry_run=False, now=None, on_new=None, ledger_path=None):
    """-> (lines for the messages, {'handled', 'pending', 'items'}). The ledger moves only for messages handled."""
    ledger = ledgers.load(ledger_path)
    read_at = ledgers.when(payload.get('readAt')) or datetime.now(timezone.utc)
    if payload.get('baseline'):
        keys = [key_of(c.get('thread'), m.get('id')) for c in payload.get('conversations') or [] for m in c.get('messages') or []]
        if not dry_run:
            ledger['seen'] += keys
            ledger['ok_at'] = read_at.isoformat(timespec='seconds')
            ledgers.save(ledger, ledger_path)
        print(f'LinkedIn messages: first read, {len(payload.get("conversations") or [])} conversation(s) noted; new messages are read from now on')
        return [], {'handled': 0, 'pending': 0, 'items': 0}
    pairs, taken = items_of(payload, ledger)
    if taken:
        print(f'LinkedIn messages: {len(taken)} already read from Gmail')
    lines, handled, pending = [], 0, 0
    if pairs:
        if client is None:
            from . import engine
            client = engine.client(action='mail')
        apps, index, state, rejected = applications(stores), _events_index(stores), {'seen': []}, []
        lines, _ = handle(stores, client, model, apps, index, state, [item for item, _ in pairs], stats, dry_run, now, rejected, None if dry_run else on_new)
        done = set(state['seen'])
        for item, keys in pairs:
            if item['id'] in done:
                handled += 1
                ledger['seen'] += keys
                ledger['items'].append({'via': 'linkedin', 'sender': item['sender'], 'thread': item['thread'], 'at': item['date']})
            else:
                pending += 1   # not read (the AI limit): the next read takes it again
        if not dry_run:
            lines += review_rejections(stores, client, rejected, stats)
    if not dry_run:
        ledger['seen'] += taken
        ledger['ok_at'] = read_at.isoformat(timespec='seconds')
        ledgers.save(ledger, ledger_path)
    print(f'LinkedIn messages: {len(pairs)} conversation(s) with new messages, {len(lines)} update(s)')
    return lines, {'handled': handled, 'pending': pending, 'items': len(pairs)}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--items', required=True, help='the JSON file the app wrote (it deletes it afterwards)')
    parser.add_argument('--send', action='store_true', help='the updates go out like the Gmail check\'s (the daily message, or Telegram)')
    parser.add_argument('--dry-run', action='store_true')
    args = parser.parse_args(argv)
    try:
        with open(args.items, encoding='utf-8') as handle_file:
            payload = json.load(handle_file)
    except (OSError, ValueError) as error:
        print(f'LinkedIn messages: the read could not be opened ({type(error).__name__})', file=sys.stderr)
        return 2
    stores = open_stores()
    stats = {}
    from ..paths import jobs_db
    from . import added
    lines, counts = run(stores, payload, stats=stats, dry_run=args.dry_run, on_new=added.hook(stores, jobs_db(), stats))
    from ..features import disabled
    if args.send and lines and not disabled('telegram'):
        token, chat_id = telegram.credentials()
        text = cards.card(cards.words('mail.title'), cards.words('mail.updates', count=len(lines)), blocks(lines), emoji='💬')
        telegram.deliver(text, token, chat_id, kind='mail', **cards.delivery(text))   # kind mail: held for the app's daily message (src/notify.py IN_DAILY)
    if stats.get('updates') and not args.dry_run:   # one short line each, for the app's activity panel (as the Gmail check prints them)
        print('Updates:')
        for line in stats['updates']:
            print(line)
    print(json.dumps(counts))
    return 0


if __name__ == '__main__':
    sys.exit(main())
