# code-symbol-evidence

Know **when fast local AST search already solves a code-navigation question for free** (finding definitions, call sites, and signatures) vs. **when cross-file business-logic questions actually benefit from an `osp-gen1` lookup pass**.

**Live Demo:** [https://benbromhead.github.io/code-symbol-evidence/](https://benbromhead.github.io/code-symbol-evidence/) (shows live `osp-gen1` run results by default, with a toggle for the offline synthetic fixture replay and an interactive AST vs. cross-file lookup explorer).

## What It Shows

Across a 6-file Python + TypeScript repository (`payflow-service`) with duplicated symbols, generated stubs, and cross-file billing policies, three approaches are evaluated separately on **Pattern** (syntax navigation) vs. **Semantic** (cross-file business logic) questions:

1. **`lexical-grep`:** Plain regex search. Gets tripped up by generated stubs, comments, and wrong scopes (`0/3` pattern, `1/3` semantic).
2. **`ast-structural`:** Fast local Python `ast` + comment-stripped TypeScript search. **Wins all 3 pattern cases (`3/3`) for free with zero AI calls**, but stops at the entry symbol (`src/billing/discount.py`) when the actual business rule lives in an imported policy file (`1/3` semantic).
3. **`ast-plus-selector`:** Uses AST search + local import resolution to shortlist 1–2 files, then runs an `osp-gen1` lookup pass over just those files. Unnecessary overhead on pattern tasks, and **wins all 3 cross-file semantic cases (`3/3`)** by pulling the real billing policy lines out of `src/billing/policy.py` and abstaining cleanly when a rule does not exist.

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

## How `osp-gen1` is used

`code-symbol-evidence` pairs local AST search with `osp-gen1` only on the narrowed candidate files, making it obvious when fast local AST search already wins and when cross-file business logic needs an AI lookup pass:

1. **Input:** Local AST search locates the entry symbol, skips generated stubs, and follows local imports to narrow the repository down to 1–2 source files. Those files and the user's question are sent to `POST /v1/extract` (`model="osp-gen1"`, `effort="auto"`, `return_evidence=true`).
2. **Focused lookup:** `osp-gen1` pulls out the specific code lines across those candidate files that answer the question, or abstains (`empty`) when the requested rule does not exist.
3. **Pattern vs. Semantic split:** Every cited excerpt is checked locally against the source file and scored separately on **Pattern** vs. **Semantic** questions — letting local AST win syntax lookups (`3/3`) with zero AI calls, while `osp-gen1` solves the cross-file policy questions (`3/3`) where AST stops at the entry function.

## Measured `osp-gen1` performance (2026-12-09)

All live metrics below come directly from [`examples/live_osp_gen1_report.json`](examples/live_osp_gen1_report.json) (6 sequential calls to `POST /v1/extract`, `model=osp-gen1`, `effort=auto`, `return_evidence=true`). Character counts measure text length and are **not** equated to unmeasured downstream LLM tokens.

| Metric | Measured Value (`ast-plus-selector`) | Baseline Comparison / Notes |
| --- | --- | --- |
| **Endpoint & calls** | 6 calls to `POST /v1/extract` (12 total tool calls) | `ast-structural` & `lexical-grep`: 0 API calls (6 local tool calls each) |
| **Live score** | **5/6 overall** (**2/3** pattern, **3/3** semantic) | `ast-structural`: **4/6** (**3/3** pattern, **1/3** semantic) · `lexical-grep`: **1/6** (**0/3** pattern, **1/3** semantic) |
| **Verified citations** | **5/5 (100%)** match source lines | 0 mismatched citations; 1 clean abstention on `case-06-semantic-absent-tax-exemption` |
| **Measured input tokens** | **3,856 tokens** (771.2 / success) | 1,667 pattern + 2,189 semantic (`null` on local baselines) |
| **Measured USD cost** | **$0.000116** (`$0.00011568` total) | `$0.000050` pattern + `$0.000066` semantic |
| **Provider compute vs. E2E latency** | **458.0 ms** provider (`76.3 ms`/call) vs. **6.59 s** E2E (`1,097.7 ms`/call) | Local baselines: `0.6 ms` (`lexical-grep`) / `1.8 ms` (`ast-structural`) total |
| **Lookup input footprint** | **13,688** input chars across 6 calls | 5,867 pattern + 7,821 semantic (character counts, not downstream LLM tokens) |

### Arm-by-Arm Breakdown (`examples/live_osp_gen1_report.json`)

| Arm | Pattern (3) | Semantic (3) | Overall (6) | Verified Citations | Symbol-Only Misses | Tool Calls | AI Calls | Input Tokens | Cost (USD) | Provider Latency |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `lexical-grep` | 0/3 | 1/3 | **1/6** | 5/5 | 0 | 6 | 0 | `null` | `null` | `null` |
| `ast-structural` | **3/3** | 1/3 | **4/6** | 5/5 | 2 | 6 | 0 | `null` | `null` | `null` |
| `ast-plus-selector` | 2/3 | **3/3** | **5/6** | 5/5 | 0 | 12 | 6 | **3,856** | **$0.000116** | **458.0 ms** (6.59 s e2e) |

- **Pattern split (`ast-structural` wins 3/3 with 0 AI calls):** local AST search answers all 3 syntax/call-site questions directly for free, while live `osp-gen1` has an honest miss on `case-01-pattern-legacy-call` (cites enclosing `charge_invoice` on `L32` instead of `legacy_charge(...)` on `L46`).
- **Semantic split (`ast-plus-selector` wins 3/3 vs. 1/3 AST-only):** live `osp-gen1` extracts the cross-file billing policy lines in `src/billing/policy.py` (`L25` and `L36`) where `ast-structural` stops at entry symbols in `src/billing/discount.py`, and abstains cleanly on `case-06`.
- Full archived outputs: [`examples/live_osp_gen1_output.txt`](examples/live_osp_gen1_output.txt) and [`examples/live_osp_gen1_report.json`](examples/live_osp_gen1_report.json).

## Sample Output (Offline Synthetic Fixture Replay)

> **Note:** The summary below uses real deterministic `lexical-grep` and `ast-structural` baselines paired with an offline synthetic fixture replay for the lookup stage (`--mode fixture`, live API not run).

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
