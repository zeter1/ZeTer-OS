"""Offline localization source validation, deterministic runtime generation and debt audit.

No launcher imports, network, browser profile or user data.
"""
from __future__ import annotations

import argparse
import ast
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import sys
import unicodedata

ROOT = Path(__file__).resolve().parents[1]
LOCALES = ROOT / "locales"
RUNTIME = ROOT / "app/js/core/localization-utils.js"
BASELINE = ROOT / "tools/localization-audit-baseline.json"
CODES = ("ru", "en", "es", "pt", "pl", "de", "fr", "zh-CN", "ja", "ko", "ar", "cs", "kk")
CATEGORIES = {
    "ru": "one few many other", "en": "one other", "es": "one many other",
    "pt": "one many other", "pl": "one few many other", "de": "one other",
    "fr": "one many other", "zh-CN": "other", "ja": "other", "ko": "other",
    "ar": "zero one two few many other", "cs": "one few many other", "kk": "one other",
}
BEGIN = "  // BEGIN GENERATED LOCALE DATA"
END = "  // END GENERATED LOCALE DATA"
PARAM = re.compile(r"\{([a-zA-Z][a-zA-Z0-9_]*)\}")
KEY = re.compile(r"[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+")
CYRILLIC = re.compile(r"[А-Яа-яЁё]")
LEGACY_BREAK = "legacy.welcome_to"


def unique_pairs(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"duplicate JSON key: {key}")
        result[key] = value
    return result


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique_pairs)


def dump(value):
    return json.dumps(value, ensure_ascii=False, indent=2) + "\n"


def write(path, content):
    data = content.encode("utf-8")
    if not path.exists() or path.read_bytes() != data:
        path.write_bytes(data)


def validate_string(key, value):
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{key}: empty or non-string translation")
    if "\ufffd" in value or any(unicodedata.category(c) in {"Cc", "Cs", "Co"} and c not in "\n\t" for c in value):
        raise ValueError(f"{key}: invalid character")
    # Translations are plain text. The one historical welcome heading allows only a line break.
    plain = value.replace("<br>", "") if key == LEGACY_BREAK else value
    if "<" in plain or ">" in plain:
        raise ValueError(f"{key}: unexpected markup")
    if "{" in PARAM.sub("", value) or "}" in PARAM.sub("", value):
        raise ValueError(f"{key}: malformed parameter")
    return set(PARAM.findall(value))


def load_catalogs():
    expected = {f"{code}.json" for code in CODES}
    actual = {p.name for p in LOCALES.glob("*.json")}
    if actual != expected:
        raise ValueError(f"locale files missing={expected-actual}, extra={actual-expected}")
    catalogs = {code: read_json(LOCALES / f"{code}.json") for code in CODES}
    base = catalogs["ru"]
    if not isinstance(base, dict) or not base:
        raise ValueError("empty base catalog")
    for code, values in catalogs.items():
        if not isinstance(values, dict):
            raise ValueError(f"{code}: catalog must be a JSON object")
        if values.keys() != base.keys():
            raise ValueError(f"{code}: missing/extra keys {base.keys()-values.keys()} / {values.keys()-base.keys()}")
    for key, reference in base.items():
        if not KEY.fullmatch(key):
            raise ValueError(f"invalid semantic key: {key}")
        if isinstance(reference, dict):
            if "other" not in reference:
                raise ValueError(f"{key}: missing base other")
            params = validate_string(key, reference["other"])
            if "count" not in params:
                raise ValueError(f"{key}: plural must have count parameter")
        else:
            params = validate_string(key, reference)
        for code, values in catalogs.items():
            value = values[key]
            if isinstance(reference, dict):
                if not isinstance(value, dict) or set(value) != set(CATEGORIES[code].split()):
                    raise ValueError(f"{code}/{key}: incorrect plural forms")
                forms = value.values()
            else:
                forms = [value]
            for form in forms:
                if validate_string(key, form) != params:
                    raise ValueError(f"{code}/{key}: parameter mismatch")
    aliases = [v for k, v in base.items() if k.startswith("legacy.")]
    if any(not isinstance(v, str) for v in aliases) or len(aliases) != len(set(aliases)):
        raise ValueError("duplicate or invalid legacy phrase")
    collisions = sorted(set(aliases) & base.keys())
    if collisions:
        raise ValueError(f"legacy phrase collides with message key: {collisions}")
    if any(PARAM.search(alias) for alias in aliases):
        raise ValueError("legacy aliases must not contain parameters")
    return catalogs


