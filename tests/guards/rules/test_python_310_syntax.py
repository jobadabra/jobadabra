"""The engine must be readable by the Python the README promises (3.10+), though CI and the app run 3.12.

Guard: release — a person running the engine with Python 3.10 or 3.11 gets a SyntaxError on import and nothing runs.
Python 3.12 allows a backslash, a comment or the same quote inside an f-string's {braces}; older ones do not, and no other check sees it on 3.12.
"""
import io
import pathlib
import tokenize
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[3]


def too_new(source: bytes) -> list[int]:
    """Lines whose f-string only Python 3.12 can read (needs 3.12's f-string tokens)."""
    stack, lines = [], []  # [the f-string's quote, brace depth]
    for token in tokenize.tokenize(io.BytesIO(source).readline):
        name = tokenize.tok_name[token.type]
        if stack and stack[-1][1] > 0 and name != "FSTRING_MIDDLE":
            quote, bare = stack[-1][0], token.string.lstrip("rbfuRBFU")
            if "\\" in token.string or name == "COMMENT" or (name in ("STRING", "FSTRING_START") and bare.startswith(quote)):
                lines.append(token.start[0])
        if name == "FSTRING_START":
            stack.append([token.string.lstrip("rbfuRBFU"), 0])
        elif name == "FSTRING_END":
            stack.pop()
        elif stack and token.string == "{":
            stack[-1][1] += 1
        elif stack and token.string == "}":
            stack[-1][1] -= 1
    return lines


class Python310Syntax(unittest.TestCase):
    def test_every_engine_file_is_readable_by_python_310(self):
        files = [path for folder in ("src", "tools") for path in sorted((ROOT / folder).rglob("*.py"))]
        self.assertGreater(len(files), 100)
        if not hasattr(tokenize, "FSTRING_START"):  # before 3.12 the compiler itself refuses them
            for path in files:
                compile(path.read_bytes(), str(path), "exec")
            return
        found = [f"{path.relative_to(ROOT).as_posix()}:{line}" for path in files for line in too_new(path.read_bytes())]
        self.assertEqual(found, [], "move the backslash or the quoted string out of the f-string's braces")

    @unittest.skipUnless(hasattr(tokenize, "FSTRING_START"), "the older compiler is the check")
    def test_the_check_sees_each_shape(self):
        for source in (b"""x = f"{'\\n' if 1 else ''}"\n""", b"""x = f'{" ".join(f'{w}' for w in y)}'\n""", b"""x = f"{a["b"]}"\n"""):
            self.assertTrue(too_new(source), source)
        self.assertEqual(too_new(b"""x = f"{a['b']} \\n {f'{c}'}"\n"""), [])


if __name__ == "__main__":
    unittest.main()
