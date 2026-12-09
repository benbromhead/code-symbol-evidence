import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Code2,
  FileCode2,
  Filter,
  GitBranch,
  Hash,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { buildCandidateFlow, type CandidateDisposition } from '../lib/candidateFlow';
import { sliceByCodePoints, splitSourceLinesWithCodePointOffsets } from '../lib/encoding';
import type {
  ArmId,
  CaseArmResult,
  DemoDataset,
  ManifestCase,
} from '../types/dataset';

interface RepoCaseExplorerProps {
  dataset: DemoDataset;
  selectedCaseId: string;
  onSelectCase: (caseId: string) => void;
}

const ARM_ORDER: ArmId[] = ['lexical-grep', 'ast-structural', 'ast-plus-selector'];

const ARM_STYLES: Record<
  ArmId,
  {
    label: string;
    shortLabel: string;
    subtitle: string;
    dot: string;
    highlightBg: string;
    highlightBorder: string;
    pillBg: string;
  }
> = {
  'lexical-grep': {
    label: 'Plain text search',
    shortLabel: 'Plain text',
    subtitle: 'Simple regex search — hits comments & generated stubs',
    dot: 'bg-slate-400',
    highlightBg: 'bg-rose-100/90 text-rose-950',
    highlightBorder: 'border-rose-400',
    pillBg: 'bg-slate-100 text-slate-700',
  },
  'ast-structural': {
    label: 'Local AST search (free, no AI)',
    shortLabel: 'Local AST (free)',
    subtitle: 'Local Python/TS parser · skips generated files · 0 AI calls',
    dot: 'bg-emerald-600',
    highlightBg: 'bg-amber-100/90 text-amber-950',
    highlightBorder: 'border-amber-500',
    pillBg: 'bg-emerald-50 text-emerald-800',
  },
  'ast-plus-selector': {
    label: 'AST + osp-gen1 lookup',
    shortLabel: 'AST + osp-gen1',
    subtitle: 'Local AST + imports narrow files → osp-gen1 finds exact logic',
    dot: 'bg-indigo-600',
    highlightBg: 'bg-indigo-100/95 text-indigo-950',
    highlightBorder: 'border-indigo-500',
    pillBg: 'bg-indigo-50 text-indigo-800',
  },
};

const CASE_SHORT_CODES: Record<string, string> = {
  'case-01-pattern-legacy-call': 'Q1',
  'case-02-pattern-ts-fetch-retries': 'Q2',
  'case-03-pattern-scoped-symbol': 'Q3',
  'case-04-semantic-coupon-stacking': 'Q4',
  'case-05-semantic-settlement-floor': 'Q5',
  'case-06-semantic-absent-tax-exemption': 'Q6',
};

function getOutcomeBadge(result: CaseArmResult, cheaperWinner: ArmId | null) {
  if (result.outcome === 'correct_evidence') {
    const isCheaperWinner = cheaperWinner === result.arm;
    const losesOverhead =
      result.arm === 'ast-plus-selector' && cheaperWinner === 'ast-structural';
    return {
      text: isCheaperWinner
        ? 'Correct · Free Winner'
        : losesOverhead
          ? 'Correct · Paid Extra AI Call'
          : 'Correct Answer',
      className: isCheaperWinner
        ? 'bg-emerald-100 text-emerald-900 ring-1 ring-emerald-300'
        : losesOverhead
          ? 'bg-amber-100 text-amber-900 ring-1 ring-amber-300'
          : 'bg-indigo-100 text-indigo-900 ring-1 ring-indigo-300',
      icon: 'check' as const,
    };
  }
  if (result.outcome === 'correct_abstention') {
    const isCheaperWinner = cheaperWinner === result.arm;
    const losesOverhead =
      result.arm === 'ast-plus-selector' && cheaperWinner === 'ast-structural';
    return {
      text: isCheaperWinner
        ? "Correct 'Not found' · Free"
        : losesOverhead
          ? "Correct 'Not found' · Extra AI Call"
          : "Correct 'Not found'",
      className: isCheaperWinner
        ? 'bg-emerald-100 text-emerald-900 ring-1 ring-emerald-300'
        : losesOverhead
          ? 'bg-amber-100 text-amber-900 ring-1 ring-amber-300'
          : 'bg-slate-100 text-slate-800 ring-1 ring-slate-300',
      icon: 'check' as const,
    };
  }
  if (result.found_right_symbol_only) {
    return {
      text: 'Right Symbol, Wrong File/Line',
      className: 'bg-amber-100 text-amber-950 ring-1 ring-amber-300',
      icon: 'warn' as const,
    };
  }
  return {
    text: 'Real quote, wrong file/line',
    className: 'bg-rose-100 text-rose-900 ring-1 ring-rose-300',
    icon: 'fail' as const,
  };
}

