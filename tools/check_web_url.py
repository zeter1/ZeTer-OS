"""Reject obsolete ZeTer OS web destinations in active source files."""
from __future__ import annotations

import hashlib
import subprocess
import sys
from pathlib import Path
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parents[1]
CANONICAL = "https://dkoles.com/zeteros/index.html"
OLD_HOST = "dkl" + ".do.am"
OLD_PATH = "portfolio" + "/ZeTerOS"
# Exact hashes of historical publication records and the legacy-scope fixture.
HISTORICAL = {'CHANGELOG.md': ['3d4313984d1ce5862f3ae70c1a318b081e11dc066a838c5cb57a09a7d6971782', '97f36d6aa12e0a478309dc85044f038343b7fb65db9484f85a52270678ef69da'], 'docs/UCOZ.md': ['0710c69c1d87deaf224b0beba8f1d90cb5d7d01bfa8cc0076a02d85783a8dd86', '2053e41b1d6c495b1bb894c0350067b17f0ce11e1e1dd96837009ca7aec9ae20'], 'tools/smoke_ucoz_builder.py': ['162c560e663912ebaa7620787bfc5241929d9b6a96891e5f6f4955e946b8ff0b']}
EXCLUDED = {".git", ".codex", ".agents", ".build-venv", ".venv", "venv",
            "node_modules", "__pycache__", "data", "work", "dist", "build",
            "secrets", "credentials", "Логи проблем"}
BINARY = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".woff", ".woff2",
          ".exe", ".dll", ".zip", ".7z", ".pdf", ".pyc", ".pyd", ".mp4", ".ttf"}


def candidates(root: Path):
    if (root / ".git").exists():
        output = subprocess.check_output(
            ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
            cwd=root,
        )
        names = {p.decode("utf-8") for p in output.split(bytes(1)) if p}
    else:
        names = {p.name for p in root.iterdir() if p.is_file()}
        for name in (".github", "app", "build_support", "docs", "locales", "tools"):
            folder = root / name
            if folder.is_dir():
                names.update(p.relative_to(root).as_posix() for p in folder.rglob("*")
                             if p.is_file())
    for name in sorted(names):
        path = root / name
        if name != "Логи проблем/README_FOR_CODEX.md" and any(
                part in EXCLUDED for part in Path(name).parts):
            continue
        if path.is_file() and not path.is_symlink() and path.suffix.lower() not in BINARY:
            yield name, path


def violations(name: str, text: str):
    for number, line in enumerate(text.splitlines(), 1):
        normalized = unquote(unquote(line)).replace(chr(92), "/").lower()
        while "//" in normalized:
            normalized = normalized.replace("//", "/")
        if OLD_HOST not in normalized and OLD_PATH.lower() not in normalized:
            continue
        digest = hashlib.sha256(line.strip().encode("utf-8")).hexdigest()
        if digest not in HISTORICAL.get(name, []):
            yield f"{name}:{number}"


def scan(root: Path):
    found = []
    for name, path in candidates(root):
        data = path.read_bytes()
        if data.startswith((bytes.fromhex("fffe"), bytes.fromhex("feff"))):
            text = data.decode("utf-16")
        elif bytes(1) in data:
            continue
        else:
            text = data.decode("utf-8-sig", errors="replace")
        found.extend(violations(name, text))
    return found


def self_test():
    assert not list(violations("README.md", CANONICAL))
    for value in (OLD_HOST, OLD_HOST.upper(), OLD_PATH, OLD_PATH.replace("/", "%2F"),
                  OLD_PATH.replace("/", chr(92)), OLD_PATH.replace("/", "%252F")):
        assert list(violations("README.md", value)) == ["README.md:1"]
    assert list(violations("CHANGELOG.md", OLD_HOST)) == ["CHANGELOG.md:1"]


def main():
    self_test()
    found = scan(ROOT)
    if found:
        for location in found:
            print(f"Obsolete ZeTer OS web destination: {location}")
        print(f"Use {CANONICAL}")
        return 1
    print(f"Web URL guard: PASS ({CANONICAL})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