def render(catalogs):
    # JSON values, not executable locale files. Embedded in the existing core to work on
    # file://, pywebview, browser/PWA and VM fixtures without fetch or asynchronous boot.
    rows = [[key, *[catalogs[code][key] for code in CODES]] for key in catalogs["ru"]]
    encoded = ",\n".join("    " + json.dumps(row, ensure_ascii=True, separators=(",", ":")) for row in rows)
    return BEGIN + "\n  const messageRows = [\n" + encoded + "\n  ];\n" + END


def replace_generated_catalog(source, catalogs):
    # Match exactly one pair of standalone marker lines, in order, before writing.
    begins = list(re.finditer(r"^" + re.escape(BEGIN) + r"$", source, re.M))
    ends = list(re.finditer(r"^" + re.escape(END) + r"$", source, re.M))
    if (source.count(BEGIN) != 1 or source.count(END) != 1
            or len(begins) != 1 or len(ends) != 1
            or begins[0].end() >= ends[0].start()):
        raise ValueError("generated catalog markers must be unique, standalone and ordered")
    return source[:begins[0].start()] + render(catalogs) + source[ends[0].end():]


def migrate(source):
    # One-time migration only; never overwrite existing dictionaries.
    if LOCALES.exists():
        raise ValueError("locales already exist; migration refused")
    match = re.search(r"  const catalog = new Map\(\x60([\s\S]*?)\x60\.split.*?  \}\)\);", source, re.S)
    if not match:
        raise ValueError("legacy table not found")
    catalogs = {code: {} for code in CODES}
    seen = set()
    for line in match[1].splitlines():
        values = line.split("|")
        if len(values) != len(CODES) or values[0] in seen:
            raise ValueError("invalid legacy row")
        seen.add(values[0])
        slug = unicodedata.normalize("NFKD", values[1]).encode("ascii", "ignore").decode().lower()
        slug = re.sub(r"[^a-z0-9]+", "_", slug).strip("_")
        slug = "_".join(slug.split("_")[:9])
        if not slug or not slug[0].isalpha():
            slug = "text_" + slug
        key = "legacy." + slug
        if "<br>" in values[0]:
            key = LEGACY_BREAK
        if key in catalogs["ru"]:
            key += "_" + hashlib.sha256(values[0].encode()).hexdigest()[:10]
        for code, value in zip(CODES, values):
            catalogs[code][key] = value
    LOCALES.mkdir()
    for code, values in catalogs.items():
        write(LOCALES / f"{code}.json", dump(values))
    return source[:match.start()] + render(catalogs) + source[match.end():]


# Conservative candidate discovery, not a JS parser or proof of rendering.
# Report exact Russian literals, static HTML text/attributes and Python string constants;
# dynamic fragments, user defaults and non-interface diagnostics need human triage.
JS_LITERAL = re.compile(r"""(?:"([^"\\\n]*(?:\\.[^"\\\n]*)*)"|'([^'\\\n]*(?:\\.[^'\\\n]*)*)')""")
HTML_TEXT = re.compile(r">([^<>{}\n]{2,400})<")
HTML_ATTR = re.compile(r"""(?:title|aria-label|placeholder|alt)\s*=\s*["']([^"'{}\n]+)["']""")
JS_TEMPLATE = re.compile(r"\x60([^\x60\n]{2,300})\x60")


def candidates(path):
    source = path.read_text(encoding="utf-8-sig")
    found = set()
    if path.suffix == ".py":
        for node in ast.walk(ast.parse(source)):
            if isinstance(node, ast.Constant) and isinstance(node.value, str):
                found.add(node.value)
    else:
        for regex in (HTML_TEXT, HTML_ATTR, JS_TEMPLATE):
            found.update(m[1] for m in regex.finditer(source))
        if path.suffix == ".js":
            found.update(m[1] if m[1] is not None else m[2] for m in JS_LITERAL.finditer(source))
    return sorted({v.strip() for v in found if 2 <= len(v.strip()) <= 500 and CYRILLIC.search(v)
                   and "\n" not in v and not v.strip().startswith(("//", "#"))})


