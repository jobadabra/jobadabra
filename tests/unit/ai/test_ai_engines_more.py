"""The Google and OpenRouter engines behind the AI contract (src/ai/providers/): Gemini API, Antigravity, OpenRouter, each fed recorded answers.

No network, no key, no CLI, no SDK. Also the family rule: no run on a new engine is named, billed or worded as Claude's. The shared contract is
test_ai_providers.py; the app's twin is desktop/test/unit/main/ai-engines-more.test.js.
"""
import base64
import contextlib
import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
from src.ai import cost, engine, models, providers  # noqa: E402
from src.ai.providers import antigravity_cli, claude_code, cli_base, codex_cli, contract, gemini_api, openrouter_api  # noqa: E402

SCHEMA = {'type': 'object', 'required': ['answer'], 'properties': {'answer': {'type': 'string'}, 'why': {'type': 'string'},
                                                                  'list': {'type': 'array', 'maxItems': 2, 'items': {'type': 'string'}}}}
SHAPE = {'format': {'type': 'json_schema', 'schema': SCHEMA}}
PDF = {'type': 'document', 'source': {'type': 'base64', 'media_type': 'application/pdf', 'data': base64.b64encode(b'%PDF-').decode()}}
PNG = {'type': 'image', 'source': {'type': 'base64', 'media_type': 'image/png', 'data': 'cG5n'}}


def ask(content='x', **extra):
    return dict({'model': 'claude-haiku-5-5', 'max_tokens': 100, 'messages': [{'role': 'user', 'content': content}]}, **extra)


def said(text='ok', reason='STOP', **extra):
    return 200, dict({'candidates': [{'finishReason': reason, 'content': {'parts': [{'text': text}]}}], 'usageMetadata': {}}, **extra)


def refusal(status, name='', **extra):
    return status, {'error': dict({'code': status, 'status': name, 'message': 'it said g-key'}, **extra)}


