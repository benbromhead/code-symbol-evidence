import { useState } from 'react';
import { DEMO_DATASET } from 'virtual:demo-dataset';
import {
  AlertCircle,
  CheckCircle2,
  Code2,
  GitCommitHorizontal,
  Layers,
  Radio,
  ShieldAlert,
} from 'lucide-react';
import { EncodingOffsetStrip } from './components/EncodingOffsetStrip';
import { OspExplainerCard } from './components/OspExplainerCard';
import { RepoCaseExplorer } from './components/RepoCaseExplorer';
import { SplitChartsSection } from './components/SplitChartsSection';
import type { CaseArmResult, FixtureReplayResults, ReportMode } from './types/dataset';

export function App() {
  const [reportMode, setReportMode] = useState<ReportMode>('live');
  // Default to case-04 (signature cross-file semantic case showing all 3 arm behaviors)
  const [selectedCaseId, setSelectedCaseId] = useState<string>(
    'case-04-semantic-coupon-stacking',
  );

  const { manifest, repoFiles } = DEMO_DATASET;
  const activeResults: FixtureReplayResults =
    reportMode === 'live' ? DEMO_DATASET.liveResults : DEMO_DATASET.results;
  const activeDataset = { ...DEMO_DATASET, results: activeResults };
  const isLive = reportMode === 'live';
  const runDate = activeResults.executed_at_utc.slice(0, 10);

  const astSummary = activeResults.summary['ast-structural'];
  const selSummary = activeResults.summary['ast-plus-selector'];
  const discountPyText = repoFiles['src/billing/discount.py'] ?? '';

  const selRows: CaseArmResult[] = activeResults.cases.filter(
    (c: CaseArmResult) => c.arm === 'ast-plus-selector',
  );
  const totalProviderMs = selRows.reduce(
    (acc: number, r: CaseArmResult) => acc + (r.provider_latency_ms ?? 0),
    0,
  );
  const totalE2eMs = selRows.reduce(
    (acc: number, r: CaseArmResult) => acc + r.end_to_end_ms,
    0,
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Bar */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-3 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-xs">
              <Code2 className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-mono text-base font-bold tracking-tight text-slate-900">
                  code-symbol-evidence
                </h1>
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-[11px] font-medium text-slate-600">
                  <GitCommitHorizontal className="h-3.5 w-3.5 text-slate-400" />
                  {manifest.repo} @ {manifest.commit.slice(0, 12)}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Finding the right code symbol vs. extracting the exact lines that answer a question
              </p>
            </div>
          </div>

          {/* Dataset Toggle + Status Badge */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div
              role="group"
              aria-label="Benchmark dataset source"
              className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-medium"
            >
              <button
                type="button"
                onClick={() => setReportMode('live')}
                className={`rounded-md px-2.5 py-1 transition ${
                  isLive
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Live osp-gen1 (2026-12-09)
              </button>
              <button
                type="button"
                onClick={() => setReportMode('fixture')}
                className={`rounded-md px-2.5 py-1 transition ${
                  !isLive
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Synthetic Fixture
              </button>
            </div>

            {isLive ? (
              <span
                role="status"
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-bold tracking-wide text-emerald-900 shadow-2xs"
              >
                <Radio className="h-3.5 w-3.5 text-emerald-600" />
                LIVE RUN · osp-gen1 · {runDate}
              </span>
            ) : (
              <span
                role="status"
                className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-bold tracking-wide text-amber-900 shadow-2xs"
              >
                <AlertCircle className="h-3.5 w-3.5 text-amber-600" />
                SYNTHETIC FIXTURE REPLAY · LIVE NOT RUN
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Main Dashboard Container */}
      <main className="mx-auto max-w-[1400px] space-y-5 px-6 py-5">
        <OspExplainerCard liveResults={DEMO_DATASET.liveResults} />

        {/* Top KPI Strip */}
        <section aria-label="Headline Metrics" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Pattern Split (AST Wins)</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-bold text-emerald-700">
                {astSummary.pattern.overall_pass_count}/{astSummary.pattern.total_cases}
              </span>
              <span className="text-xs font-medium text-slate-600">
                vs {selSummary.pattern.overall_pass_count}/{selSummary.pattern.total_cases} AST+Sel
              </span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              {isLive
                ? 'Deterministic AST beats live selector on C01 (legacy_charge) with 0 selector calls'
                : 'Deterministic AST beats selector on all 3 pattern cases & absent case'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Semantic Split (AST+Sel Wins)</span>
              <Layers className="h-4 w-4 text-indigo-600" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-bold text-indigo-700">
                {selSummary.semantic.overall_pass_count}/{selSummary.semantic.total_cases}
              </span>
              <span className="text-xs font-medium text-slate-600">
                vs {astSummary.semantic.overall_pass_count}/{astSummary.semantic.total_cases} AST-only
              </span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              Cross-file policy lines extracted from <code>src/billing/policy.py</code>
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Symbol-Only Trap (AST)</span>
              <ShieldAlert className="h-4 w-4 text-amber-600" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-bold text-amber-700">
                {astSummary.overall.right_symbol_wrong_lines_count}
              </span>
              <span className="text-xs font-medium text-slate-600">right symbol · wrong lines</span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              C04 &amp; C05 hit entry symbols in <code>discount.py</code> instead of policy logic
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>{isLive ? 'Live Usage (osp-gen1)' : 'Live Tokens / Measured Cost'}</span>
              {isLive ? (
                <Radio className="h-4 w-4 text-emerald-600" />
              ) : (
                <AlertCircle className="h-4 w-4 text-slate-400" />
              )}
            </div>
            {isLive && selSummary.overall.total_selector_tokens !== null ? (
              <>
                <div className="mt-1.5 flex items-baseline gap-2">
                  <span className="font-mono text-2xl font-bold text-emerald-700">
                    {selSummary.overall.total_selector_tokens.toLocaleString()} tok
                  </span>
                  <span className="font-mono text-xs font-semibold text-slate-700">
                    ${selSummary.overall.total_measured_cost?.toFixed(6) ?? '—'}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  Provider: {totalProviderMs.toFixed(0)} ms · E2E: {(totalE2eMs / 1000).toFixed(2)} s · Overall {selSummary.overall.overall_pass_count}/6
                </p>
              </>
            ) : (
              <>
                <div className="mt-1.5 flex items-baseline gap-2">
                  <span className="font-mono text-2xl font-bold text-slate-700">N/A</span>
                  <span className="font-mono text-xs text-slate-500">(null · offline replay)</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  Unmeasured live API fields remain <code>null</code>; no synthetic cost claims
                </p>
              </>
            )}
          </div>
        </section>

        {/* Section 1: Pattern vs Semantic Split & Overhead Charts */}
        <SplitChartsSection
          results={activeResults}
          onSelectCase={(caseId) => {
            setSelectedCaseId(caseId);
            const el = document.getElementById('repo-case-explorer');
            el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
        />

        {/* Section 2: Interactive Synthetic Repo & Candidate-Set Narrowing Explorer */}
        <div id="repo-case-explorer">
          <RepoCaseExplorer
            dataset={activeDataset}
            selectedCaseId={selectedCaseId}
            onSelectCase={setSelectedCaseId}
          />
        </div>

        {/* Section 3: Interactive Encoding-Offset Strip */}
        <EncodingOffsetStrip discountPyText={discountPyText} />
      </main>

      {/* Footer */}
      <footer className="mt-8 border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-2 px-6 py-4 text-xs text-slate-500">
          <div>
            <strong>code-symbol-evidence</strong> · Static bundle · Fixture{' '}
            <code className="font-mono">{manifest.fixture_id}</code> · {activeResults.condition}
          </div>
          <div className="font-mono text-[11px] text-slate-400">
            Code: MIT · Synthetic Fixtures: CC0 1.0 · Live API:{' '}
            {isLive ? `osp-gen1 (${runDate})` : 'not run'}
          </div>
        </div>
      </footer>
    </div>
  );
}
export default App;