def audit(catalogs):
    # Exclude generated data and non-runtime trees (data, work, legacy, docs, tools).
    paths = sorted([*ROOT.glob("app/**/*.js"), *ROOT.glob("app/**/*.html"), *ROOT.glob("*.py")])
    known = {value for value in catalogs["ru"].values() if isinstance(value, str)}
    files = {}
    debt = {}
    referenced = set()
    all_candidates = set()
    semantic_keys = {key for key in catalogs["ru"] if not key.startswith("legacy.")}
    for path in paths:
        if path == RUNTIME:
            continue
        name = path.relative_to(ROOT).as_posix()
        source = path.read_text(encoding="utf-8-sig")
        # A literal key occurrence is an approximate usage signal, not proof of rendering.
        keys_here = {key for key in semantic_keys if f'"{key}"' in source or f"'{key}'" in source}
        referenced.update(keys_here)
        values = candidates(path)
        all_candidates.update(values)
        missing = [v for v in values if v not in known]
        if values:
            files[name] = {"candidates": len(values), "exact_catalog_matches": len(values)-len(missing),
                           "exact_match_percent": round(100*(len(values)-len(missing))/len(values), 2),
                           "semantic_keys": sorted(keys_here), "unknown": missing}
        if missing:
            debt[name] = sorted(hashlib.sha256(v.encode("utf-8")).hexdigest() for v in missing)
    # Legacy aliases can also be reached dynamically (e.g. application catalog names).
    # Keep these in the report only, not a hard failure.
    unreferenced_legacy = sorted(key for key, value in catalogs["ru"].items()
                                 if key.startswith("legacy.") and value not in all_candidates)
    return files, debt, sorted(semantic_keys-referenced), unreferenced_legacy


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--migrate-legacy", action="store_true")
    parser.add_argument("--write", action="store_true", help="Regenerate embedded catalog")
    parser.add_argument("--accept-baseline", action="store_true", help="Explicitly record current untranslated candidates")
    parser.add_argument("--report", type=Path, help="Write detailed JSON report")
    args = parser.parse_args()
    source = RUNTIME.read_text(encoding="utf-8")
    if args.migrate_legacy:
        source = migrate(source)
        write(RUNTIME, source)
    catalogs = load_catalogs()
    expected = replace_generated_catalog(source, catalogs)
    if args.write:
        write(RUNTIME, expected)
    elif source != expected:
        raise ValueError("runtime catalog stale: run python tools/check_localization.py --write")
    files, debt, unused_semantic, unused_legacy = audit(catalogs)
    if args.accept_baseline:
        write(BASELINE, dump(debt))
    baseline = read_json(BASELINE) if BASELINE.exists() else {}
    new = {name: sorted(set(items)-set(baseline.get(name, []))) for name, items in debt.items()}
    new = {name: items for name, items in new.items() if items}
    count = len(catalogs["ru"])
    total = sum(v["candidates"] for v in files.values())
    matched = sum(v["exact_catalog_matches"] for v in files.values())
    report = {"catalog": {code: {"keys": len(values), "expected": count, "percent": 100.0} for code, values in catalogs.items()},
              "candidate_totals": {"total": total, "exact_matches": matched, "unknown": total-matched},
              "files": files, "new_untranslated_candidates": new,
              "unreferenced_semantic_keys": unused_semantic, "unreferenced_legacy_candidates": unused_legacy,
              "limitations": "Static candidates, not proof of UI coverage; Python/JS diagnostics and user defaults may be included."}
    if args.report:
        write(args.report, dump(report))
    if unused_semantic:
        raise ValueError(f"unreferenced semantic keys: {unused_semantic}")
    if new:
        for name, hashes in new.items():
            values = [v for v in files[name]["unknown"] if hashlib.sha256(v.encode()).hexdigest() in hashes]
            print(f"{name}: {values!r}")
        raise ValueError("new untranslated candidates; localize or explicitly review baseline")
    print(f"localization: {count} keys x {len(CODES)} locales; {matched}/{total} exact static candidates; {total-matched} baseline debt; no new candidates")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, OSError, SyntaxError) as error:
        print(f"localization error: {error}", file=sys.stderr)
        sys.exit(1)
