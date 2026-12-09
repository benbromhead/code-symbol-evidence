import { useState } from 'react';
import { DEMO_DATASET } from 'virtual:demo-dataset';
import {
  AlertCircle,
  CheckCircle2,
  Code2,
  GitCommitHorizontal,
  Radio,
  XCircle,
} from 'lucide-react';
import { OspExplainerCard } from './components/OspExplainerCard';
import { RepoCaseExplorer } from './components/RepoCaseExplorer';
import { SplitChartsSection } from './components/SplitChartsSection';
import type { FixtureReplayResults, ReportMode } from './types/dataset';

export function App() {
  const [reportMode, setReportMode] = useState<ReportMode>('live');
  const [selectedCaseId, setSelectedCaseId] = useState<string>(
    'case-04-semantic-coupon-stacking',
  );

  const { manifest } = DEMO_DATASET;
  const activeResults: FixtureReplayResults =
    reportMode === 'live' ? DEMO_DATASET.liveResults : DEMO_DATASET.results;
  const activeDataset = { ...DEMO_DATASET, results: activeResults };
  const isLive = reportMode === 'live';
  const runDate = activeResults.executed_at_utc.slice(0, 10);

  const lexSummary = activeResults.summary['lexical-grep'];
  const astSummary = activeResults.summary['ast-structural'];
  const selSummary = activeResults.summary['ast-plus-selector'];

  const lexWrong =
    lexSummary.overall.emitted_spans - lexSummary.overall.answered_correctly;
  const selWrong =
    selSummary.overall.emitted_spans - selSummary.overall.answered_correctly;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Header */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-[1400px] px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-2.5 py-1 font-mono text-xs font-semibold tracking-tight text-white">
                  <Code2 className="h-3.5 w-3.5 text-indigo-400" />
                  code-symbol-evidence
                </span>

                {isLive ? (
                  <span
                    role="status"
                    className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-900"
                  >
                    <Radio className="h-3.5 w-3.5 text-emerald-600" />
                    Live osp-gen1 run · {runDate}
                  </span>
                ) : (
                  <span
                    role="status"
                    className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900"
                  >
                    <AlertCircle className="h-3.5 w-3.5 text-amber-600" />
                    Offline sample data · No API calls
                  </span>
                )}

                <div
                  role="group"
                  aria-label="Choose dataset"
                  className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-medium"
                >
                  <button
                    type="button"
                    onClick={() => setReportMode('live')}
                    className={`rounded-md px-3 py-1 transition ${
                      isLive
                        ? 'bg-emerald-700 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Live osp-gen1 run
                  </button>
                  <button
                    type="button"
                    onClick={() => setReportMode('fixture')}
                    className={`rounded-md px-3 py-1 transition ${
                      !isLive
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Offline sample data
                  </button>
                </div>
              </div>

              <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                When Free Local AST Search Wins vs. When Cross-File Logic Needs{' '}
                <code className="font-mono text-indigo-700">osp-gen1</code>
              </h1>
            </div>

            <div
              className="inline-flex items-center gap-2 self-start rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-700"
              title={`Pinned repo commit ${manifest.commit.slice(0, 12)}`}
            >
              <GitCommitHorizontal className="h-3.5 w-3.5 text-slate-500" />
              <span className="font-semibold text-slate-900">{manifest.repo}</span>
              <span className="text-slate-300">|</span>
              <span>{manifest.files.length} files · {manifest.cases.length} questions</span>
            </div>
          </div>

          {/* Plain-English Story Lead */}
          <div className="mt-3.5 rounded-xl border border-indigo-100 bg-indigo-50/50 px-4 py-3">
            <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-800">
              What this demo is testing
            </div>
            <p className="mt-1 max-w-4xl text-sm leading-relaxed text-slate-800">
              You shouldn&apos;t call an AI model when a local parser already knows the answer.
              Across 6 Python/TypeScript questions (3 structural symbol questions + 3 cross-file
              business-logic questions), we compare plain text search, free local AST search, and
              AST narrowed into <code className="font-mono font-semibold text-indigo-900">osp-gen1</code>.
            </p>
          </div>
        </div>
      </header>

      {/* Main Dashboard Container */}
      <main className="mx-auto max-w-[1400px] space-y-6 px-4 py-5 sm:px-6 lg:px-8">
        {/* Real Live Results: What we're comparing */}
        <section aria-label="What we are comparing" className="space-y-3">
          <div>
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                  isLive
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-amber-200 bg-amber-50 text-amber-800'
                }`}
              >
                {isLive ? 'Real Live Results' : 'Offline Sample Data'}
              </span>
              <h2 className="text-base font-bold tracking-tight text-slate-900">
                What we&apos;re comparing
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-600">
              All three setups run on the same 6 questions (3 structural symbol lookups + 3
              cross-file business-logic questions, including 1 feature that doesn&apos;t exist).
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-3">
            {/* Card 1: Plain text search */}
            <div className="flex flex-col justify-between rounded-xl border border-slate-300 bg-white p-4 shadow-sm">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="h-3 w-3 shrink-0 rounded-full bg-slate-400" />
                    <h3 className="text-sm font-bold text-slate-900">Plain text search</h3>
                  </div>
                  <span className="shrink-0 rounded-lg bg-slate-900 px-2.5 py-0.5 font-mono text-xs font-bold text-white">
                    {lexSummary.overall.overall_pass_count}/{lexSummary.overall.total_cases} correct
                  </span>
                </div>

                <p className="text-xs leading-relaxed text-slate-700">
                  Simple regex search — gets tripped up by comments and generated stubs →{' '}
                  {lexSummary.overall.overall_pass_count}/{lexSummary.overall.total_cases}
                </p>

                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-1.5">
                    <div className="text-[10px] font-medium text-slate-500">Structural (3)</div>
                    <div className="font-mono text-sm font-bold text-rose-700">
                      {lexSummary.pattern.overall_pass_count}/{lexSummary.pattern.total_cases}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-1.5">
                    <div className="text-[10px] font-medium text-slate-500">Cross-file (3)</div>
                    <div className="font-mono text-sm font-bold text-slate-900">
                      {lexSummary.semantic.overall_pass_count}/{lexSummary.semantic.total_cases}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-1.5">
                    <div className="text-[10px] font-medium text-slate-500">AI calls</div>
                    <div className="font-mono text-sm font-bold text-slate-900">0</div>
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200/80 bg-slate-50/60 px-3 py-2 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600">Code sent to osp-gen1</span>
                    <span className="font-mono text-slate-400">None (local only)</span>
                  </div>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2 text-[11px] text-slate-600">
                <span>{lexSummary.overall.total_tool_calls} tool calls total</span>
                <span className="inline-flex items-center gap-1">
                  <XCircle className="h-3.5 w-3.5 text-rose-600" />
                  <strong className="font-mono text-rose-700">{lexWrong}</strong> real quote, wrong
                  file/line
                </span>
              </div>
            </div>

            {/* Card 2: Local AST search (free, no AI) */}
            <div className="flex flex-col justify-between rounded-xl border border-emerald-300 bg-white p-4 shadow-sm">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="h-3 w-3 shrink-0 rounded-full bg-emerald-600" />
                    <h3 className="text-sm font-bold text-slate-900">
                      Local AST search (free, no AI)
                    </h3>
                  </div>
                  <span className="shrink-0 rounded-lg bg-emerald-700 px-2.5 py-0.5 font-mono text-xs font-bold text-white">
                    {astSummary.overall.overall_pass_count}/{astSummary.overall.total_cases} correct
                  </span>
                </div>

                <p className="text-xs leading-relaxed text-slate-700">
                  Parses Python/TS syntax locally and skips generated files — wins all 3/3
                  structural questions with zero AI calls, but can&apos;t trace cross-file business
                  logic → {astSummary.overall.overall_pass_count}/{astSummary.overall.total_cases}
                </p>

                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-1.5">
                    <div className="text-[10px] font-medium text-slate-500">Structural (3)</div>
                    <div className="font-mono text-sm font-bold text-emerald-700">
                      {astSummary.pattern.overall_pass_count}/{astSummary.pattern.total_cases}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-1.5">
                    <div className="text-[10px] font-medium text-slate-500">Cross-file (3)</div>
                    <div className="font-mono text-sm font-bold text-amber-700">
                      {astSummary.semantic.overall_pass_count}/{astSummary.semantic.total_cases}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-1.5">
                    <div className="text-[10px] font-medium text-slate-500">AI calls</div>
                    <div className="font-mono text-sm font-bold text-emerald-700">0</div>
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200/80 bg-slate-50/60 px-3 py-2 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600">Code sent to osp-gen1</span>
                    <span className="font-mono text-slate-400">None (local only)</span>
                  </div>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2 text-[11px] text-slate-600">
                <span>{astSummary.overall.total_tool_calls} tool calls total</span>
                <span className="inline-flex items-center gap-1">
                  <XCircle className="h-3.5 w-3.5 text-amber-600" />
                  <strong className="font-mono text-amber-700">
                    {astSummary.overall.right_symbol_wrong_lines_count}
                  </strong>{' '}
                  right symbol, wrong file/line
                </span>
              </div>
            </div>

            {/* Card 3: AST + osp-gen1 lookup */}
            <div className="flex flex-col justify-between rounded-xl border border-indigo-300 bg-white p-4 shadow-sm">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="h-3 w-3 shrink-0 rounded-full bg-indigo-600" />
                    <h3 className="text-sm font-bold text-slate-900">
                      AST + <code className="font-mono text-indigo-700">osp-gen1</code> lookup
                    </h3>
                  </div>
                  <span className="shrink-0 rounded-lg bg-indigo-700 px-2.5 py-0.5 font-mono text-xs font-bold text-white">
                    {selSummary.overall.overall_pass_count}/{selSummary.overall.total_cases} correct
                  </span>
                </div>

                <p className="text-xs leading-relaxed text-slate-700">
                  {isLive
                    ? 'Uses local AST + imports to narrow to the right files, then asks osp-gen1 to find the exact logic — wins all 3/3 cross-file semantic questions, honestly missed 1 pattern case live → 5/6'
                    : 'Uses local AST + imports to narrow to the right files, then extracts the exact logic — solves all 3/3 cross-file semantic questions and 3/3 structural questions in offline sample data → 6/6'}
                </p>

                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-1.5">
                    <div className="text-[10px] font-medium text-slate-500">Structural (3)</div>
                    <div className="font-mono text-sm font-bold text-slate-900">
                      {selSummary.pattern.overall_pass_count}/{selSummary.pattern.total_cases}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-1.5">
                    <div className="text-[10px] font-medium text-slate-500">Cross-file (3)</div>
                    <div className="font-mono text-sm font-bold text-indigo-700">
                      {selSummary.semantic.overall_pass_count}/{selSummary.semantic.total_cases}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-1.5">
                    <div className="text-[10px] font-medium text-slate-500">AI calls</div>
                    <div className="font-mono text-sm font-bold text-amber-700">
                      {selSummary.overall.total_selector_calls}
                    </div>
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200/80 bg-slate-50/60 px-3 py-2 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600">Code sent to osp-gen1</span>
                    <span className="font-mono text-slate-700">
                      <strong className="text-amber-800">
                        {selSummary.overall.total_selector_input_chars.toLocaleString()} ch
                      </strong>
                      {isLive && selSummary.overall.total_selector_tokens !== null && (
                        <span className="text-emerald-700">
                          {' '}
                          · {selSummary.overall.total_selector_tokens.toLocaleString()} tok · $
                          {selSummary.overall.total_measured_cost?.toFixed(6)}
                        </span>
                      )}
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2 text-[11px] text-slate-600">
                <span>{selSummary.overall.total_tool_calls} tool calls total</span>
                <span className="inline-flex items-center gap-1">
                  {selWrong > 0 ? (
                    <>
                      <XCircle className="h-3.5 w-3.5 text-rose-600" />
                      <strong className="font-mono text-rose-700">{selWrong}</strong> real quote,
                      wrong file/line
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />0 wrong file/line
                    </>
                  )}
                </span>
              </div>
            </div>
          </div>
        </section>

        <OspExplainerCard liveResults={DEMO_DATASET.liveResults} />

        {/* Split Charts */}
        <SplitChartsSection
          results={activeResults}
          onSelectCase={(caseId) => {
            setSelectedCaseId(caseId);
            const el = document.getElementById('repo-case-explorer');
            el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
        />

        <hr className="border-slate-200" />

        {/* Interactive Sandbox */}
        <div id="repo-case-explorer">
          <RepoCaseExplorer
            dataset={activeDataset}
            selectedCaseId={selectedCaseId}
            onSelectCase={setSelectedCaseId}
          />
        </div>
      </main>

      {/* Footer */}
      <footer className="mt-8 border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-slate-500 sm:px-6 lg:px-8">
          <div>
            <strong className="font-semibold text-slate-700">code-symbol-evidence</strong> · Dataset:{' '}
            <code className="font-mono text-slate-700">
              {isLive ? `Live osp-gen1 run (${runDate})` : 'Offline sample data'}
            </code>
          </div>
          <div className="text-[11px] text-slate-400">
            Static bundle · Code: MIT · Sample repo: CC0 1.0
          </div>
        </div>
      </footer>
    </div>
  );
}
export default App;
