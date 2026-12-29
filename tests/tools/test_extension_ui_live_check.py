"""Unit tests for tools/extension_ui_live_check.py: the judge of a report and the scratch build's engine patch.

    python3 -m unittest discover -s tests/tools
"""
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "tools"))
import extension_ui_live_check as eul  # noqa: E402

FILTER_PLUS = {
    "mode": "filter", "htmlFilter": "invert(1) hue-rotate(180deg)", "buttonFilter": eul.REVERSED, "frameFilter": eul.REVERSED,
    "hostFilters": ["none", "none"], "buttonRect": eul.BUTTON_AT, "popoverOpen": True, "styles": [1, 1],
}
DYNAMIC = {**FILTER_PLUS, "mode": "dynamic", "htmlFilter": "none", "buttonFilter": "none", "frameFilter": "none", "styles": [0, 0]}


class JudgeTests(unittest.TestCase):
    def test_good_reports_pass(self):
        self.assertEqual(eul.judge(FILTER_PLUS, "cssFilter"), [])
        self.assertEqual(eul.judge(DYNAMIC, "dynamicTheme"), [])

    def test_filter_plus_without_the_rule_fails(self):
        report = {**FILTER_PLUS, "buttonFilter": "none", "styles": [0, 1]}
        problems = eul.judge(report, "cssFilter")
        self.assertEqual(len(problems), 2)

    def test_a_filter_on_a_host_or_a_moved_button_fails(self):
        report = {**FILTER_PLUS, "hostFilters": [eul.REVERSED, "none"], "buttonRect": [0, 994, 31, 18]}
        self.assertEqual(len(eul.judge(report, "cssFilter")), 2)

    def test_dynamic_must_leave_the_roots_alone(self):
        report = {**DYNAMIC, "frameFilter": eul.REVERSED, "styles": [0, 1]}
        self.assertEqual(len(eul.judge(report, "dynamicTheme")), 2)

    def test_a_page_in_the_wrong_engine_fails(self):
        self.assertTrue(eul.judge(DYNAMIC, "cssFilter"))
        self.assertTrue(eul.judge(FILTER_PLUS, "dynamicTheme"))


class ScratchBuildTests(unittest.TestCase):
    def build(self, text: str) -> Path:
        root = Path(tempfile.mkdtemp(prefix="eul-test-"))
        (root / "background").mkdir()
        (root / "background/index.js").write_text(text)
        return root

    def test_patches_only_the_copy(self):
        src = self.build("a\n    engine: ThemeEngine.dynamicTheme,\nb\n")
        copy = eul.scratch_build(src, "cssFilter")
        self.assertIn("engine: ThemeEngine.cssFilter,", (copy / "background/index.js").read_text())
        self.assertIn("engine: ThemeEngine.dynamicTheme,", (src / "background/index.js").read_text())

    def test_refuses_a_build_without_exactly_one_default(self):
        with self.assertRaises(SystemExit):
            eul.scratch_build(self.build("nothing here"), "cssFilter")


if __name__ == "__main__":
    unittest.main()
