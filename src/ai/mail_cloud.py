"""Gmail on Always on (owner, 15 Dec 2026: "Yes, ON by default"; "Build it as designed (Recommended)"; spec docs/superpowers/specs/2026-12-15-always-on-gmail-design.md).

Two halves of one check, split by where the mail text may be:
- `cloud`, in the cloud run (src/hosted_run.py): reads only job mail (the Gmail check's own searches, src/ai/mail_read.py query and extra_query: never the inbox at
  large) through the site's relay (src/sources/gmail_truto.py GmailHosted), skips the ids the Mac already handled, classifies each new email with the Gmail check's own
  AI step (mail_read.classify) and reads a recruiter's pitch (opportunity.extract). It posts DECISIONS only: the email's id, sender, subject and date, its kind, company,
  role, a <=120-character summary, an interview time, a lead's fields. The text is dropped when the process ends; it is never printed, posted or kept.
- `apply`, on the Mac: the app hands over the decisions it took from the site (desktop/lib/hosted-gmail.js); each goes through the Gmail check's own per-email step
  (mail_inbox.handle with `decided`: no AI asked again), so a decision moves a job, asks in Focus or becomes a recruiter lead exactly as that email would; its id is then
  marked seen so the Mac's own check never reads it again. Last line printed: {"applied": [ids]} (JSON).

Usage:
  python -m src.ai.mail_cloud cloud --site URL      # the run token in JOBADABRA_RUN_TOKEN (src/hosted_run.py environment)
  python -m src.ai.mail_cloud apply --file FILE     # the decisions the app took, in a private file it deletes afterwards
  python -m src.ai.mail_cloud seen                  # {"seen": [...]}: the Gmail ids this Mac's check handled (ids only), for the site's copy
"""
import argparse
import json
import os
import re
import sys

from datetime import datetime, timezone

from ..sources.gmail_truto import GmailHosted, TrutoRefused, _fetch
from ..stores import open_stores
from . import linkedin_ledger, opportunity
from ..notion.ledger import REPLY
from .mail_config import DEFAULT_MODEL, OUTREACH
from .mail_read import applications, classify, extra_query, load_state, ledger_key, query, save_state
from .mail_record import _events_index

DAYS = 3                 # the cloud runs at most a few times a day: three days cover a weekend's gap with the ids the Mac handled
LIMIT = 40               # emails a run reads at most (Truto bills per call)
KEEP = ('kind', 'relevant', 'not_hiring', 'company', 'role', 'summary', 'interview_at', 'interview_zone')
LEAD_KEEP = ('is_opportunity', 'title', 'company', 'client', 'location', 'work_mode', 'salary', 'contract', 'recruiter_name', 'recruiter_company', 'in_house',
             'platform', 'job_url', 'summary')


SEEN_MAX = 3000   # the site keeps this many (jobadabra-web api/hosted-gmail.js SEEN_MAX)


def seen_ids(state):
    """The Gmail ids the Mac's check handled, newest last, at most SEEN_MAX: Gmail's own 16-hex ids only (a calendar or LinkedIn id is not Gmail's)."""
    return [i for i in state.get('seen', []) if re.fullmatch(r'[0-9a-f]{8,32}', str(i))][-SEEN_MAX:]


def decision_of(email, result, lead=None):
    """What leaves the cloud run for one email: its id, sender, subject and date, the classification's fields and a lead's; never the body. A summary <=120 characters."""
    out = {'id': email['id'], 'from': str(email.get('from') or '')[:200], 'subject': str(email.get('subject') or '')[:200], 'date': str(email.get('date') or '')[:40],
           **{key: result.get(key) for key in KEEP}}
    out['summary'] = str(out.get('summary') or '')[:120]
    if lead:
        out['lead'] = {key: lead.get(key) for key in LEAD_KEEP}
    return out


