"""The "near" tests of a change: the few that run on this computer before a PR push and first on CI (tools/affected-tests.py --near). Not the whole reach: CI still runs that.

Near = the changed test files, the tests that import a changed file themselves (one step, not the chain) or name it, and the rule tests that read the repo (guards, ratchets,
tables of what may import or reach what), which a change breaks without ever importing them."""
import re

# A rule test outside a guards/ folder that reads the source tree and so goes red for a file it never imports. Named: each has turned a PR red (23 Dec 2026, the last failed runs).
RULES = ('desktop/test/tooling/ci/unpinned-clock.test.js', 'desktop/test/tooling/ci/file-size.test.js', 'desktop/test/tooling/ci/hardcoded-page-words.test.js',
         'desktop/test/unit/main/rename-guard.test.js', 'desktop/test/unit/main/settings-snapshot.test.js', 'desktop/test/unit/extension/ladder-architecture.test.js',
         'desktop/test/unit/renderer/ai-name.test.js')
CODE = ('desktop/', 'extension/', 'app-core/', 'src/', 'tools/', 'tests/')
SHARED_NAMES = {'package.json', 'index.js', 'index.html', '__init__.py'}   # a file name many folders hold says nothing by itself: the path must be named


def names_a_file(text, changed):
    """Does the text name a changed file, by its path or by a file name of its own?"""
    for f in changed:
        base = f.rsplit('/', 1)[-1]
        if f in text or (len(base) >= 9 and base not in SHARED_NAMES and re.search(r'(?<![\w.-])' + re.escape(base), text)):
            return True
    return False


def near_js(tests, changed, edges, read, root):
    """{'rules': [...], 'direct': [...]} of the given JS test files (repo-relative paths). `edges`: each file's own imports; a test's journeys/helper file inside its test folder counts as the test."""
    changed_paths = {(root / f).resolve() for f in changed}
    rules, direct = [], []
    for t in tests:
        name = t.relative_to(root).as_posix()
        if '/guards/' in name or name in RULES:
            rules.append(name)
            continue
        own = edges.get(t.resolve(), set())
        helpers = {f for f in own if '/test/' in f.as_posix()}   # journeys.test.js only imports its journeys-*.js files: they are its body
        imports = own.union(*(edges.get(f, set()) for f in helpers))
        if name in changed or imports & changed_paths or names_a_file(read(t), changed) or any(names_a_file(read(f), changed) for f in helpers):
            direct.append(name)
    return {'rules': rules, 'direct': direct}


def near_python(tests, changed, edges, read, root, module_name):
    """The same for the Python tests: guards, then tests that import a changed module themselves or name a changed file."""
    changed_paths = {root / f for f in changed}
    modules = {module_name(root / f) for f in changed if f.endswith('.py') and f.startswith(('src/', 'tools/', 'tests/'))}
    rules, direct = [], []
    for t in tests:
        name = t.relative_to(root).as_posix()
        if name.startswith('tests/guards/'):
            rules.append(name)
        elif name in changed or (edges.get(t) or set()) & changed_paths or names_a_file(read(t), changed) or any(m in read(t) for m in modules if '.' in m):
            direct.append(name)
    return {'rules': rules, 'direct': direct}


def near(changed, picker):
    """{area: {'rules', 'direct'}} for the changed files; `picker` is the loaded tools/affected-tests.py (its graphs and test lists)."""
    root = picker.ROOT
    code = [f for f in changed if f.startswith(CODE) and not f.endswith('.md')]
    if not code:
        return {}
    graph = picker.js_graph()
    out = {}
    if any(f.startswith(('desktop/', 'extension/')) for f in code):
        out['desktop'] = near_js(picker.desktop_tests(), code, graph, picker.read, root)
    if any(f.startswith(('app-core/', 'extension/')) for f in code):
        out['worker'] = near_js(sorted((root / 'app-core/test').glob('*.test.*')), code, graph, picker.read, root)
    if any(f.startswith(('src/', 'tools/', 'tests/')) for f in code):
        out['python'] = near_python(picker.python_tests(), code, picker.py_graph(), picker.read, root, picker.py_module_name)
    return out
