# Search reporting phases: scheduled maintenance, digest delivery and saved run summaries.
import json
import os
import sys
from datetime import timezone
from . import digest, doctor, features, ledger_store, notify, store, telegram, notification_language, notification_cards as cards
from . import notion_outage
from .press import stage_times
from .ai import budget, insights, interviews
from .notion import funnel
from .daily_helpers import digest_note


# Maintain scheduled applications and the Notion-only funnel.
def scheduled_updates(args, stores, run, open_urls, datetime):
    stage_times.mark('matches saved', with_load=True)
    if args.mode == 'scheduled':
        # Application ledger (src/ledger_store.py, any store): log Stage edits, and mark silent applications No response.
        try:
            print(ledger_store.sync(stores))
        except Exception as error:
            reason = notion_outage.said(error) if stores.name == 'notion' and notion_outage.is_unreachable(error) else f'{type(error).__name__}: {error}'
            print(f'Warning: ledger sync skipped: {reason}')
            run['warnings'].append(f'ledger sync skipped: {reason}')
        # Saved / Kit ready jobs whose posting was taken down (their board confirms it) → Closed, named in the report.
        try:
            summary, run['gone_titles'] = ledger_store.close_gone(stores)
            print(summary)
        except Exception as error:
            reason = notion_outage.said(error) if stores.name == 'notion' and notion_outage.is_unreachable(error) else f'{type(error).__name__}: {error}'
            print(f'Warning: taken-down check skipped: {reason}')
            run['warnings'].append(f'taken-down check skipped: {reason}')
        # A recorded interview whose application still says Interview scheduled (saved before the app moved it on).
        try:
            print(interviews.sweep(stores=stores))
        except Exception as error:
            reason = notion_outage.said(error) if stores.name == 'notion' and notion_outage.is_unreachable(error) else type(error).__name__
            print(f'Warning: interview sweep skipped: {reason}')
            run['warnings'].append(f'interview sweep skipped: {reason}')
    if args.mode == 'scheduled' and stores.name == 'notion' and not features.disabled('notion'):
        # 🎯 Pipeline page: conversion between funnel steps and the step to improve (no AI). Notion only: the notion adapter writes it.
        try:
            funnel.write(stores, funnel.funnel(funnel.reached(stores)),
                         datetime.now(timezone.utc).strftime('%d %b %H:%M UTC'))
        except Exception as error:
            reason = notion_outage.said(error) if stores.name == 'notion' and notion_outage.is_unreachable(error) else f'{type(error).__name__}: {error}'
            print(f'Warning: funnel update skipped: {reason}')
            run['warnings'].append(f'funnel update skipped: {reason}')


