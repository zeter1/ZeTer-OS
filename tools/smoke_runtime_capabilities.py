"""Execute only the AST-extracted metadata method; never import the launcher."""
import ast
from pathlib import Path
from types import SimpleNamespace

source = Path(__file__).resolve().parents[1] / "run_zeter_os.py"
tree = ast.parse(source.read_text(encoding="utf-8-sig"))
owner = next(node for node in tree.body if isinstance(node, ast.ClassDef) and node.name == "NativeStorageApi")
method = next(node for node in owner.body if isinstance(node, ast.FunctionDef) and node.name == "get_runtime_info")
assert not method.decorator_list
method.returns = None
for frozen, expected in ((False, "python"), (True, "exe")):
    namespace = {"sys": SimpleNamespace(frozen=frozen, platform="win32")}
    exec(compile(ast.Module(body=[method], type_ignores=[]), str(source), "exec"), namespace)
    assert namespace["get_runtime_info"](object()) == {"ok": True, "kind": expected, "platform": "win32"}
print("runtime identity: PASS (AST-only; no launcher import/state/filesystem calls)")

# The locale method is evaluated with fake kernel32, not a real native call.
locale_method = next(node for node in owner.body if isinstance(node, ast.FunctionDef) and node.name == "get_system_locale")
assert not locale_method.decorator_list
locale_method.returns = None
def to_locale(code, buffer, length, flags):
    assert (code, length, flags) == (0x0407, 85, 0)
    buffer.value = "de-DE"
    return 6
for platform, kernel, expected in (
    ("win32", SimpleNamespace(GetUserDefaultUILanguage=lambda: 0x0407, LCIDToLocaleName=to_locale), "de-DE"),
    ("win32", SimpleNamespace(GetUserDefaultUILanguage=lambda: 0), None),
    ("linux", None, None),
):
    class Buffer:
        value = ""
        def __len__(self): return 85
    namespace = {"sys": SimpleNamespace(platform=platform), "ctypes": SimpleNamespace(windll=SimpleNamespace(kernel32=kernel), create_unicode_buffer=lambda _: Buffer())}
    exec(compile(ast.Module(body=[locale_method], type_ignores=[]), str(source), "exec"), namespace)
    assert namespace["get_system_locale"](object()) == {"ok": True, "locale": expected}
print("native locale: PASS (AST-only simulated Windows and fallback)")
