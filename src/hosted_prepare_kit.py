"""One job's answers and letter text drafted on our servers from the account's copy, with the person's computer off (off: nothing starts it). The prepare container runs it as
`python -m src.hosted_prepare_kit`, as one half of a run (private repo ops/hosted/prepare/run.mjs), which ends the run.
It is the Mac's own drafting (src/ai/kit.py draft) fed from what the copy holds; it holds only the run's token (the site's /api/store/prepare), sends nothing and fills no form.
No answer is kept (without_answers), and the AI is told to write no private detail anywhere (src/ai/kit_private.py). No posting text = no letter; no site is visited for one or for the form's questions, so the
answers are for likely questions and the real fields are answered at fill time. The AI is the site's own ('ai'), which checks the yes and the day's limit before every call. Guard: tests/unit/engine/test_hosted_prepare_kit.py."""
import contextlib
import http.client
import json
import os
import sys
import tempfile
import urllib.error
import urllib.request
from pathlib import Path
from types import SimpleNamespace

from . import paths
from .ai import kit
from .ai.models import MAIN_MODEL

VERSION = 1   # desktop/lib/prepare-inputs.js VERSION


class _Stopped(Exception):
    """The yes to preparing was taken back, or the run is over."""


@contextlib.contextmanager
def _laid_out(inputs, answers):
    """The copy's facts as the files the drafting reads, in a folder removed afterwards. -> the answers text, with the letter style."""
    with tempfile.TemporaryDirectory() as folder:
        folder = Path(folder)
        work = json.loads(inputs['work']) if inputs.get('work') else None
        for name, value in (('answers.md', answers), ('letter-style.json', json.dumps(inputs.get('letterStyle') or {})),
                            ('search.json', inputs.get('search') or '{}'), ('work-rights.json', json.dumps({'table': work}))):
            (folder / name).write_text(value if isinstance(value, str) else json.dumps(value), encoding='utf-8')
        was_config, was_env = paths.CONFIG, os.environ.get('JOBADABRA_ANSWERS_FILE')
        paths.CONFIG, os.environ['JOBADABRA_ANSWERS_FILE'] = folder, str(folder / 'answers.md')   # the file marks a run on our servers: private answers are blanked
        try:
            yield kit.with_style(answers, str(folder / 'letter-style.json'))
        finally:
            paths.CONFIG = was_config
            if was_env is None:
                os.environ.pop('JOBADABRA_ANSWERS_FILE', None)
            else:
                os.environ['JOBADABRA_ANSWERS_FILE'] = was_env


def site_ai(send):
    """The one model the drafting may ask: the site's, under the app's step name. A refusal (the yes taken back, the day's limit) stops the run."""
    def create(**params):
        got = send({'action': 'ai', 'step': 'kit', 'params': {key: params[key] for key in ('max_tokens', 'system', 'messages', 'output_config') if key in params}})
        if not got.get('ok'):
            raise _Stopped(got.get('error') or 'stopped')
        message = got['message']
        return SimpleNamespace(stop_reason=message.get('stop_reason'), usage=message.get('usage'), content=[SimpleNamespace(**block) for block in message.get('content') or []])

    return SimpleNamespace(messages=SimpleNamespace(create=create))


def without_answers(drafted):
    """The kit as it may be kept: the questions, no answer. Only a question on the list of those judged not private may keep one, and there is no list here yet, so
    every answer counts as private (owner, 31 Dec 2026). The sorting itself is src/stores/private_answers.py's hide(), to be called here once it and the list exist."""
    return {**drafted, 'answers': [{**each, 'answer': ''} for each in drafted.get('answers') or []]}


def run(send, model=MAIN_MODEL):
    """send(body) -> the route's JSON. -> {'ok': True} once the kit is kept, or {'ok': False, 'error': 'no-inputs' | 'no-posting' | the route's}."""
    copy = send({'action': 'read'})
    if not copy.get('ok'):
        return {'ok': False, 'error': copy.get('error')}
    inputs, job = copy.get('inputs') or {}, copy.get('job') or {}
    about = (inputs.get('about') or {}).get('kit')
    profile, answers = copy.get('profile') or '', copy.get('answers') or ''
    if inputs.get('version') != VERSION or not about or not answers.strip():
        return {'ok': False, 'error': 'no-inputs'}
    cv = (about.get('parts') or {}).get('cv')
    with _laid_out(inputs, answers) as styled:
        try:
            drafted, _ = kit.draft(site_ai(send), model, job, profile, styled, [], json.dumps(cv, ensure_ascii=False) if cv else '')
        except kit.NoPosting:
            return {'ok': False, 'error': 'no-posting'}
        except _Stopped as stopped:
            return {'ok': False, 'error': str(stopped)}
    kept = send({'action': 'keep', 'kit': without_answers(drafted)})
    return {'ok': True} if kept.get('ok') else {'ok': False, 'error': kept.get('error')}


def sender(site, token, opener=urllib.request.urlopen):
    """send(body) over HTTP with the run's token; a refusal's JSON is an answer, not an exception."""
    def send(body):
        request = urllib.request.Request(f'{site}/api/store/prepare', data=json.dumps(body).encode(), method='POST',
                                         headers={'x-run-token': token, 'content-type': 'application/json', 'User-Agent': 'Jobadabra-prepare'})
        try:
            try:
                with opener(request, timeout=180) as reply:
                    return json.load(reply)
            except urllib.error.HTTPError as error:
                try:
                    return json.load(error)
                except (OSError, ValueError, http.client.HTTPException):
                    return {'ok': False, 'error': f'site {error.code}'}
        except (OSError, ValueError, http.client.HTTPException):   # no network, a timeout, or a page that is not our route's answer
            return {'ok': False, 'error': 'site unreachable'}

    return send


def main():
    """The result is the last line printed, as JSON; anything drafting prints goes to stderr. An error's message is not printed: it may quote the person's facts."""
    send = sender(os.environ['JOBADABRA_PREPARE_SITE'], os.environ['JOBADABRA_PREPARE_TOKEN'])
    try:
        with contextlib.redirect_stdout(sys.stderr):
            result = run(send)
    except Exception as error:
        result = {'ok': False, 'error': type(error).__name__}
    print(json.dumps(result))


if __name__ == '__main__':
    main()