def cloud(reader, client, seen, *, model=DEFAULT_MODEL, days=DAYS, stats=None):
    """The cloud run's pass: -> decisions for the new job mail (ids not in `seen`). No store is written here: the Mac records them."""
    found = list(dict.fromkeys(reader.search(query([], days), limit=LIMIT) + reader.search(extra_query(days), limit=LIMIT // 2)))
    emails = sorted((reader.message(i) for i in found if i not in set(seen)), key=lambda m: m['date'])[:LIMIT]
    if not emails:
        return []
    results = classify(client, model, [], emails, stats)
    decisions = []
    for i, email in enumerate(emails):
        result = results.get(i)
        if not result:   # the AI's answer left it out (review on #4780): no decision, so it stays unread and the next run reads it again, never "not relevant" by default
            continue
        lead = None
        if result.get('relevant') and result.get('kind') == OUTREACH:
            from . import engine
            try:
                lead = opportunity.extract(client, model, f"Subject: {email['subject']}\n\n{email['body']}", sender=email['from'], stats=stats)
            # The AI's own failures (busy, refused, an answer that is not the schema): no decision for it, so it stays unread and the next run (or the Mac's own check)
            # reads it again. Named, not a catch-all (tests/guards/rules/test_catch_alls_only_shrink.py).
            except (*engine.transient_errors(), *engine.permanent_errors(), ValueError, KeyError, StopIteration, AttributeError, TypeError) as error:
                print(f'Gmail (cloud): a recruiter email was not read ({type(error).__name__}); left for the next read', file=sys.stderr)
                continue
        decisions.append(decision_of(email, result, lead))
    return decisions


def apply(stores, decisions, *, state_path=None, now=None, on_new=None, stats=None):
    """On the Mac: each decision through the Gmail check's own per-email step, no AI asked. A LinkedIn notification mail goes through the LinkedIn ledger first
    (src/ai/linkedin_ledger.py: one item with the direct read; a fresh one may wait for it). -> (lines, the ids done: applied or already seen; a waiting one is not done)."""
    from .mail_inbox import handle   # here: mail_inbox imports this package's modules at its own load
    path = [state_path] if state_path else []
    state = load_state(*path, ledger=ledger_key(stores))
    index = _events_index(stores)
    known = set(state['seen']) | set(index[0])
    done = [d['id'] for d in decisions if d.get('id') in known]
    fresh = {d['id']: d for d in decisions if d.get('id') and d['id'] not in known}
    emails = [{'id': d['id'], 'from': d.get('from') or '', 'subject': d.get('subject') or '', 'date': d.get('date') or datetime.now(timezone.utc).isoformat(timespec='seconds'),
               'body': '', **({'lead': d['lead']} if d.get('lead') else {})} for d in fresh.values()]
    ledger = (state_path.with_name(linkedin_ledger.LEDGER.name),) if state_path else ()
    emails = linkedin_ledger.from_gmail(emails, state, now=now, path=ledger[0] if ledger else None)
    decided = {i: {'index': i, 'application': -1, 'feedback': '', **{key: fresh[e['id']].get(key) for key in KEEP}} for i, e in enumerate(emails)}
    for i, email in enumerate(emails):
        # Review on #4780: a recruiter's pitch whose lead the cloud could not read would be marked seen and never tracked (no AI here to read it again). It is asked
        # in Focus instead ("Which job is this for?": the answer can be a new job, src/ai/reassign.py), so it is never lost.
        if decided[i].get('kind') == OUTREACH and not email.get('lead'):
            decided[i]['kind'] = REPLY
    lines, _ = handle(stores, None, DEFAULT_MODEL, applications(stores), index, state, emails, stats, False, now, [], on_new, decided=decided)
    save_state(state, *path)
    taken = set(state['seen'])
    return lines, done + [i for i in fresh if i in taken]


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest='part', required=True)
    one = sub.add_parser('cloud')
    one.add_argument('--site', required=True)
    two = sub.add_parser('apply')
    two.add_argument('--file', required=True)
    sub.add_parser('seen')
    args = parser.parse_args(argv)
    if args.part == 'seen':
        print(json.dumps({'seen': seen_ids(load_state(ledger=ledger_key(open_stores())))}))
        return 0
    if args.part == 'cloud':
        token = os.environ.get('JOBADABRA_RUN_TOKEN', '')
        site = args.site.rstrip('/')
        status, given = _fetch('GET', f'{site}/api/hosted/gmail/run', headers={'Authorization': f'Bearer {token}'})
        if status != 200 or not given.get('on'):   # 404 off, or 409 reconnect (the site deleted a damaged connection): nothing is read
            print('Gmail (cloud): off for this person')
            print(json.dumps({'decisions': 0}))
            return 0
        from . import engine
        try:
            decisions = cloud(GmailHosted(site, token), engine.client(action='mail'), given.get('seen') or [])
        except TrutoRefused as refused:
            print(f'Gmail (cloud): not read ({refused.code})')
            print(json.dumps({'decisions': 0}))
            return 0
        if decisions:
            status, _ = _fetch('POST', f'{site}/api/hosted/gmail/run', headers={'Authorization': f'Bearer {token}'}, body={'decisions': decisions})
            if status != 200:   # review on #4780: nothing was kept; said as a failure (a status only, never a mail), so the run's log does not read as done
                print(f'Gmail (cloud): {len(decisions)} decision(s) not kept (the site answered {status})', file=sys.stderr)
                print(json.dumps({'decisions': 0, 'failed': status}))
                return 1
        print(f'Gmail (cloud): {len(decisions)} new email(s) decided')
        print(json.dumps({'decisions': len(decisions)}))
        return 0
    try:
        with open(args.file, encoding='utf-8') as handle_file:
            decisions = json.load(handle_file)
    except (OSError, ValueError) as error:
        print(f'Gmail (cloud): the decisions could not be opened ({type(error).__name__})', file=sys.stderr)
        return 2
    stores = open_stores()
    stats = {}
    from ..paths import jobs_db
    from . import added
    lines, done = apply(stores, decisions if isinstance(decisions, list) else [], on_new=added.hook(stores, jobs_db(), stats), stats=stats)
    if stats.get('updates'):
        print('Updates:')
        for line in stats['updates']:
            print(line)
    print(json.dumps({'applied': done, 'lines': len(lines)}))
    return 0


if __name__ == '__main__':
    sys.exit(main())
