"""The "near" tests of a change: the few that run on this computer before a PR push and first on CI (tools/affected-tests.py --near). Not the whole reach: CI still runs that.

Near = the changed test files, the tests that import a changed file themselves (one step, not the chain) or name it, the tests whose test helper leads to it through any
number of imports, and the rule tests that read the repo (guards, ratchets, tables of what may import or reach what), which a change breaks without ever importing them.
Integration tests (desktop/integration) count when they changed or import a changed file: they start a real app or browser, so a name in a comment is not enough."""
import ast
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


class JsImports:
    """Each file's own imports, read when asked: the whole repo's graph (picker.js_graph) took 13 of the picker's 27 seconds."""

    def __init__(self, picker):
        self.picker, self.known = picker, {}

    def get(self, path, default=None):
        if path not in self.known:
            found = (self.picker.resolve_js(path, spec) for spec in self.picker.IMPORT_RE.findall(self.picker.read(path)))
            self.known[path] = {f for f in found if f}
        return self.known[path]


def py_imports(path, text, module_name):
    """The module names a Python test imports itself, with each parent (a.b.c is a, a.b and a.b.c). None: it cannot be read, so it counts as near."""
    try:
        tree = ast.parse(text)
    except SyntaxError:
        return None
    package = module_name(path).split('.')[:-1]
    found = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            targets = [a.name for a in node.names]
        elif isinstance(node, ast.ImportFrom):
            base = '.'.join(package[:len(package) - node.level + 1]) if node.level else ''
            module = '.'.join(x for x in (base, node.module or '') if x)
            targets = [module] + [f'{module}.{a.name}'.lstrip('.') for a in node.names]
        else:
            continue
        for target in targets:
            parts = target.split('.')
            found.update('.'.join(parts[:i]) for i in range(1, len(parts) + 1))
    return found


def reaches(start, edges, targets):
    """Does following imports from these files, any number of steps, arrive at one of the targets?"""
    seen, stack = set(), list(start)
    while stack:
        f = stack.pop()
        if f in targets:
            return True
        if f not in seen:
            seen.add(f)
            stack += edges.get(f, set())
    return False


CHANGED, IMPORTS, CHAIN, NAMES = 0, 1, 2, 3   # how near a test is, nearest first: the order they run in


def near_integration(tests, changed, edges, root):
    """The integration tests that changed, or that import a changed file themselves or through a kit file beside them."""
    changed_paths = {(root / f).resolve() for f in changed}
    out, rank = [], {}
    for t in tests:
        name = t.relative_to(root).as_posix()
        own = edges.get(t.resolve(), set())
        kits = {f for f in own if '/integration/' in f.as_posix()}
        if name in changed or own.union(*(edges.get(f, set()) for f in kits)) & changed_paths:
            out.append(name)
            rank[name] = CHANGED if name in changed else IMPORTS
    return {'rules': [], 'direct': out, 'rank': rank}


def near_js(tests, changed, edges, read, root):
    """{'rules': [...], 'direct': [...]} of the given JS test files (repo-relative paths). `edges`: each file's own imports; a test's journeys/helper file inside its test folder counts as the test."""
    changed_paths = {(root / f).resolve() for f in changed}
    rules, direct, rank = [], [], {}
    for t in tests:
        name = t.relative_to(root).as_posix()
        if name not in changed and ('/guards/' in name or name in RULES):
            rules.append(name)
            continue
        own = edges.get(t.resolve(), set())
        helpers = {f for f in own if '/test/' in f.as_posix()}   # journeys.test.js only imports its journeys-*.js files: they are its body
        imports = own.union(*(edges.get(f, set()) for f in helpers))
        # Why (23 Dec 2026, #5328): a test that plays a whole flow through a helper (helpers/fill-tab.js imports flow.js) runs files several imports deep that it never names, and went red only on CI.
        # Only through helpers: following every test's own chain picked 500-700 more files on three of that day's branches; through helpers it was 0 to 35.
        if name in changed:
            why = CHANGED
        elif imports & changed_paths:
            why = IMPORTS
        elif reaches(helpers, edges, changed_paths):
            why = CHAIN
        elif names_a_file(read(t), changed) or any(names_a_file(read(f), changed) for f in helpers):
            why = NAMES
        else:
            continue
        direct.append(name)
        rank[name] = why
    return {'rules': rules, 'direct': direct, 'rank': rank}


def near_python(tests, changed, read, root, module_name):
    """The same for the Python tests: guards, then tests that import a changed module themselves or name a changed file."""
    modules = {module_name(root / f) for f in changed if f.endswith('.py') and f.startswith(('src/', 'tools/', 'tests/'))}
    modules |= {'tests.' + module_name(root / f) for f in changed if f.endswith('.py') and f.startswith('tests/')}
    last = {m.rsplit('.', 1)[-1] for m in modules}
    rules, direct, rank = [], [], {}
    for t in tests:
        name = t.relative_to(root).as_posix()
        if name not in changed and name.startswith('tests/guards/'):
            rules.append(name)
            continue
        text = read(t)
        near_it = name in changed or names_a_file(text, changed) or any(m in text for m in modules if '.' in m)
        if not near_it and any(word in text for word in last):   # parse only a test that could import one
            imports = py_imports(t, text, module_name)
            near_it = imports is None or bool(imports & modules)
        if near_it:
            direct.append(name)
            rank[name] = CHANGED if name in changed else IMPORTS
    return {'rules': rules, 'direct': direct, 'rank': rank}


def near(changed, picker):
    """{area: {'rules', 'direct'}} for the changed files; `picker` is the loaded tools/affected-tests.py (its graphs and test lists)."""
    root = picker.ROOT
    code = [f for f in changed if f.startswith(CODE) and not f.endswith('.md')]
    if not code:
        return {}
    graph = JsImports(picker)
    out = {}
    if any(f.startswith(('desktop/', 'extension/')) for f in code):
        out['desktop'] = near_js(picker.desktop_tests(), code, graph, picker.read, root)
    if any(f.startswith(('app-core/', 'extension/')) for f in code):
        out['worker'] = near_js(sorted((root / 'app-core/test').glob('*.test.*')), code, graph, picker.read, root)
    if any(f.startswith(('desktop/', 'extension/', 'app-core/')) for f in code):
        # Why (23 Dec 2026, #5331): no integration test was ever near, so a changed one, red, was pushed after green near tests.
        layers = sorted((root / 'desktop/integration').glob('*/*.test.js')) + sorted((root / 'desktop/integration').glob('*/*.test.mjs'))
        out['integration'] = near_integration(layers, code, graph, root)
    if any(f.startswith(('src/', 'tools/', 'tests/')) for f in code):
        out['python'] = near_python(picker.python_tests(), code, picker.read, root, picker.py_module_name)
    return out
