"""Deterministic lexical-grep and AST structural baselines, plus AST candidate narrowing.

- lexical-grep: runs real regex search across all repository files (unfiltered by
  comments, string literals, or generated-file markers).
- ast-structural: runs real Python `ast.parse()` and comment-stripped TypeScript
  structural call matching while skipping generated copies and applying scope filters.
- narrow_candidates_via_ast: fixes the deterministic candidate file set (matched AST
  file + local Python relative imports) before optional exact-span selection runs.
"""

from __future__ import annotations

import ast
import hashlib
import re
from dataclasses import dataclass
from pathlib import PurePosixPath

from .corpus import InputManifest, RepoFile, TaskCase
from .receipts import EvidenceReceipt, ast_pos_to_codepoint_offset, build_receipt

GENERATED_MARKERS = ("@generated", "DO NOT EDIT — GENERATED COPY", "DO NOT EDIT - GENERATED COPY")


@dataclass(frozen=True)
class BaselineMatch:
    """Output of a deterministic lexical or structural search baseline."""

    receipt: EvidenceReceipt
    answer: str | None
    matched_file: RepoFile | None
    files_scanned: int
    chars_scanned: int


def _is_generated_file(doc: RepoFile) -> bool:
    if doc.is_generated or doc.path.startswith("generated/"):
        return True
    header = "\n".join(doc.text.splitlines()[:3])
    return any(marker in header for marker in GENERATED_MARKERS)


def run_lexical_grep(manifest: InputManifest, case: TaskCase) -> BaselineMatch:
    """Run a real deterministic regex search across all files in sorted path order."""
    pattern = re.compile(case.lexical_pattern)
    files_scanned = 0
    chars_scanned = 0
    for doc in manifest.files:
        files_scanned += 1
        chars_scanned += len(doc.text)
        match = pattern.search(doc.text)
        if match is not None:
            start, end = match.span()
            quoted = doc.text[start:end]
            receipt = build_receipt(
                status="answered",
                submitted_text=doc.text,
                source_id=doc.source_id,
                repo=doc.repo,
                commit=doc.commit,
                path=doc.path,
                start=start,
                end=end,
                quoted_text=quoted,
            )
            return BaselineMatch(
                receipt=receipt,
                answer=quoted,
                matched_file=doc,
                files_scanned=files_scanned,
                chars_scanned=chars_scanned,
            )

    return BaselineMatch(
        receipt=build_receipt(status="abstained"),
        answer=None,
        matched_file=None,
        files_scanned=files_scanned,
        chars_scanned=chars_scanned,
    )


def _strip_ts_comments_preserving_offsets(text: str) -> str:
    """Replace // and /* ... */ comments with spaces while keeping identical code-point indices."""
    out = list(text)
    n = len(text)
    i = 0
    in_quote: str | None = None
    while i < n:
        ch = text[i]
        if in_quote is not None:
            if ch == "\\" and i + 1 < n:
                i += 2
                continue
            if ch == in_quote:
                in_quote = None
            i += 1
            continue
        if ch in ('"', "'", "`"):
            in_quote = ch
            i += 1
            continue
        if ch == "/" and i + 1 < n and text[i + 1] == "/":
            while i < n and text[i] != "\n":
                out[i] = " "
                i += 1
            continue
        if ch == "/" and i + 1 < n and text[i + 1] == "*":
            out[i] = " "
            out[i + 1] = " "
            i += 2
            while i < n and not (text[i] == "*" and i + 1 < n and text[i + 1] == "/"):
                if text[i] != "\n":
                    out[i] = " "
                i += 1
            if i + 1 < n:
                out[i] = " "
                out[i + 1] = " "
                i += 2
            continue
        i += 1
    return "".join(out)


def _find_py_call_span(doc: RepoFile, symbol: str) -> tuple[int, int] | None:
    tree = ast.parse(doc.text, filename=doc.path)
    for node in ast.walk(tree):
        if isinstance(node, ast.Call):
            func_name: str | None = None
            if isinstance(node.func, ast.Name):
                func_name = node.func.id
            elif isinstance(node.func, ast.Attribute):
                func_name = node.func.attr
            if func_name == symbol and node.end_lineno is not None and node.end_col_offset is not None:
                start = ast_pos_to_codepoint_offset(doc.text, node.lineno, node.col_offset)
                end = ast_pos_to_codepoint_offset(doc.text, node.end_lineno, node.end_col_offset)
                return start, end
    return None