function getDispositionBadge(disposition: CandidateDisposition) {
  switch (disposition) {
    case 'ast-match':
      return { label: 'AST Match', cls: 'bg-emerald-100 text-emerald-900' };
    case 'import-resolved':
      return { label: 'ImportFrom Resolved', cls: 'bg-indigo-100 text-indigo-900' };
    case 'fallback-scope':
      return { label: 'Fallback Scope', cls: 'bg-sky-100 text-sky-900' };
    case 'excluded-generated':
      return { label: 'Excluded (Generated)', cls: 'bg-rose-50 text-rose-700' };
    case 'excluded-scope':
      return { label: 'Excluded (Scope)', cls: 'bg-slate-100 text-slate-500' };
  }
}

interface HighlightSegment {
  text: string;
  arm: ArmId | null;
}

function buildLineSegments(
  lineText: string,
  lineStartCp: number,
  spans: Array<{ arm: ArmId; start: number; end: number }>,
): HighlightSegment[] {
  const cps = Array.from(lineText);
  if (cps.length === 0) {
    return [{ text: '', arm: null }];
  }
  // Priority order so ast-plus-selector > ast-structural > lexical-grep when identical spans overlap
  const priority: Record<ArmId, number> = {
    'lexical-grep': 1,
    'ast-structural': 2,
    'ast-plus-selector': 3,
  };

  const charArms: Array<ArmId | null> = new Array(cps.length).fill(null);
  for (let i = 0; i < cps.length; i += 1) {
    const absCp = lineStartCp + i;
    let chosen: ArmId | null = null;
    for (const sp of spans) {
      if (absCp >= sp.start && absCp < sp.end) {
        if (chosen === null || priority[sp.arm] > priority[chosen]) {
          chosen = sp.arm;
        }
      }
    }
    charArms[i] = chosen;
  }

  const segments: HighlightSegment[] = [];
  let curArm = charArms[0];
  let buf = cps[0];
  for (let i = 1; i < cps.length; i += 1) {
    if (charArms[i] === curArm) {
      buf += cps[i];
    } else {
      segments.push({ text: buf, arm: curArm });
      curArm = charArms[i];
      buf = cps[i];
    }
  }
  segments.push({ text: buf, arm: curArm });
  return segments;
}

