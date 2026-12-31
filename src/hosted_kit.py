"""The kit inputs of a hosted run: the person's prepare_inputs and standard answers as the files the kit step reads, so our servers draft from what the Mac would
(step 5 of docs/superpowers/specs/2026-12-30-server-prepares-design.md). Off: the site sends no `prepare` block yet. The files sit in <run folder>/inputs, which is never
part of the state pushed back (hosted_run.push_state takes data/ only). Guard: tests/unit/engine/test_hosted_kit.py."""
import json
import os
import shutil

VERSION = 1       # desktop/lib/prepare-inputs.js VERSION
MIN_FIT = 70      # the owner, 30 Dec 2026: only jobs fit 70 or more, at most 3
MAX_JOBS = 3
FILES = {'JOBADABRA_ABOUT_YOU_FILE': 'about-you.json', 'JOBADABRA_ANSWERS_FILE': 'answers.md', 'JOBADABRA_LETTER_STYLE_FILE': 'letter-style.json'}


def take(folder, given):
    """Writes `given` ({inputs: prepare_inputs, answers: text}) for the kit step. Anything missing, another version or an AI that is not the person's API (their own plan
    runs on their computer only) writes nothing; what an earlier run left is removed first."""
    where = folder / 'inputs'
    shutil.rmtree(where, ignore_errors=True)
    given = given if isinstance(given, dict) else {}
    inputs, answers = given.get('inputs'), given.get('answers')
    if not isinstance(inputs, dict) or inputs.get('version') != VERSION or (inputs.get('ai') or {}).get('kind') != 'api':
        return
    about = (inputs.get('about') or {}).get('kit')
    if not about or not isinstance(answers, str) or not answers.strip():
        return
    where.mkdir(parents=True)
    for name, text in (('about-you.json', json.dumps(about)), ('answers.md', answers), ('letter-style.json', json.dumps(inputs.get('letterStyle') or {}))):
        with os.fdopen(os.open(where / name, os.O_WRONLY | os.O_CREAT, 0o600), 'w', encoding='utf-8') as file:
            file.write(text)


def of(folder):
    """-> (the engine's extra environment, its extra arguments) for what take() wrote; ({}, []) when it wrote nothing, so no kit is drafted."""
    where = folder / 'inputs'
    if not where.is_dir():
        return {}, []
    return {name: str(where / file) for name, file in FILES.items()}, ['--auto-kit-max', str(MAX_JOBS), '--auto-kit-min-score', str(MIN_FIT)]