class GeminiTests(unittest.TestCase):
    def client(self, *answers):
        self.sent, self.waits, answers = [], [], list(answers)

        def post(url, headers, body, timeout):
            self.sent.append((url, headers, json.loads(body)))
            answer = answers.pop(0) if len(answers) > 1 else answers[0]
            if isinstance(answer, Exception):
                raise answer
            return answer
        self.clock = [1000.0]

        def sleep(seconds):
            self.waits.append(round(seconds, 1))
            self.clock[0] += seconds
        self.pace = gemini_api.Pace(now=lambda: self.clock[0])
        return gemini_api.GeminiApi(api_key='g-key', post=post, sleep=sleep, log=lambda text: None, pace=self.pace)

    def test_the_request_google_gets(self):
        client = self.client(said('{"answer":"yes","why":null}'))
        answer = client.create(**ask([PDF, PNG, {'type': 'text', 'text': 'Read.'}], model='claude-opus-5-5', system='Be brief.', output_config=SHAPE))
        self.assertEqual(json.loads(answer.content[0].text), {'answer': 'yes'})
        url, headers, body = self.sent[0]
        self.assertEqual(url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-carbon:generateContent')
        self.assertEqual(headers['x-goog-api-key'], 'g-key')
        self.assertNotIn('g-key', url + json.dumps(body))
        self.assertEqual(body['systemInstruction'], {'parts': [{'text': 'Be brief.'}]})
        self.assertEqual([next(iter(part)) for part in body['contents'][0]['parts']], ['inlineData', 'inlineData', 'text'])
        config = body['generationConfig']
        self.assertEqual(config['responseFormat']['text']['mimeType'], 'APPLICATION_JSON')
        self.assertNotIn('maxItems', json.dumps(config))
        self.assertEqual(config['thinkingConfig'], {'thinkingLevel': 'high'})
        self.assertGreater(config['maxOutputTokens'], 100)   # thinking counts towards the cap
        self.client(said()).create(**ask(tools=[{'type': 'web_search_20250305', 'max_uses': 1}]))
        self.assertEqual(self.sent[0][2]['tools'], [{'google_search': {}}])

    def test_the_answer_its_usage_and_its_stops(self):
        usage = {'promptTokenCount': 100, 'cachedContentTokenCount': 40, 'candidatesTokenCount': 5, 'thoughtsTokenCount': 7}
        answer = self.client((200, {'usageMetadata': usage, 'candidates': [{'finishReason': 'STOP', 'content': {'parts': [
            {'text': 'hm', 'thought': True}, {'text': 'yes'}]}}]})).create(**ask())
        self.assertEqual((answer.content[0].text, answer.usage.input_tokens, answer.usage.cache_read_input_tokens, answer.usage.output_tokens), ('yes', 60, 40, 12))
        self.assertAlmostEqual(cost.usd('claude-haiku-5-5', answer.usage), (60 * 0.30 + 40 * 0.03 + 12 * 2.50) / 1e6)
        for reply, stop in ((said('{"a', 'MAX_TOKENS'), 'max_tokens'), (said('', 'SAFETY'), 'refusal'),
                            ((200, {'promptFeedback': {'blockReason': 'PROHIBITED_CONTENT'}}), 'refusal')):
            self.assertEqual(self.client(reply).create(**ask(output_config=SHAPE)).stop_reason, stop)
        for reply in (said('no json'), (200, {})):
            with self.assertRaises(contract.AiError):
                self.client(reply).create(**ask(output_config=SHAPE))

    def test_errors_are_the_contracts_and_never_carry_the_key(self):
        bad_key = refusal(400, 'INVALID_ARGUMENT', details=[{'reason': 'API_KEY_INVALID'}])
        daily = refusal(429, 'RESOURCE_EXHAUSTED', details=[{'violations': [{'quotaId': 'GenerateRequestsPerDayPerProject'}]}])
        for answer, kind, asked in ((bad_key, contract.AiLimit, 1), (refusal(403, 'PERMISSION_DENIED'), contract.AiLimit, 1), (daily, contract.AiLimit, 1),
                                    (refusal(400, 'INVALID_ARGUMENT'), contract.AiError, 1), (refusal(503, 'UNAVAILABLE'), contract.AiUnavailable, 3),
                                    (OSError('no network'), contract.AiUnavailable, 3)):
            with self.subTest(answer=answer):
                with self.assertRaises(kind) as caught:
                    self.client(answer).create(**ask())
                self.assertEqual(len(self.sent), asked)
                self.assertNotIn('g-key', contract.named(caught.exception) + str(caught.exception))
                self.assertEqual(isinstance(caught.exception, contract.AiLimit), kind is contract.AiLimit)
        with self.assertRaises(contract.AiLimit) as caught:
            self.client(bad_key).create(**ask())
        self.assertTrue(cost.refused_key(caught.exception))
        self.assertEqual(self.client(refusal(429, details=[{'retryDelay': '3s'}]), said('back')).create(**ask()).content[0].text, 'back')
        self.assertEqual(self.waits, [3.0])


    # Google's documented 429 (ai.google.dev, RetryInfo and QuotaFailure); only our own summary line of the person's run exists.
    MINUTE = refusal(429, 'RESOURCE_EXHAUSTED', details=[
        {'@type': 'type.googleapis.com/google.rpc.QuotaFailure', 'violations': [{'quotaId': 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier'}]},
        {'@type': 'type.googleapis.com/google.rpc.RetryInfo', 'retryDelay': '38s'}])

    def test_a_spent_minute_holds_every_call_for_what_google_asks(self):
        """A person's search, 14 Dec 2026: each step waited at most 10 s on its own and ran into the same 429 again."""
        client = self.client(self.MINUTE, said('back'))
        self.assertEqual(client.create(**ask()).content[0].text, 'back')
        self.assertEqual((len(self.sent), self.waits), (2, [38.0]))
        self.pace.hold(20)   # another step's 429: this call waits for it before it asks at all
        client.create(**ask())
        self.assertEqual((len(self.sent), self.waits), (3, [38.0, 20.0]))

    def test_the_keys_limit_is_said_in_plain_words_once_and_names_the_model_really_asked(self):
        client = self.client(self.MINUTE)
        with self.assertRaises(contract.AiLimit) as caught:
            client.create(**ask())
        self.assertEqual(len(self.sent), 3)
        self.assertEqual(cost.stop_line(caught.exception), 'AI stopped: your Gemini key reached its free limit')
        facts = contract.named(caught.exception)
        self.assertIn('GenerateRequestsPerMinutePerProjectPerModel-FreeTier', facts)
        self.assertIn('model gemini-', facts)
        self.assertNotIn('claude', facts)
        with self.assertRaises(contract.AiLimit):   # the next step, in the same minute
            client.create(**ask())
        self.assertEqual(len(self.sent), 3, 'Google is not asked again')
        self.clock[0] += 60
        with self.assertRaises(contract.AiLimit):
            client.create(**ask())
        self.assertGreater(len(self.sent), 3, 'a new minute is tried')

    def test_a_key_that_pays_is_not_called_free_and_a_long_wait_is_not_waited(self):
        paid = refusal(429, 'RESOURCE_EXHAUSTED', details=[{'retryDelay': '300s'}])
        with self.assertRaises(contract.AiLimit) as caught:
            self.client(paid).create(**ask())
        self.assertEqual((len(self.sent), self.waits), (1, []))
        self.assertEqual(cost.stop_line(caught.exception), 'AI stopped: your Gemini key reached its limit')


class OpenRouterTests(unittest.TestCase):
    def client(self, reply=None, **options):
        self.sent = []

        def create(**params):
            self.sent.append(params)
            if isinstance(reply, Exception):
                raise reply
            return SimpleNamespace(model='anthropic/claude-haiku-5.5', stop_reason='end_turn', content=[contract.TextBlock('hi')],
                                   usage=SimpleNamespace(input_tokens=10, output_tokens=5, cost=0.0123))
        return openrouter_api.OpenRouterApi(client=SimpleNamespace(messages=SimpleNamespace(create=create)), log=lambda text: None, **options)

    def test_the_request_goes_as_written_to_providers_that_keep_nothing(self):
        system = [{'type': 'text', 'text': 'Rules.', 'cache_control': {'type': 'ephemeral'}}]
        answer = self.client().create(**ask([PDF], system=system, output_config=SHAPE, extra_headers={'x-jp-action': 'score'}))
        sent = self.sent[0]
        self.assertEqual((sent['model'], sent['system']), ('anthropic/claude-haiku-5.5', system))
        self.assertEqual(sent['extra_body'], {'provider': {'data_collection': 'deny', 'require_parameters': True},
                                              'plugins': [{'id': 'file-parser', 'pdf': {'engine': 'native'}}]})
        self.assertNotIn('maxItems', json.dumps(sent['output_config']))
        self.assertNotIn('extra_headers', sent)
        self.assertEqual((answer.usage.provider, cost.usd('claude-haiku-5-5', answer.usage)), ('openrouter', 0.0123))   # what it billed, not our price list
        self.assertEqual(cost.combined(answer.usage, answer.usage).cost, 0.0246)

    def test_the_persons_own_model_replaces_every_tier(self):
        with mock.patch.dict('os.environ', {'JOBADABRA_OPENROUTER_MODEL': 'x/y'}):
            client = self.client()
            for name in ('claude-haiku-5-5', 'claude-opus-5-5'):
                client.create(**ask(model=name))
        self.assertEqual([one['model'] for one in self.sent], ['x/y', 'x/y'])

    def test_its_errors(self):
        for status, kind in ((401, contract.AiLimit), (402, contract.AiLimit), (403, contract.AiError), (429, contract.AiUnavailable), (529, contract.AiUnavailable)):
            error = type('APIStatusError', (Exception,), {'__module__': 'anthropic._exceptions'})('x')
            error.status_code = status
            with self.subTest(status=status), self.assertRaises(kind) as caught:
                self.client(error).create(**ask())
            self.assertEqual(isinstance(caught.exception, contract.AiLimit), kind is contract.AiLimit)
            self.assertIn(f'HTTP {status}', contract.named(caught.exception))
        with self.assertRaises(KeyError):   # a bug here is not OpenRouter's fault
            self.client(KeyError('x')).create(**ask())

    def test_the_sdk_never_gets_the_anthropic_key_or_address(self):
        made = []
        fake = SimpleNamespace(Anthropic=lambda **options: made.append(options), Omit=lambda: 'omitted')
        with mock.patch.dict(sys.modules, {'anthropic': fake}), mock.patch.dict('os.environ', {'ANTHROPIC_API_KEY': 'sk-ant-mine', 'ANTHROPIC_BASE_URL': 'https://relay.invalid'}):
            openrouter_api.sdk('or-key')
        self.assertEqual(made, [{'api_key': None, 'auth_token': 'or-key', 'base_url': 'https://openrouter.ai/api', 'default_headers': {'X-Api-Key': 'omitted'}}])


LISTED = 'gemini-4-hydrogen-low     Gemini 4 Hydrogen (Low)\n'


def agy_result(**extra):
    return {'event': 'result', 'result': dict({'status': 'SUCCESS', 'response': 'ok', 'usage': {
        'input_tokens': 100, 'cache_read_tokens': 30, 'output_tokens': 5, 'thinking_tokens': 2}}, **extra)}


class AntigravityTests(unittest.TestCase):
    def client(self, *runs, code=0, stderr='', version='agy 1.5.30'):
        self.calls, runs = [], list(runs)
        antigravity_cli._models.clear()
        antigravity_cli._versions.clear()

        def run(args, **options):
            if args[1:] == ['models']:
                return SimpleNamespace(stdout=LISTED, stderr='', returncode=0)
            if args[1:] == ['--version']:
                return SimpleNamespace(stdout=version, stderr='', returncode=0)
            folder = Path(options['cwd'])
            agent = folder / '.agents' / 'agents' / 'jobadabra' / 'agent.md'
            schema = Path(args[args.index('--json-schema') + 1]).read_text() if '--json-schema' in args else ''
            self.calls.append(SimpleNamespace(args=args, prompt=options['input'], env=options['env'], agent=agent.read_text(encoding='utf-8'), schema=schema, folder=folder))
            events = runs.pop(0) if len(runs) > 1 else runs[0]
            return SimpleNamespace(stdout='\n'.join(json.dumps(event) for event in events), stderr=stderr, returncode=code)
        return antigravity_cli.Antigravity(binary='/fake/agy', run=run, log=lambda text: None)

    def test_nothing_personal_on_the_command_line_and_no_tools(self):
        with mock.patch.dict('os.environ', {'GEMINI_API_KEY': 'g', 'ANTHROPIC_API_KEY': 'a'}):
            answer = self.client([agy_result(structured_output={'answer': 'yes'})]).create(**ask('My CV é', system='Secret rules.', output_config=SHAPE))
        call = self.calls[0]
        self.assertEqual(json.loads(answer.content[0].text), {'answer': 'yes'})
        self.assertNotRegex(' '.join(call.args), 'My CV|Secret|dangerously')
        sent = json.loads(call.prompt)
        self.assertEqual(sent['event'], 'user')
        self.assertTrue(sent['message']['content'].startswith('My CV é'))
        self.assertRegex(call.agent, r'(?s)^---\nname: jobadabra\n.*tools: \[\]\n.*---\nSecret rules\.$')
        self.assertIn('--sandbox', call.args)
        self.assertEqual(call.args[call.args.index('--model') + 1], 'gemini-4-hydrogen-low')
        self.assertNotIn('maxItems', call.schema)
        self.assertFalse([name for name in call.env if name.endswith('_API_KEY')])
        self.assertFalse(call.folder.exists())
        self.assertEqual((answer.usage.input_tokens, answer.usage.cache_read_input_tokens, answer.usage.output_tokens, answer.usage.billing), (70, 30, 7, 'subscription'))
        self.assertEqual(cost.usd('claude-haiku-5-5', answer.usage), 0.0)

    # Why (owner, 14 Dec 2026, the first real run, "fix this problem"): 0 of 60 jobs were scored. An empty `tools` list is agy's default and takes nothing away, so the
    # model opened files instead of answering; `excludeDefaultComponents` is the documented way to take its own tools and prompt away.
    def test_its_own_tools_and_prompt_are_left_out(self):
        self.client([agy_result()]).create(**ask(system='Rules.'))
        head = self.calls[0].agent.split('---')[1]
        self.assertIn('\nexcludeDefaultComponents: true\n', head)
        self.assertIn('\ntools: []\n', head)

    def test_an_agy_too_old_to_only_answer_is_not_asked(self):
        for version in ('1.2.0', 'agy version 1.1.28\n'):
            with self.subTest(version=version), self.assertRaises(contract.AiLimit) as caught:
                self.client([agy_result()], version=version).create(**ask())
            self.assertEqual(self.calls, [])
            self.assertEqual(cost.stop_line(caught.exception), 'AI stopped: Antigravity is too old for Jobadabra: update it')
        for version in ('1.2.1', '1.10.0', 'no number'):   # one that does not say is asked as usual
            self.assertEqual(self.client([agy_result()], version=version).create(**ask()).content[0].text, 'ok')

    def test_an_answer_reached_with_a_tool_is_thrown_away_and_the_tool_is_named(self):
        # The step as Google's headless page documents it (no raw output of the failed run was kept).
        step = {'conversation_id': 'c', 'step_index': 4, 'state': 'DONE', 'step_type': 'tool', 'tool_name': 'view_file',
                'tool_info': {'name': 'view_file', 'parameters': {'AbsolutePath': '/private/cv.pdf'}, 'output': 'private words'}}
        with self.assertRaisesRegex(contract.AiError, r'used a tool \(view_file\)') as caught:
            self.client([{'event': 'step_update', 'step_update': step}, agy_result()]).create(**ask())
        self.assertNotIn('private', str(caught.exception), 'only the name: what it read stays out of the log')

    # Why (15 Dec 2026, JOBADABRA-APP-63/-66, an adopter on Windows): agy keeps its own task list (manage_task) whatever the agent file says (antigravity-cli#1015), and
    # every Tailor CV and kit failed as "used a tool (manage_task)". The stream as agy prints it: the task-list step first, the answer in the final result.
    def test_its_own_task_list_is_allowed_by_name_and_every_other_tool_still_throws_the_answer_away(self):
        plan = {'event': 'step_update', 'step_update': {'conversation_id': 'c', 'step_index': 1, 'state': 'DONE', 'step_type': 'tool', 'tool_name': 'manage_task',
                'tool_info': {'name': 'manage_task', 'parameters': {'action': 'create', 'title': 'Draft the cover letter'}}}}
        said = {'event': 'step_update', 'step_update': {'conversation_id': 'c', 'step_index': 2, 'state': 'DONE', 'step_type': 'planner_response'}}
        answer = self.client([plan, said, agy_result(structured_output={'answer': 'yes'})]).create(**ask(output_config=SHAPE))
        self.assertEqual(json.loads(answer.content[0].text), {'answer': 'yes'}, 'the final answer after its task list is kept')
        view = {'event': 'step_update', 'step_update': {'step_type': 'tool', 'tool_name': 'view_file', 'tool_info': {'name': 'view_file', 'output': 'private words'}}}
        for stream, named in (([plan, view, agy_result()], 'view_file'), ([view, plan, agy_result()], 'view_file'),
                              ([{'event': 'step_update', 'step_update': {'step_type': 'tool', 'tool_name': 'manage_task_and_read'}}, agy_result()], 'manage_task_and_read'),
                              ([{'event': 'step_update', 'step_update': {'step_type': 'subagent', 'tool_name': 'manage_task'}}, agy_result()], 'manage_task')):
            with self.subTest(named=named), self.assertRaisesRegex(contract.AiError, rf'used a tool \({named}\)'):
                self.client([*stream]).create(**ask())

    # Why (16 Dec 2026, two adopters on 0.9.62, Windows and macOS, JOBADABRA-APP-6E/-5K: "not JSON", twice): agy streams the model's messages as agent_response steps
    # and result.response is only the last one; the model wrote its JSON, updated its own task list and closed with a sentence. Each shape as agy prints it.
    def test_the_json_answer_is_found_wherever_agy_put_it_and_only_one_that_matches_the_schema_is_kept(self):
        step = lambda index, text: {'event': 'step_update', 'step_update': {'step_index': index, 'state': 'ACTIVE', 'step_type': 'agent_response', 'text_delta': text}}
        task = {'event': 'step_update', 'step_update': {'step_index': 3, 'state': 'DONE', 'step_type': 'tool', 'tool_name': 'manage_task'}}
        shapes = {
            'json, then its task list, then a closing sentence': [step(2, '{"answer": '), step(2, '"yes"}'), task, step(4, 'Done.'), agy_result(response='Done.')],
            'json, then its task list, then an empty result': [step(2, '{"answer": "yes"}'), task, agy_result(response='')],
            'structured_output as a JSON string': [agy_result(response='', structured_output='{"answer": "yes"}')],
            'structured_output that is no answer, a number': [agy_result(response='{"answer": "yes"}', structured_output=5)],
            'json in a fence in the final message': [agy_result(response='Here it is:\n```json\n{"answer": "yes"}\n```')],
            'prose before the json': [agy_result(response='Sure. {"answer": "yes"}')],
            'an older answer, then the newest': [step(2, '{"answer": "old"}'), agy_result(response='{"answer": "yes"}')],
            'a newest answer missing a field, an older one complete': [step(2, '{"answer": "yes"}'), agy_result(response='{"why": "x"}')],
        }
        for shape, stream in shapes.items():
            with self.subTest(shape=shape):
                answer = self.client(stream).create(**ask(output_config=SHAPE))
                self.assertEqual(json.loads(answer.content[0].text), {'answer': 'yes'})
                self.assertEqual(len(self.calls), 1, 'found on the first ask')
        never = [step(2, '{"why": "only"}'), task, agy_result(response='All set.')]
        with self.assertRaisesRegex(contract.AiError, r'no valid JSON answer for this step \(twice\): \$\.answer'):
            self.client(never, never).create(**ask(output_config=SHAPE))

    def test_the_schema_is_in_the_question_and_in_the_second_ask(self):
        """The same run: answers came without two required fields, and the second ask did not say what the fields are either."""
        shape = {'format': {'type': 'json_schema', 'schema': {'type': 'object', 'required': ['score', 'confidence', 'requirements'], 'properties': {
            'score': {'type': 'integer'}, 'confidence': {'type': 'string', 'enum': ['low', 'high']}, 'requirements': {'type': 'array', 'items': {'type': 'string'}}}}}}
        short, whole = {'score': 70}, {'score': 70, 'confidence': 'high', 'requirements': ['AWS']}
        answer = self.client([agy_result(structured_output=short)], [agy_result(structured_output=whole)]).create(**ask(output_config=shape))
        self.assertEqual(json.loads(answer.content[0].text), whole)
        self.assertEqual(len(self.calls), 2)
        for call in self.calls:
            self.assertIn('"required": ["score", "confidence", "requirements"]', json.loads(call.prompt)['message']['content'])
            self.assertIn('--json-schema', call.args, 'its own check stays on')

    def test_the_job_facts_of_a_real_add_a_job(self):
        """A person's log, 14 Dec 2026, Add a job: `$.on_call: missing; $.contract: missing; $.confidence: missing`, then no valid answer again."""
        from src.ai import enrich
        shape = {'format': {'type': 'json_schema', 'schema': enrich.SCHEMA}}
        short = agy_result(structured_output={'seniority': 'senior'})
        for second, said in ((short, r'\(twice\): \$\.languages'), (agy_result(response='Here is what I found.'), r'\(twice\): not JSON')):
            with self.subTest(said=said), self.assertRaisesRegex(contract.AiError, said):
                self.client([short], [second]).create(**ask(output_config=shape))
            for call in self.calls:
                asked = json.loads(call.prompt)['message']['content']
                self.assertFalse([name for name in enrich.SCHEMA['required'] if f'"{name}"' not in asked], 'every required field is in both asks')

    def test_every_command_line_engines_second_ask_carries_the_schema(self):
        """Claude Code and Codex are given the schema as a flag: the first ask leaves it there; the second, after an answer that missed it, says it."""
        asked = []

        class Native(cli_base.CliAdapter):
            name = tool = 'native'
            build = lambda self, request, folder, files: ([], 'Q', True)
            call = lambda self, args, prompt, folder: (asked.append(prompt), ({}, 'end_turn'))[1]
            answer = lambda self, data, schema: '{}' if len(asked) == 1 else '{"answer": "ok"}'
            usage = lambda self, data: contract.Usage(0, 0, 0, 0, 'subscription', 'google', '')
        Native(binary='/x', log=lambda text: None).create(**ask(output_config=SHAPE))
        self.assertEqual(asked[0], 'Q')
        self.assertIn('must match this JSON schema', asked[1])
        self.assertIn('"answer"', asked[1])

    def test_what_it_cannot_do_is_refused_before_it_runs(self):
        for extra in (dict(content=[PNG]), dict(content=[PDF]), dict(tools=[{'type': 'web_search_20250305'}])):
            with self.subTest(extra=list(extra)), self.assertRaisesRegex(contract.AiError, 'cannot'):
                self.client([agy_result()]).create(**ask(**extra))
            self.assertEqual(self.calls, [])

    @unittest.skipIf(sys.platform == 'win32', 'shell scripts named agy are a Mac and Linux thing')
    def test_another_programs_agy_script_is_never_used(self):
        """14 Dec 2026, owner's screen: cmux's own `agy` script on PATH was taken for Google's program."""
        with tempfile.TemporaryDirectory() as root:
            def put(name, content):
                file = Path(root, name, 'agy')
                file.parent.mkdir()
                file.write_bytes(content)
                file.chmod(0o755)
                return str(file)
            cmux, real = put('cmux', b'#!/usr/bin/env bash\n# cmux agy wrapper\nexec "$REAL_AGY" "$@"\n'), put('real', b'\xcf\xfa\xed\xfe' + bytes(64))
            brew = put('brew', b'#!/bin/bash\nexec "/opt/homebrew/Caskroom/antigravity-cli/1.5.30/antigravity" "$@"\n')

            def find(*files, **extra):
                env = {'HOME': root, 'PATH': os.pathsep.join(str(Path(file).parent) for file in files), **extra}
                return antigravity_cli.find_binary(env, exists=lambda file: file.startswith(root) and os.path.exists(file))
            self.assertEqual(find(cmux), '')
            self.assertEqual(find(cmux, JOBADABRA_AGY_BIN=cmux), '', 'an old check may have saved it')
            self.assertEqual(find(cmux, real), real)
            self.assertEqual(find(cmux, brew), brew)

    def test_signed_out_limit_and_failure(self):
        for error, stderr, limit in (('authentication required', '', True), ('RESOURCE_EXHAUSTED: quota', '', True), ('boom', '', False)):
            with self.subTest(error=error), self.assertRaises(contract.AiError) as caught:
                self.client([agy_result(status='ERROR', response='', error=error)], code=1, stderr=stderr).create(**ask())
            self.assertEqual(isinstance(caught.exception, contract.AiLimit), limit)
        with self.assertRaises(contract.AiLimit) as caught:
            self.client([], code=1, stderr='authentication required').create(**ask())
        self.assertIn('not signed in', str(caught.exception))


class FamilyTests(unittest.TestCase):
    """No run on a new engine is named, billed or worded as Claude's."""
    WANT = {'gemini': ('google', 'Gemini API credits'), 'antigravity': ('google', 'Google AI plan'), 'openrouter': ('openrouter', 'OpenRouter credits')}

    def test_names_bills_and_words(self):
        from src import scout
        from src.ai import mail_failure
        from src.notion import cron_report
        stage = cron_report.STAGES[0][0]
        for name, (family, billed) in self.WANT.items():
            spec, env = providers.ENGINES[name], {'JOBADABRA_AI_ENGINE': name}
            usage = contract.Usage(1, 1, billing=spec.billing, provider=family)
            with self.subTest(engine=name), mock.patch.dict('os.environ', env):
                self.assertEqual(spec.family, family)
                self.assertEqual(engine.label(usage), spec.label)
                stats = {}
                cost.add(stats, 'claude-haiku-5-5', usage)
                self.assertEqual(cron_report.billed_to({stage: stats}), billed)
                words = [providers.who(env), cost.limit_reason(contract.AiLimit('x')), engine.missing_text(env), scout.ai_cost_line('run', 0.0, 0, 3, 3) if spec.plan else '',
                         *(mail_failure.not_checked(cause, env) for cause in mail_failure.NOT_CHECKED)]
                self.assertNotRegex(' '.join(words), 'Claude|Anthropic|ChatGPT|Codex|OpenAI')

    def test_its_own_limits_are_read_as_what_they_are(self):
        from src.ai import mail_failure
        for text, cause in ((gemini_api.LIMIT_TEXT, 'spend'), (openrouter_api.LIMIT_TEXT, 'spend'), (antigravity_cli.LIMIT_TEXT, 'plan'),
                            (gemini_api.KEY_TEXT, 'claude'), (antigravity_cli.SIGNED_OUT_TEXT, 'claude')):
            self.assertEqual(mail_failure.failure_cause(contract.AiLimit(text)), cause, text)

    def test_a_new_engine_alone_turns_the_ai_features_on(self):
        from src import features
        for env in ({'GEMINI_API_KEY': 'g'}, {'OPENROUTER_API_KEY': 'o'}, {'JOBADABRA_AI_ENGINE': 'antigravity'}):
            self.assertTrue(any(env.get(name.split('=')[0]) and ('=' not in name or env[name.split('=')[0]] == name.split('=')[1]) for name in features.AI), env)

    def test_tiers(self):
        self.assertEqual([models.for_family(f'claude-{name}', 'google', env={}) for name in ('haiku-5-5', 'sonnet-5-5', 'opus-5-5')],
                         [('gemini-3.5-flash-lite', None), ('gemini-4-hydrogen', 'medium'), ('gemini-4-carbon', 'high')])
        self.assertEqual(models.for_family('claude-sonnet-5-5', 'openrouter', env={})[0], 'anthropic/claude-sonnet-5.5')
        for name in ('gemini-3.5-flash-lite', 'gemini-4-hydrogen', 'gemini-4-carbon'):
            self.assertIn(name, cost.PRICES)

    def test_no_cli_is_handed_the_licence(self):
        env = {'JOBADABRA_LICENSE_KEY': 'JPL.fake', 'PATH': '/bin'}
        for made in (claude_code.cli_env(env), codex_cli.cli_env(env), antigravity_cli.cli_env(env)):
            self.assertNotIn('JOBADABRA_LICENSE_KEY', made)

    def test_no_cli_is_handed_an_ai_key(self):
        keys = {spec.key: 'k' for spec in providers.ENGINES.values() if spec.key}
        for env in (claude_code.cli_env(keys), codex_cli.cli_env(keys), antigravity_cli.cli_env(keys)):
            self.assertEqual(env, {})

    def test_antigravity_shares_one_queue_of_slots(self):
        env = {'JOBADABRA_AI_ENGINE': 'antigravity'}
        self.assertTrue(engine.queued(env))
        self.assertEqual(engine.at_once(env), antigravity_cli.PARALLEL)

    def test_always_ons_test_button_asks_for_the_chosen_engines_key(self):
        from src import connection_test
        for name, spec in providers.ENGINES.items():
            if spec.key:
                self.assertEqual(connection_test.ai_secret_name({'JOBADABRA_AI_ENGINE': name}), spec.key)


class ChosenLineTests(unittest.TestCase):
    """Why (14 Dec 2026): a person who believed they had switched to Claude read "Antigravity" in the log, and no line said Settings still had it."""

    def test_a_run_names_its_ai_and_who_decided_it(self):
        line = providers.chosen_line
        self.assertEqual(line({'JOBADABRA_AI_ENGINE': 'antigravity'}), 'AI for this run: Antigravity (your Google AI plan) (the AI in use in Settings → Connections → AI)')
        self.assertIn('Claude Code (your plan)', line({'JOBADABRA_AI_ENGINE': 'cli'}))
        self.assertIn('Built-in AI (the AI in use', line({'JOBADABRA_AI_ENGINE': 'api', 'ANTHROPIC_API_KEY': 'JPF1.a.b'}))
        self.assertIn('no AI was named', line({}))
        self.assertIn('online run', line({'JOBADABRA_AI_ENGINE': 'gemini', 'GITHUB_ACTIONS': 'true'}))

    def test_it_is_said_once_for_a_run_and_never_for_a_preview_or_with_no_ai(self):
        def said(quiet, ready):
            with mock.patch.object(providers, 'ready', lambda: ready), contextlib.redirect_stdout(io.StringIO()) as out:
                providers.say_chosen(quiet)
            return out.getvalue().count('AI for this run: ')
        self.assertEqual([said(False, True), said(True, True), said(False, False)], [1, 0, 0])


if __name__ == '__main__':
    unittest.main()