export function RepoCaseExplorer({
  dataset,
  selectedCaseId,
  onSelectCase,
}: RepoCaseExplorerProps) {
  const { manifest, gold, results, repoFiles } = dataset;

  const selectedCase: ManifestCase =
    manifest.cases.find((c) => c.case_id === selectedCaseId) ?? manifest.cases[0];
  const goldCase = gold.cases[selectedCase.case_id];

  const armResults = useMemo(() => {
    const map = {} as Record<ArmId, CaseArmResult>;
    for (const row of results.cases) {
      if (row.case_id === selectedCase.case_id) {
        map[row.arm] = row;
      }
    }
    return map;
  }, [results.cases, selectedCase.case_id]);

  const cheaperWinRecord = results.cheaper_baseline_wins.find(
    (w) => w.case_id === selectedCase.case_id,
  );
  const cheaperWinner: ArmId | null = cheaperWinRecord?.winner ?? null;

  const candidateFlow = useMemo(
    () =>
      buildCandidateFlow(
        manifest,
        repoFiles,
        selectedCase,
        armResults['ast-structural'],
        armResults['ast-plus-selector'],
      ),
    [manifest, repoFiles, selectedCase, armResults],
  );

  // Default active source file tracks the winning/expected file for the selected case
  const defaultFileForCase =
    armResults['ast-plus-selector']?.cited_path ??
    armResults['ast-structural']?.cited_path ??
    'src/billing/discount.py';

  const [activeFilePath, setActiveFilePath] = useState<string>(defaultFileForCase);
  const [focusedArm, setFocusedArm] = useState<ArmId | null>(null);

  useEffect(() => {
    setActiveFilePath(defaultFileForCase);
    setFocusedArm(null);
  }, [selectedCase.case_id, defaultFileForCase]);

  const activeFileText = repoFiles[activeFilePath] ?? '';
  const activeFileMeta = manifest.files.find((f) => f.path === activeFilePath);
  const sourceLines = useMemo(
    () => splitSourceLinesWithCodePointOffsets(activeFileText),
    [activeFileText],
  );

  // Collect spans on the currently displayed file
  const spansOnActiveFile = useMemo(() => {
    const spans: Array<{ arm: ArmId; start: number; end: number; lines: string }> = [];
    for (const arm of ARM_ORDER) {
      if (focusedArm !== null && focusedArm !== arm) {
        continue;
      }
      const r = armResults[arm];
      if (
        r?.receipt.status === 'answered' &&
        r.receipt.path === activeFilePath &&
        r.receipt.start !== null &&
        r.receipt.end !== null
      ) {
        spans.push({
          arm,
          start: r.receipt.start,
          end: r.receipt.end,
          lines: r.cited_lines ?? '',
        });
      }
    }
    return spans;
  }, [armResults, activeFilePath, focusedArm]);

  // Verify exact code-point slice equality in pure TS
  const sliceVerifications = useMemo(() => {
    return ARM_ORDER.map((arm) => {
      const r = armResults[arm];
      if (
        !r ||
        r.receipt.status !== 'answered' ||
        !r.receipt.path ||
        r.receipt.start === null ||
        r.receipt.end === null
      ) {
        return { arm, verified: null as boolean | null };
      }
      const text = repoFiles[r.receipt.path] ?? '';
      const extracted = sliceByCodePoints(text, r.receipt.start, r.receipt.end);
      return { arm, verified: extracted === r.receipt.quoted_text };
    });
  }, [armResults, repoFiles]);

  const patternCases = manifest.cases.filter((c) => c.category_group === 'pattern');
  const semanticCases = manifest.cases.filter((c) => c.category_group === 'semantic');

  return (
    <section
      aria-label="Try It Yourself: Inspect AST File Narrowing and Quoted Code"
      className="space-y-4 rounded-2xl border border-indigo-200/80 bg-indigo-50/30 p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center rounded-full border border-indigo-200 bg-indigo-100/80 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-800">
              Interactive Sandbox
            </span>
            <h2 className="text-base font-bold tracking-tight text-slate-900">
              Try It Yourself: Inspect AST File Narrowing &amp; Quoted Code
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Runs locally in your browser (no API calls). Click any question below to see how local
            AST filters out generated stubs, follows imports, and compares exact quotes from all
            three setups.
          </p>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
      {/* Header & Question Picker */}
      <div className="border-b border-slate-200 px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-indigo-600" />
            <h3 className="text-sm font-semibold text-slate-900">
              Pick a Question to Inspect
            </h3>
          </div>
          <span className="text-xs text-slate-500">
            Click any question to inspect file filtering and exact quotes
          </span>
        </div>

        {/* Grouped Question Pills */}
        <div className="mt-3 grid grid-cols-1 gap-2.5 lg:grid-cols-2">
          <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/40 p-2">
            <div className="mb-1.5 flex items-center justify-between px-1 text-[11px] font-semibold uppercase tracking-wide text-emerald-800">
              <span>Structural Questions (Local AST Wins 3/3 · 0 AI Calls)</span>
            </div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
              {patternCases.map((c) => {
                const isSelected = c.case_id === selectedCase.case_id;
                return (
                  <button
                    key={c.case_id}
                    type="button"
                    onClick={() => onSelectCase(c.case_id)}
                    className={`rounded-lg border px-2.5 py-2 text-left transition ${
                      isSelected
                        ? 'border-emerald-600 bg-white shadow-xs ring-1 ring-emerald-500/40'
                        : 'border-slate-200/80 bg-white/75 hover:border-emerald-300 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono text-[11px] font-bold text-slate-900">
                        {CASE_SHORT_CODES[c.case_id] ?? c.case_id.slice(0, 7).toUpperCase()}
                      </span>
                      <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                        Local AST Wins
                      </span>
                    </div>
                    <div className="mt-1 truncate text-[11px] text-slate-600">
                      {c.ast_query.symbol}()
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-lg border border-indigo-200/80 bg-indigo-50/40 p-2">
            <div className="mb-1.5 flex items-center justify-between px-1 text-[11px] font-semibold uppercase tracking-wide text-indigo-900">
              <span>Cross-File Business Logic (3 Questions)</span>
            </div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
              {semanticCases.map((c) => {
                const isSelected = c.case_id === selectedCase.case_id;
                const isAbsent = gold.cases[c.case_id]?.expected_status === 'abstained';
                return (
                  <button
                    key={c.case_id}
                    type="button"
                    onClick={() => onSelectCase(c.case_id)}
                    className={`rounded-lg border px-2.5 py-2 text-left transition ${
                      isSelected
                        ? 'border-indigo-600 bg-white shadow-xs ring-1 ring-indigo-500/40'
                        : 'border-slate-200/80 bg-white/75 hover:border-indigo-300 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono text-[11px] font-bold text-slate-900">
                        {CASE_SHORT_CODES[c.case_id] ?? c.case_id.slice(0, 7).toUpperCase()}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          isAbsent
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-indigo-100 text-indigo-800'
                        }`}
                      >
                        {isAbsent ? "Free 'Not found'" : 'osp-gen1 Wins'}
                      </span>
                    </div>
                    <div className="mt-1 truncate text-[11px] text-slate-600">
                      {c.case_id.includes('coupon')
                        ? 'coupon stacking'
                        : c.case_id.includes('floor')
                          ? 'settlement floor'
                          : 'missing VAT rule'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Selected Case Question & Query Spec */}
      <div className="border-b border-slate-200 bg-slate-50/70 px-5 py-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-4xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-bold text-slate-900">
                {CASE_SHORT_CODES[selectedCase.case_id] ?? selectedCase.case_id}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                  selectedCase.category_group === 'pattern'
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-indigo-100 text-indigo-800'
                }`}
              >
                {selectedCase.category_group === 'pattern' ? 'Structural' : 'Cross-file logic'}
              </span>
              <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                {selectedCase.subcategory.replace(/_/g, ' ')}
              </span>
            </div>
            <p className="mt-1.5 text-sm font-medium text-slate-900">{selectedCase.question}</p>
            <p className="mt-1 text-xs text-slate-600">
              <strong className="text-slate-800">Reference answer:</strong>{' '}
              {goldCase.expected_status === 'abstained'
                ? "Should say 'Not found' (this feature does not exist in the codebase)."
                : `${goldCase.expected_answer} (${goldCase.expected_path})`}
            </p>
          </div>
          <div className="flex flex-col gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-[11px] text-slate-700">
            <div>
              <span className="text-slate-400">regex: </span>
              <span>{selectedCase.lexical_pattern}</span>
            </div>
            <div>
              <span className="text-slate-400">ast:   </span>
              <span className="text-emerald-800">{selectedCase.ast_query.ast_grep_pattern}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Side-by-Side 3-Setup Comparison */}
      <div className="border-b border-slate-200 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Side-by-Side Quoted Lines Comparison
          </h3>
          {focusedArm && (
            <button
              type="button"
              onClick={() => setFocusedArm(null)}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-800"
            >
              Showing only {ARM_STYLES[focusedArm].label} highlight · Show all setups
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          {ARM_ORDER.map((arm) => {
            const r = armResults[arm];
            const style = ARM_STYLES[arm];
            const badge = getOutcomeBadge(r, cheaperWinner);
            const verifiedEntry = sliceVerifications.find((v) => v.arm === arm);
            const canInspect = r.cited_path !== null;

            return (
              <div
                key={arm}
                className={`flex flex-col justify-between rounded-xl border p-3.5 transition ${
                  focusedArm === arm
                    ? 'border-indigo-400 bg-indigo-50/20 ring-1 ring-indigo-300'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${style.dot}`} />
                        <span className="text-xs font-bold text-slate-900">{style.label}</span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500">{style.subtitle}</p>
                    </div>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${badge.className}`}
                    >
                      {badge.icon === 'check' && <CheckCircle2 className="h-3 w-3" />}
                      {badge.icon === 'warn' && <ShieldAlert className="h-3 w-3" />}
                      {badge.icon === 'fail' && <XCircle className="h-3 w-3" />}
                      {badge.text}
                    </span>
                    {verifiedEntry?.verified && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                        <ShieldCheck className="h-3 w-3 text-emerald-600" />
                        Exact quote
                      </span>
                    )}
                  </div>

                  {/* Quote Metadata */}
                  <div className="mt-3 space-y-1 rounded-lg bg-slate-50 p-2.5 font-mono text-[11px] text-slate-700">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-sans text-slate-500">Quoted:</span>
                      <span className="truncate font-semibold text-slate-900">
                        {r.cited_path ? `${r.cited_path}:${r.cited_lines}` : "Said 'Not found'"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-sans text-slate-500">Calls / sent to osp-gen1:</span>
                      <span>
                        {r.tool_calls} tool · {r.selector_calls} AI · {r.selector_input_chars} ch
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-sans text-slate-500">Tokens / cost:</span>
                      <span
                        className={
                          r.selector_tokens !== null
                            ? 'font-semibold text-emerald-700'
                            : 'text-slate-500'
                        }
                      >
                        {r.selector_tokens !== null
                          ? `${r.selector_tokens} tok · $${(r.measured_cost ?? 0).toFixed(6)}${
                              r.provider_latency_ms !== null
                                ? ` · ${r.provider_latency_ms.toFixed(0)} ms`
                                : ''
                            }`
                          : '—'}
                      </span>
                    </div>
                  </div>

                  {/* Quoted Receipt Snippet */}
                  <div className="mt-2.5">
                    {r.receipt.quoted_text ? (
                      <pre className="code-scroll max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-slate-200 bg-slate-900/95 p-2.5 font-mono text-[10.5px] leading-relaxed text-slate-100">
                        <code>{r.receipt.quoted_text}</code>
                      </pre>
                    ) : (
                      <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-4 text-center text-xs text-slate-500">
                        Cleanly said &apos;Not found&apos; — no lines quoted.
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5">
                  <span className="text-[11px] text-slate-500">
                    Quote check:{' '}
                    <strong>
                      {r.valid_span === null
                        ? "Said 'Not found'"
                        : r.valid_span
                          ? 'Exact quote'
                          : 'Mismatch'}
                    </strong>
                  </span>
                  {canInspect ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (r.cited_path) {
                          setActiveFilePath(r.cited_path);
                          setFocusedArm((prev) => (prev === arm ? null : arm));
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-800 transition hover:bg-indigo-100 hover:text-indigo-900"
                    >
                      <Code2 className="h-3 w-3" />
                      {focusedArm === arm ? 'Highlighting in Source' : 'Highlight in Source'}
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-400">No lines to inspect</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Bottom Split: Candidate-Set Narrowing + Live Source Code Viewer */}
      <div className="grid grid-cols-1 divide-y divide-slate-200 lg:grid-cols-12 lg:divide-x lg:divide-y-0">
        {/* Left 5 cols: Frozen Candidate-Set Narrowing Pipeline */}
        <div className="p-5 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Filter className="h-4 w-4 text-indigo-600" />
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                AST Candidate-Set Narrowing
              </h3>
            </div>
            <span className="rounded bg-indigo-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-800">
              {candidateFlow.decisions.filter((d) => !d.disposition.startsWith('excluded')).length} / 6 files
            </span>
          </div>

          {/* Frozen SHA-256 Digest Box */}
          <div className="mt-3 rounded-lg border border-indigo-200 bg-indigo-50/50 p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-indigo-900">
              <Hash className="h-3.5 w-3.5 text-indigo-600" />
              <span>Frozen candidate_set_sha256 (pinned before selector runs)</span>
            </div>
            <div className="mt-1 break-all font-mono text-[11px] text-indigo-950">
              {candidateFlow.candidateSetSha256 ?? 'none'}
            </div>
            <div className="mt-1.5 text-[11px] text-indigo-800/90">
              Code sent to osp-gen1: <strong>{candidateFlow.selectorInputChars.toLocaleString()} chars</strong>
            </div>
          </div>

          {/* Local ImportFrom Resolution Edge */}
          {candidateFlow.importEdges.length > 0 && (
            <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50/50 p-3">
              <div className="text-[11px] font-semibold text-emerald-900">
                Local Python AST ImportFrom Resolution
              </div>
              {candidateFlow.importEdges.map((edge) => (
                <div key={`${edge.fromPath}->${edge.toPath}`} className="mt-1.5 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] font-semibold text-slate-900">
                    <span className="rounded bg-white px-1.5 py-0.5 ring-1 ring-emerald-200">
                      {edge.fromPath}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-emerald-700" />
                    <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-indigo-950 ring-1 ring-indigo-200">
                      {edge.toPath}
                    </span>
                  </div>
                  <div className="font-mono text-[10px] text-emerald-900/90">{edge.statement}</div>
                </div>
              ))}
            </div>
          )}

          {/* All 6 Synthetic Repo Files */}
          <div className="mt-3 space-y-1.5">
            {candidateFlow.decisions.map((item) => {
              const badge = getDispositionBadge(item.disposition);
              const isSelectedFile = item.file.path === activeFilePath;
              const isExcluded = item.disposition.startsWith('excluded');
              const citingArms = ARM_ORDER.filter((a) => armResults[a]?.cited_path === item.file.path);

              return (
                <button
                  key={item.file.path}
                  type="button"
                  onClick={() => {
                    setActiveFilePath(item.file.path);
                    setFocusedArm(null);
                  }}
                  className={`w-full rounded-lg border px-3 py-2 text-left transition ${
                    isSelectedFile
                      ? 'border-indigo-500 bg-indigo-50/40 ring-1 ring-indigo-300'
                      : isExcluded
                        ? 'border-slate-200/70 bg-slate-50/60 opacity-85 hover:opacity-100'
                        : 'border-slate-200 bg-white hover:border-indigo-300'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5">
                      <FileCode2
                        className={`h-3.5 w-3.5 ${isExcluded ? 'text-slate-400' : 'text-indigo-600'}`}
                      />
                      <span
                        className={`font-mono text-[11px] font-semibold ${
                          isExcluded ? 'text-slate-500 line-through decoration-slate-300' : 'text-slate-900'
                        }`}
                      >
                        {item.file.path}
                      </span>
                    </div>
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}>
                      {badge.label}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="truncate">{item.reason}</span>
                    <div className="flex shrink-0 items-center gap-1">
                      {citingArms.map((a) => (
                        <span
                          key={a}
                          title={`Quoted by ${ARM_STYLES[a].label}`}
                          className={`h-2 w-2 rounded-full ${ARM_STYLES[a].dot}`}
                        />
                      ))}
                      <span className="font-mono text-[10px] text-slate-400">{item.charCount}ch</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right 7 cols: Source Code Viewer with Exact Code-Point Highlighting */}
        <div className="flex flex-col p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-bold text-slate-900">{activeFilePath}</span>
                {activeFileMeta?.is_generated && (
                  <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-800">
                    GENERATED STUB
                  </span>
                )}
                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                  {activeFileMeta?.language}
                </span>
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                sha256: {activeFileMeta?.sha256.slice(0, 24)}…
              </div>
            </div>

            {/* Active quoted lines legend for this file */}
            <div className="flex flex-wrap items-center gap-1.5">
              {spansOnActiveFile.length > 0 ? (
                spansOnActiveFile.map((sp) => (
                  <span
                    key={sp.arm}
                    className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-semibold ${ARM_STYLES[sp.arm].highlightBg}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${ARM_STYLES[sp.arm].dot}`} />
                    {ARM_STYLES[sp.arm].shortLabel} {sp.lines}
                  </span>
                ))
              ) : (
                <span className="text-[11px] text-slate-400">No setup quoted this file for this question</span>
              )}
            </div>
          </div>

          <div className="code-scroll mt-3 max-h-[640px] flex-1 overflow-auto rounded-xl border border-slate-200 bg-slate-50/60 font-mono text-[11.5px] leading-5">
            <table className="w-full border-collapse">
              <tbody>
                {sourceLines.map((line) => {
                  const segments = buildLineSegments(line.text, line.startCp, spansOnActiveFile);
                  const hasHighlight = segments.some((s) => s.arm !== null);

                  return (
                    <tr
                      key={line.lineNumber}
                      className={
                        hasHighlight
                          ? 'bg-indigo-50/40'
                          : 'hover:bg-slate-100/60'
                      }
                    >
                      <td className="w-10 select-none border-r border-slate-200/80 px-2.5 py-0.5 text-right text-[11px] text-slate-400">
                        {line.lineNumber}
                      </td>
                      <td className="whitespace-pre px-3 py-0.5 text-slate-800">
                        {segments.map((seg, idx) =>
                          seg.arm ? (
                            <mark
                              key={idx}
                              className={`rounded-xs px-0.5 font-semibold ${ARM_STYLES[seg.arm].highlightBg}`}
                            >
                              {seg.text}
                            </mark>
                          ) : (
                            <span key={idx}>{seg.text}</span>
                          ),
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
            <span>Highlighted lines show exactly what each setup quoted back for the selected question.</span>
          </div>
        </div>
      </div>
      </div>
    </section>
  );
}
