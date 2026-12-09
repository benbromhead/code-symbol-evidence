"""Fixture repository loader for unlabelled benchmark inputs.

Reads only fixtures/manifest.json and fixtures/repo/*; gold labels live separately
in fixtures/gold.json and are never loaded here.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .receipts import compute_text_sha256, normalize_text

ARMS = ("lexical-grep", "ast-structural", "ast-plus-selector")


@dataclass(frozen=True)
class RepoFile:
    """Normalized source file pinned to an immutable repository revision and SHA-256."""

    source_id: str
    repo: str
    commit: str
    path: str
    language: str
    scope: str
    is_generated: bool
    sha256: str
    text: str


@dataclass(frozen=True)
class TaskCase:
    """Unlabelled benchmark task case passed to search arms."""

    case_id: str
    category_group: str
    subcategory: str
    question: str
    lexical_pattern: str
    ast_query: dict[str, Any]
    fallback_scope_prefix: str


@dataclass(frozen=True)
class InputManifest:
    """Unlabelled repository manifest: pinned files and task questions."""

    fixture_id: str
    description: str
    repo: str
    commit: str
    text_normalization: str
    files: tuple[RepoFile, ...]
    files_by_path: dict[str, RepoFile]
    files_by_source_id: dict[str, RepoFile]
    cases: tuple[TaskCase, ...]


def default_fixtures_dir() -> Path:
    """Locate the repository fixtures/ directory (works for editable and wheel installs)."""
    pkg_adjacent = Path(__file__).resolve().parent.parent / "fixtures"
    if pkg_adjacent.is_dir():
        return pkg_adjacent
    cwd_fixtures = Path.cwd() / "fixtures"
    if cwd_fixtures.is_dir():
        return cwd_fixtures
    raise FileNotFoundError(
        f"Could not locate fixtures/ directory at {pkg_adjacent} or {cwd_fixtures}"
    )


def load_input_manifest(fixtures_dir: Path | None = None) -> InputManifest:
    """Load fixtures/manifest.json and verify every fixture file SHA-256 digest."""
    base = fixtures_dir if fixtures_dir is not None else default_fixtures_dir()
    data = json.loads((base / "manifest.json").read_text(encoding="utf-8"))
    repo_name = str(data["repo"])
    commit = str(data["commit"])

    files: list[RepoFile] = []
    for item in data["files"]:
        rel_path = str(item["path"])
        raw_text = (base / "repo" / rel_path).read_text(encoding="utf-8")
        normalized = normalize_text(raw_text)
        actual_sha = compute_text_sha256(normalized)
        expected_sha = str(item["sha256"])
        if actual_sha != expected_sha:
            raise ValueError(
                f"SHA-256 mismatch for {rel_path}: expected {expected_sha}, got {actual_sha}"
            )
        files.append(
            RepoFile(
                source_id=str(item["source_id"]),
                repo=repo_name,
                commit=commit,
                path=rel_path,
                language=str(item["language"]),
                scope=str(item["scope"]),
                is_generated=bool(item["is_generated"]),
                sha256=actual_sha,
                text=normalized,
            )
        )

    files_sorted = tuple(sorted(files, key=lambda f: f.path))
    cases = tuple(
        TaskCase(
            case_id=str(c["case_id"]),
            category_group=str(c["category_group"]),
            subcategory=str(c["subcategory"]),
            question=str(c["question"]),
            lexical_pattern=str(c["lexical_pattern"]),
            ast_query=dict(c["ast_query"]),
            fallback_scope_prefix=str(c["fallback_scope_prefix"]),
        )
        for c in data["cases"]
    )

    return InputManifest(
        fixture_id=str(data["fixture_id"]),
        description=str(data["description"]),
        repo=repo_name,
        commit=commit,
        text_normalization=str(data["text_normalization"]),
        files=files_sorted,
        files_by_path={f.path: f for f in files_sorted},
        files_by_source_id={f.source_id: f for f in files_sorted},
        cases=cases,
    )
