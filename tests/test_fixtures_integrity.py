"""Integrity tests verifying manifest/gold separation and selector replay slices."""

from __future__ import annotations

import json

from demo.baselines import narrow_candidates_via_ast
from demo.corpus import default_fixtures_dir, load_input_manifest


def test_input_manifest_contains_no_gold_fields() -> None:
    fixtures_dir = default_fixtures_dir()
    raw = json.loads((fixtures_dir / "manifest.json").read_text(encoding="utf-8"))
    forbidden = {
        "expected_status",
        "expected_path",
        "expected_answer",
        "acceptable_evidence",
        "cheaper_baseline_expected_winner",
    }
    for case in raw["cases"]:
        assert forbidden.isdisjoint(case.keys())


def test_selector_replay_spans_stay_inside_ast_fixed_candidates() -> None:
    fixtures_dir = default_fixtures_dir()
    manifest = load_input_manifest(fixtures_dir)
    replay = json.loads((fixtures_dir / "selector_replay.json").read_text(encoding="utf-8"))
    assert replay["replay_label"] == "synthetic fixture replay"

    for case in manifest.cases:
        candidates, _, _ = narrow_candidates_via_ast(manifest, case)
        by_path = {d.path: d for d in candidates}
        entry = replay["cases"][case.case_id]
        if entry["status"] == "answered":
            assert entry["path"] in by_path
            doc = by_path[entry["path"]]
            s, e = entry["start"], entry["end"]
            assert 0 <= s < e <= len(doc.text)
            assert doc.text[s:e] == entry["quoted_text"]
        else:
            assert entry["path"] is None
            assert entry["start"] is None
            assert entry["end"] is None
            assert entry["quoted_text"] is None
