import { Activity, ArrowRight, CheckCircle2, Cpu, FileText } from 'lucide-react';
import type { CaseArmResult, FixtureReplayResults } from '../types/dataset';

interface OspExplainerCardProps {
  liveResults: FixtureReplayResults;
}

export function OspExplainerCard({ liveResults }: OspExplainerCardProps) {
  const sel = liveResults.summary['ast-plus-selector'];
  const ast = liveResults.summary['ast-structural'];
  const selRows: CaseArmResult[] = liveResults.cases.filter(
    (c: CaseArmResult) => c.arm === 'ast-plus-selector',
  );

  const calls = sel.overall.total_selector_calls;
  const validSpans = sel.overall.valid_spans;
  const emittedSpans = sel.overall.emitted_spans;
  const validSpanPct = Math.round(sel.overall.valid_span_rate * 100);

  const totalProviderMs = selRows.reduce(
    (acc: number, r: CaseArmResult) => acc + (r.provider_latency_ms ?? 0),
    0,
  );
  const avgProviderMs = calls > 0 ? totalProviderMs / calls : 0;
  const totalE2eSec =
    selRows.reduce((acc: number, r: CaseArmResult) => acc + r.end_to_end_ms, 0) / 1000;

  const runDate = liveResults.executed_at_utc.slice(0, 10);
  const tokens = sel.overall.total_selector_tokens;
  const costUsd = sel.overall.total_measured_cost;

  return (
    <section
      aria-label="How osp-gen1 is used and measured performance"
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
    >
      {/* Top heading row */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h2 className="text-sm font-bold tracking-tight text-slate-900">
            How <code className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-indigo-800">osp-gen1</code> is used
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Plain-English flow for the <code className="font-mono text-slate-800">ast-plus-selector</code> arm, paired with real measured metrics from{' '}
            <code className="font-mono text-slate-800">examples/live_osp_gen1_report.json</code>.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 font-mono text-[11px] font-semibold text-indigo-900">
          <Activity className="h-3.5 w-3.5 text-indigo-600" />
          POST /v1/extract · return_evidence=true · Measured {runDate}
        </span>
      </div>

      {/* 3-Step Plain-English Flow */}
      <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 font-mono text-[10px] text-white">
                1
              </span>
              <FileText className="h-3.5 w-3.5 text-slate-600" />
              Input
            </span>
            <ArrowRight className="hidden h-4 w-4 text-slate-400 md:block" />
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
            Deterministic AST search + local import resolution narrows the repo to 1–2 source files (skipping generated stubs) and sends them with the question to <code className="font-mono text-slate-800">POST /v1/extract</code>.
          </p>
        </div>

        <div className="rounded-lg border border-indigo-200 bg-indigo-50/40 p-3">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-950">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 font-mono text-[10px] text-white">
                2
              </span>
              <Cpu className="h-3.5 w-3.5 text-indigo-600" />
              osp-gen1
            </span>
            <ArrowRight className="hidden h-4 w-4 text-indigo-400 md:block" />
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
            With <code className="font-mono text-indigo-900">return_evidence=true</code>, <code className="font-mono text-indigo-900">osp-gen1</code> returns exact Unicode code-point offsets (<code className="font-mono text-indigo-900">[start, end)</code>) and quotes across the candidate files — or abstains when absent.
          </p>
        </div>

        <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3">
          <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-950">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-700 font-mono text-[10px] text-white">
              3
            </span>
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            Verified Result
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
            Spans are verified locally and scored separately on Pattern vs. Semantic splits — letting plain AST win pattern lookups with zero API calls while <code className="font-mono text-emerald-900">osp-gen1</code> solves cross-file semantics.
          </p>
        </div>
      </div>

      {/* Measured Performance Metrics Strip */}
      <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50/80 p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
            osp-gen1 Performance Metrics (Measured {runDate})
          </span>
          <span className="text-[11px] text-slate-500">
            Selector input: <strong className="font-mono text-slate-700">{sel.overall.total_selector_input_chars.toLocaleString()}</strong> chars across {calls} calls · Chars ≠ downstream LLM tokens
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <div className="text-[11px] font-medium text-slate-500">Endpoint &amp; Calls</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-slate-900">{calls} live calls</div>
            <div className="font-mono text-[10px] text-slate-500">POST /v1/extract</div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <div className="text-[11px] font-medium text-slate-500">Pattern vs Semantic</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-indigo-700">
              {sel.overall.overall_pass_count}/{sel.overall.total_cases} live
            </div>
            <div className="text-[10px] text-slate-500">
              {sel.semantic.overall_pass_count}/{sel.semantic.total_cases} semantic · {sel.pattern.overall_pass_count}/{sel.pattern.total_cases} pat (AST {ast.pattern.overall_pass_count}/{ast.pattern.total_cases})
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <div className="text-[11px] font-medium text-slate-500">Valid Spans</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-emerald-700">
              {validSpans}/{emittedSpans} ({validSpanPct}%)
            </div>
            <div className="text-[10px] text-slate-500">
              {sel.overall.invalid_spans} invalid · {sel.overall.correct_abstentions} clean abstain
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <div className="text-[11px] font-medium text-slate-500">Input Tokens</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-slate-900">
              {tokens !== null ? tokens.toLocaleString() : '—'}
            </div>
            <div className="text-[10px] text-slate-500">
              {sel.overall.tokens_per_success !== null
                ? `${sel.overall.tokens_per_success.toFixed(0)} tok / success`
                : 'API measured'}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <div className="text-[11px] font-medium text-slate-500">Measured Cost</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-slate-900">
              {costUsd !== null ? `$${costUsd.toFixed(6)}` : '—'}
            </div>
            <div className="text-[10px] text-slate-500">Total USD ({calls} calls)</div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <div className="text-[11px] font-medium text-slate-500">Provider vs E2E</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-slate-900">
              {totalProviderMs.toFixed(1)} ms
            </div>
            <div className="text-[10px] text-slate-500">
              {avgProviderMs.toFixed(1)} ms/call · {totalE2eSec.toFixed(2)} s e2e
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
