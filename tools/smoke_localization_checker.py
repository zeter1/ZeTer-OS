"""Offline regression for the catalog validator; synthetic files only."""
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import check_localization as checker


class LocalizationCheckerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.catalogs = checker.load_catalogs()

    def validate_fixture(self, mutate):
        catalogs = deepcopy(self.catalogs)
        mutate(catalogs)
        with TemporaryDirectory() as folder:
            root = Path(folder)
            for code, values in catalogs.items():
                (root / f"{code}.json").write_text(checker.dump(values), encoding="utf-8")
            with patch.object(checker, "LOCALES", root):
                return checker.load_catalogs()

    def test_valid_catalog(self):
        self.assertEqual(self.validate_fixture(lambda cats: None), self.catalogs)

    def test_alias_collision(self):
        def mutate(cats):
            cats["ru"]["legacy.interface_language"] = "dialog.enter_value"
        with self.assertRaisesRegex(ValueError, "collides"):
            self.validate_fixture(mutate)

    def test_alias_parameter(self):
        def mutate(cats):
            for values in cats.values():
                values["legacy.interface_language"] += " {name}"
        with self.assertRaisesRegex(ValueError, "must not contain parameters"):
            self.validate_fixture(mutate)

    def test_duplicate_alias(self):
        def mutate(cats):
            cats["ru"]["legacy.interface_language"] = cats["ru"]["legacy.language"]
        with self.assertRaisesRegex(ValueError, "duplicate or invalid legacy"):
            self.validate_fixture(mutate)

    def test_duplicate_json_key(self):
        with self.assertRaisesRegex(ValueError, "duplicate JSON key"):
            checker.unique_pairs([("key", 1), ("key", 2)])

    def test_missing_and_malformed_params(self):
        for value in ("No parameter", "{count} {", "{other}"):
            with self.subTest(value=value):
                def mutate(cats):
                    cats["en"]["explorer.folder.item_count"]["one"] = value
                with self.assertRaises(ValueError):
                    self.validate_fixture(mutate)

    def test_wrong_plural_shape(self):
        def mutate(cats):
            cats["ar"]["explorer.folder.item_count"].pop("zero")
        with self.assertRaisesRegex(ValueError, "incorrect plural"):
            self.validate_fixture(mutate)

    def test_generation_is_idempotent_and_preserves_surroundings(self):
        source = "\n".join(("prefix", checker.BEGIN, "old", checker.END, "suffix"))
        expected = "\n".join(("prefix", checker.render(self.catalogs), "suffix"))
        self.assertEqual(checker.replace_generated_catalog(source, self.catalogs), expected)
        self.assertEqual(checker.replace_generated_catalog(expected, self.catalogs), expected)
        runtime = checker.RUNTIME.read_text(encoding="utf-8")
        self.assertEqual(checker.replace_generated_catalog(runtime, self.catalogs), runtime)

    def test_reject_ambiguous_generation_markers(self):
        b, e = checker.BEGIN, checker.END
        for parts in ((b,), (e,), (e,b), (b,b,e), (b,e,e), ("prefix"+b,e),
                      (b,e+" suffix"), (b,e,"comment "+b)):
            with self.subTest(parts=parts):
                with self.assertRaisesRegex(ValueError, "unique, standalone and ordered"):
                    checker.replace_generated_catalog("\n".join(parts), self.catalogs)


if __name__ == "__main__":
    unittest.main()
