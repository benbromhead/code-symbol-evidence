# code-symbol-evidence

A small comparison showing the difference between finding the right code symbol and extracting the exact lines that answer a question — letting deterministic AST search win whenever a syntax pattern is enough.

**Live Demo:** [https://benbromhead.github.io/code-symbol-evidence/](https://benbromhead.github.io/code-symbol-evidence/) (displays the live `osp-gen1` run results by default alongside a toggle to inspect the offline synthetic fixture replay and interactive AST/encoding explorer directly in your browser).

## What It Shows

On a 6-file synthetic Python + TypeScript repository (`payflow-service`) with duplicated symbols, generated stubs, and cross-file billing policies, three approaches are evaluated separately on **Pattern** vs **Semantic** tasks:

1. **`lexical-grep`**: deterministic regex search. Hits generated stubs, comments, and wrong scopes (`0/3` pattern, `1/3` semantic).
2. **`ast-structural`**: deterministic Python `ast` + comment-stripped TypeScript search. Wins **all 3 pattern cases (`3/3`) with zero selector calls**, but stops at entry symbols (`src/billing/discount.py`) on cross-file policy questions (`1/3` semantic).
3. **`ast-plus-selector`**: narrows candidates via AST search + local import resolution, then runs exact-span selection on only those files. Adds unnecessary overhead on pattern tasks, and resolves the 2 cross-file policy cases in `src/billing/policy.py` (`3/3` semantic).

All evidence spans use half-open Unicode code-point offsets (`0 <= start < end <= len(text)`), converting Python AST UTF-8 byte columns cleanly on multi-byte/astral characters (`💳`, `—`, `€`, `¥`, `→`).

## Quickstart (100% Offline)

Requires Python 3.11+.

```bash
python3 -m venv .venv && . .venv/bin/activate
pip install -e ".[dev]"

# Run the offline comparison (deterministic baselines + synthetic fixture replay)
python -m demo ast --mode fixture

# Run tests
python -m pytest -q
```

### Optional Live Mode (Lanius API)

To run `ast-plus-selector` against the live Lanius `POST /v1/extract` API while keeping `lexical-grep` and `ast-structural` deterministic locally:

```bash
export LANIUS_API_KEY="your-key-here"
python -m demo ast --mode live --max-calls 6
```

### Web UI

Serve the pre-built static bundle locally or rebuild from `web/` (Node 22+):

```bash
python3 -m http.server 8000 --directory web/dist

# Or rebuild from source:
cd web && npm ci && npm run build
```

## Live `osp-gen1` Run (2026-12-09)

Executed sequentially against `POST /v1/extract` (`model=osp-gen1`, `effort=auto`, `return_evidence=true`) while keeping `lexical-grep` and `ast-structural` deterministic locally:

| Arm | Pattern (3) | Semantic (3) | Overall (6) | Valid Spans | SymOnly | Tool Calls | Selector Calls | Selector Tokens | Cost (USD) | Provider Latency |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `lexical-grep` | 0/3 | 1/3 | **1/6** | 5/5 | 0 | 6 | 0 | `null` | `null` | `null` |
| `ast-structural` | **3/3** | 1/3 | **4/6** | 5/5 | 2 | 6 | 0 | `null` | `null` | `null` |
| `ast-plus-selector` | 2/3 | **3/3** | **5/6** | 5/5 | 0 | 12 | 6 | **3,856** | **$0.000116** | **458.0 ms** (6.59 s e2e) |

- **Pattern split (`ast-structural` wins 3/3 with 0 selector calls):** deterministic AST answers all 3 pattern cases directly, while live `osp-gen1` has an honest miss on `case-01-pattern-legacy-call` (cites enclosing `charge_invoice` on `L32` instead of `legacy_charge(...)` on `L46`).
- **Semantic split (`ast-plus-selector` wins 3/3 vs 1/3 AST-only):** live `osp-gen1` extracts the exact cross-file billing policy lines in `src/billing/policy.py` (`L25` and `L36`) where `ast-structural` stops at entry symbols in `src/billing/discount.py`, and abstains cleanly on `case-06`.
- Full archived outputs: [`examples/live_osp_gen1_output.txt`](examples/live_osp_gen1_output.txt) and [`examples/live_osp_gen1_report.json`](examples/live_osp_gen1_report.json).

## Sample Output (Offline Synthetic Fixture Replay)

> **Note:** The summary below uses real deterministic `lexical-grep` and `ast-structural` baselines paired with an offline synthetic fixture replay for the selector stage (`--mode fixture`, live API not run).

```text
Arm                   Pattern  Semantic  Overall  ValidSpan  SymOnly  ToolCalls  SelCalls  SelChars
---------------------------------------------------------------------------------------------------
lexical-grep              0/3       1/3      1/6        5/5        0          6         0         0
ast-structural            3/3       1/3      4/6        5/5        2          6         0         0
ast-plus-selector         3/3       3/3      6/6        5/5        0         12         6     13688
```

Full captured outputs are in [`examples/fixture_replay_transcript.txt`](examples/fixture_replay_transcript.txt) and [`examples/fixture_replay_results.json`](examples/fixture_replay_results.json).

## Attribution & License

- Informed by public structural code-search work such as `ast-grep` ([devtools.fm episode 88](https://www.devtools.fm/episode/88)) (independent experiment; no affiliation implied).
- **Code:** MIT ([LICENSE](LICENSE)) · **Fixtures & sample outputs:** CC0 1.0 ([DATA_LICENSE.md](DATA_LICENSE.md)).