# Write report files, preview or send the digest, and save the run.
def finish_search(args, stores, run, spend, report, imported, messages, new_count, keyboards, shown_ids, seed, reports, datetime, save_run, log_crawl):
    text = '\n\n'.join(messages)
    reports.mkdir(parents=True, exist_ok=True)
    (reports / 'daily-latest.txt').write_text(text + '\n', encoding='utf-8')
    (reports / 'daily-latest.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    if sys.stdout.isatty():  # the Telegram HTML is a preview for a terminal; the app's log gets a summary line
        print(text)
    if not args.send:
        if not sys.stdout.isatty():
            telegram.to_app(text)  # the desktop app shows the list itself
        print('\n' + digest_note(len(shown_ids), new_count, terminal=sys.stdout.isatty()))
        if args.mode in ('scheduled', 'run', 'today'):
            save_run(run)  # the desktop app's activity bar shows its counts
            if args.log_run:
                log_crawl(stores, run)
        if args.mode == 'scheduled':
            notion_outage.record(stores.name == 'notion' and notion_outage.seen())
        return 0
    token, chat_id = telegram.credentials()
    deliver_digest(args, run, imported, messages, new_count, keyboards, shown_ids, seed, token, chat_id)
    after_delivery(args, stores, run, spend, token, chat_id, datetime)
    if args.mode in ('scheduled', 'run', 'today'):
        save_run(run)
        log_crawl(stores, run)  # sending runs; a terminal preview (no --send) isn't logged unless --log-run
    if args.mode == 'scheduled':
        notion_outage.record(stores.name == 'notion' and notion_outage.seen(), sender=lambda message: telegram.deliver(
            message, token, chat_id, **cards.delivery(message)))
    return 0


# Record delivery success and mark shown jobs only after successful delivery.
def deliver_digest(args, run, imported, messages, new_count, keyboards, shown_ids, seed, token, chat_id):
    if args.mode == 'scheduled' and not new_count:
        print('\nNo new jobs since the last run; nothing sent.')
        run['telegram'] = 'nothing new; not sent'
    else:
        refused = send_messages(messages, keyboards, token, chat_id)
        if refused:
            # The jobs are imported and saved; only the delivery failed. Not marked as shown, so the next digest lists them again.
            print(f'Warning: {refused}')
            run['telegram'] = 'not sent: the e-mail was refused' if not token else 'not sent: Telegram refused it'
        else:
            # Why (2 Dec 2026, owner): a queue's Next pages need stable shown state and no duplicate job across its pages.
            if args.mode != 'more' or getattr(args, 'queue_digest_scope', False):
                # Ordinary '➕ Next' pages leave rotation alone; queue-scoped pages mark each delivered slice.
                with store.connect(args.db) as db:
                    digest.mark_shown(db, shown_ids, seed)
            if args.mode == 'more' and getattr(args, 'queue_digest_scope', False) and not _has_next(keyboards):
                with store.connect(args.db) as db:
                    digest.clear_page_scope(db, seed)
            print(f"\nSent {len(messages)} {'Telegram message(s)' if token else 'message(s) by e-mail'}; imported {len(imported)} jobs.")
            run['telegram'] = f'sent {len(messages)} message(s), {new_count} new'


def _has_next(keyboards):
    return any(str(button.get('callback_data') or '').startswith('more:')
               for keyboard in keyboards for row in (keyboard or {}).get('inline_keyboard', []) for button in row)


# Send messages and flush email, returning the original refusal words.
def send_messages(messages, keyboards, token, chat_id):
    locale = notification_language.language()
    refused = None
    for message, keyboard in zip(messages, keyboards):
        try:
            display = digest.notification_projection(message, keyboard, locale)
            telegram.send(message, token, chat_id, keyboard, kind='matches', display_text=display[0], display_reply_markup=display[1])
        except Exception as error:  # a blocked bot, a removed chat, no network: the run says so in words, it does not crash
            refused = telegram.failure_words(error)
            break
    if not refused and notify.wants_email() and not notify.flush('matches') and not token:   # the digest's e-mail goes now, so a failure keeps the jobs unshown like a refused Telegram message
        refused = notify.failure_words()
    return refused


# Run the existing budget, health and insight steps after delivery.
def after_delivery(args, stores, run, spend, token, chat_id, datetime):
    if spend and not run.get('telegram', '').startswith('not sent'):
        with store.connect(args.db) as db:
            budget.alert_once(db, spend, lambda text: telegram.deliver(text, token, chat_id, **cards.delivery(text)) is not None)
    if args.mode == 'scheduled' and datetime.now(timezone.utc).hour == doctor.HEALTH_HOUR_UTC:
        # Once a day: one Telegram line if a health check fails (Google sign-in, mail, budget, feeds).
        try:
            print(doctor.alert(stores, lambda text: telegram.deliver(text, token, chat_id, **cards.delivery(text))))
        except Exception as error:
            reason = type(error).__name__
            run['warnings'].append(f'health check skipped: {reason}')
            print(f'Warning: health check skipped: {type(error).__name__}: {error}')
    if args.insight and args.mode == 'scheduled':
        # One insight a day, with the first scheduled run after insights.SEND_HOUR_UTC.
        try:
            run['insight'] = {}
            with store.connect(args.db) as db:
                # A run on our server saves it in the account and sends nothing: the app shows it.
                send = None if os.environ.get('JOBADABRA_TRIGGER') == 'hosted' else (lambda text, markup: telegram.deliver(text, token, chat_id, markup, **cards.delivery(text, markup)))
                print(insights.run(db, stores, send=send, stats=run['insight']))
        except Exception as error:
            print(f'Warning: insight skipped: {type(error).__name__}: {error}')
            run['warnings'].append(f'insight skipped: {type(error).__name__}')