def _find_py_funcdef_header_span(doc: RepoFile, symbol: str) -> tuple[int, int] | None:
    tree = ast.parse(doc.text, filename=doc.path)
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name == symbol:
            start = ast_pos_to_codepoint_offset(doc.text, node.lineno, node.col_offset)
            # Header ends at the colon immediately before the first body statement.
            if node.body:
                first_body_start = ast_pos_to_codepoint_offset(
                    doc.text, node.body[0].lineno, node.body[0].col_offset
                )
                colon_idx = doc.text.rfind(":", start, first_body_start)
                if colon_idx != -1:
                    return start, colon_idx + 1
            end = ast_pos_to_codepoint_offset(
                doc.text,
                node.end_lineno or node.lineno,
                node.end_col_offset or node.col_offset,
            )
            return start, end
    return None


def _find_ts_call_span(doc: RepoFile, symbol: str) -> tuple[int, int] | None:
    masked = _strip_ts_comments_preserving_offsets(doc.text)
    # Exclude TypeScript `declare function <symbol>(...)` declarations; match real call sites.
    pattern = re.compile(rf"(?<!function\s)\b{re.escape(symbol)}\s*\(")
    for match in pattern.finditer(masked):
        start = match.start()
        depth = 0
        i = match.end() - 1
        while i < len(masked):
            if masked[i] == "(":
                depth += 1
            elif masked[i] == ")":
                depth -= 1
                if depth == 0:
                    return start, i + 1
            i += 1
    return None


def run_ast_structural(manifest: InputManifest, case: TaskCase) -> BaselineMatch:
    """Run deterministic AST / structural search respecting scope and skipping generated copies."""
    query = case.ast_query
    kind = str(query["kind"])
    symbol = str(query["symbol"])
    scope_prefix = query.get("scope_prefix")
    exclude_generated = bool(query.get("exclude_generated", True))

    target_lang = "python" if kind.startswith("py_") else "typescript"
    files_scanned = 0
    chars_scanned = 0

    for doc in manifest.files:
        if doc.language != target_lang:
            continue
        if exclude_generated and _is_generated_file(doc):
            continue
        if scope_prefix and not doc.path.startswith(str(scope_prefix)):
            continue

        files_scanned += 1
        chars_scanned += len(doc.text)
        span: tuple[int, int] | None = None
        if kind == "py_call":
            span = _find_py_call_span(doc, symbol)
        elif kind == "py_funcdef_header":
            span = _find_py_funcdef_header_span(doc, symbol)
        elif kind == "ts_call":
            span = _find_ts_call_span(doc, symbol)
        else:
            raise ValueError(f"Unsupported AST query kind: {kind!r}")

        if span is not None:
            start, end = span
            quoted = doc.text[start:end]
            receipt = build_receipt(
                status="answered",
                submitted_text=doc.text,
                source_id=doc.source_id,
                repo=doc.repo,
                commit=doc.commit,
                path=doc.path,
                start=start,
                end=end,
                quoted_text=quoted,
            )
            return BaselineMatch(
                receipt=receipt,
                answer=quoted,
                matched_file=doc,
                files_scanned=files_scanned,
                chars_scanned=chars_scanned,
            )

    return BaselineMatch(
        receipt=build_receipt(status="abstained"),
        answer=None,
        matched_file=None,
        files_scanned=files_scanned,
        chars_scanned=chars_scanned,
    )


def _resolve_relative_python_imports(
    manifest: InputManifest,
    doc: RepoFile,
) -> list[RepoFile]:
    """Resolve local relative `from .module import ...` imports via Python AST."""
    if doc.language != "python":
        return []
    tree = ast.parse(doc.text, filename=doc.path)
    parent = PurePosixPath(doc.path).parent
    resolved: list[RepoFile] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom) and node.level >= 1 and node.module:
            base = parent
            for _ in range(node.level - 1):
                base = base.parent
            candidate_path = (base / f"{node.module.replace('.', '/')}.py").as_posix()
            imported = manifest.files_by_path.get(candidate_path)
            if imported is not None and not _is_generated_file(imported):
                resolved.append(imported)
    return resolved


def narrow_candidates_via_ast(
    manifest: InputManifest,
    case: TaskCase,
) -> tuple[list[RepoFile], str, BaselineMatch]:
    """Fix the deterministic candidate file set via AST + local imports before selector runs."""
    ast_match = run_ast_structural(manifest, case)
    candidates_by_path: dict[str, RepoFile] = {}

    if ast_match.matched_file is not None:
        candidates_by_path[ast_match.matched_file.path] = ast_match.matched_file
        for imported in _resolve_relative_python_imports(manifest, ast_match.matched_file):
            candidates_by_path[imported.path] = imported
    else:
        for doc in manifest.files:
            if not _is_generated_file(doc) and doc.path.startswith(case.fallback_scope_prefix):
                candidates_by_path[doc.path] = doc

    ordered = [candidates_by_path[p] for p in sorted(candidates_by_path)]
    digest_input = "\n".join(f"{d.path}:{d.sha256}" for d in ordered)
    candidate_set_sha256 = hashlib.sha256(digest_input.encode("utf-8")).hexdigest()
    return ordered, candidate_set_sha256, ast_match
