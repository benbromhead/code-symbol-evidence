import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, CheckCircle2, Gauge, Layers } from 'lucide-react';
import type { ArmId, FixtureReplayResults } from '../types/dataset';

interface SplitChartsSectionProps {
  results: FixtureReplayResults;
  onSelectCase?: (caseId: string) => void;
}

const ARM_COLORS: Record<ArmId, string> = {
  'lexical-grep': '#94a3b8',
  'ast-structural': '#059669',
  'ast-plus-selector': '#4f46e5',
};

const ARM_LABELS: Record<ArmId, string> = {
  'lexical-grep': 'lexical-grep',
  'ast-structural': 'ast-structural',
  'ast-plus-selector': 'ast-plus-selector',
};

const SHORT_CASE_LABELS: Record<string, string> = {
  'case-01-pattern-legacy-call': 'C01 Pattern\nlegacy_charge',
  'case-02-pattern-ts-fetch-retries': 'C02 Pattern\nfetchQuote',
  'case-03-pattern-scoped-symbol': 'C03 Pattern\nscoped def',
  'case-04-semantic-coupon-stacking': 'C04 Semantic\nstacking',
  'case-05-semantic-settlement-floor': 'C05 Semantic\nfloor rule',
  'case-06-semantic-absent-tax-exemption': 'C06 Semantic\nVAT absent',
};

export function SplitChartsSection({ results, onSelectCase }: SplitChartsSectionProps) {
  const [overheadView, setOverheadView] = useState<'calls' | 'chars'>('calls');

  const lex = results.summary['lexical-grep'];
  const ast = results.summary['ast-structural'];
  const sel = results.summary['ast-plus-selector'];

  const accuracyData = [
    {
      bucket: 'Pattern Cases (3)',
      'lexical-grep': Math.round(lex.pattern.overall_pass_rate * 100),
      'ast-structural': Math.round(ast.pattern.overall_pass_rate * 100),
      'ast-plus-selector': Math.round(sel.pattern.overall_pass_rate * 100),
      lexLabel: `${lex.pattern.overall_pass_count}/${lex.pattern.total_cases}`,
      astLabel: `${ast.pattern.overall_pass_count}/${ast.pattern.total_cases}`,
      selLabel: `${sel.pattern.overall_pass_count}/${sel.pattern.total_cases}`,
    },
    {
      bucket: 'Semantic Cases (3)',
      'lexical-grep': Math.round(lex.semantic.overall_pass_rate * 100),
      'ast-structural': Math.round(ast.semantic.overall_pass_rate * 100),
      'ast-plus-selector': Math.round(sel.semantic.overall_pass_rate * 100),
      lexLabel: `${lex.semantic.overall_pass_count}/${lex.semantic.total_cases}`,
      astLabel: `${ast.semantic.overall_pass_count}/${ast.semantic.total_cases}`,
      selLabel: `${sel.semantic.overall_pass_count}/${sel.semantic.total_cases}`,
    },
    {
      bucket: 'Overall (6)',
      'lexical-grep': Math.round(lex.overall.overall_pass_rate * 100),
      'ast-structural': Math.round(ast.overall.overall_pass_rate * 100),
      'ast-plus-selector': Math.round(sel.overall.overall_pass_rate * 100),
      lexLabel: `${lex.overall.overall_pass_count}/${lex.overall.total_cases}`,
      astLabel: `${ast.overall.overall_pass_count}/${ast.overall.total_cases}`,
      selLabel: `${sel.overall.overall_pass_count}/${sel.overall.total_cases}`,
    },
  ];

  const callsData = (['lexical-grep', 'ast-structural', 'ast-plus-selector'] as ArmId[]).map(
    (arm) => ({
      arm: ARM_LABELS[arm],
      toolCalls: results.summary[arm].overall.total_tool_calls,
      selectorCalls: results.summary[arm].overall.total_selector_calls,
      symOnly: results.summary[arm].overall.right_symbol_wrong_lines_count,
    }),
  );

  const cheaperWinIds = new Set(results.cheaper_baseline_wins.map((w) => w.case_id));
  const selectorCaseRows = results.cases.filter((c) => c.arm === 'ast-plus-selector');
  const charsByCaseData = selectorCaseRows.map((row) => ({
    caseId: row.case_id,
    label: SHORT_CASE_LABELS[row.case_id] ?? row.case_id,
    shortId: row.case_id.slice(0, 7).toUpperCase(),
    selectorInputChars: row.selector_input_chars,
    cheaperWins: cheaperWinIds.has(row.case_id),
    category: row.category_group,
  }));

  const wastedChars = charsByCaseData
    .filter((d) => d.cheaperWins)
    .reduce((acc, d) => acc + d.selectorInputChars, 0);
  const valueAddChars = charsByCaseData
    .filter((d) => !d.cheaperWins)
    .reduce((acc, d) => acc + d.selectorInputChars, 0);

  return (
    <section aria-label="Pattern vs Semantic Code Search Split Charts" className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Chart 1: Pattern vs Semantic Split Accuracy */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 shrink-0 text-indigo-600" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Pattern vs. Semantic Pass Rate Split
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                Scored separately so deterministic AST wins on syntax patterns are never hidden
              </p>
            </div>
            <span className="shrink-0 rounded-md bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200/80">
              AST wins 3/3 Pattern (0 AI calls)
            </span>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={accuracyData}
                margin={{ top: 22, right: 16, left: -12, bottom: 4 }}
                barGap={6}
                barCategoryGap="24%"
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="bucket"
                  tick={{ fill: '#334155', fontSize: 12, fontWeight: 500 }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, 100]}
                  ticks={[0, 25, 50, 75, 100]}
                  tickFormatter={(v: number) => `${v}%`}
                  tick={{ fill: '#64748b', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: '#f8fafc' }}
                  contentStyle={{
                    backgroundColor: '#ffffff',
                    borderColor: '#e2e8f0',
                    borderRadius: '8px',
                    fontSize: '12px',
                    boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                  }}
                  formatter={(value: number, name: string) => [`${value}%`, name]}
                />
                <Legend
                  verticalAlign="bottom"
                  height={28}
                  iconType="circle"
                  wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }}
                />
                <Bar
                  dataKey="lexical-grep"
                  name="lexical-grep"
                  fill={ARM_COLORS['lexical-grep']}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={36}
                  isAnimationActive={false}
                >
                  <LabelList
                    dataKey="lexLabel"
                    position="top"
                    fill="#475569"
                    fontSize={11}
                    fontWeight={600}
                  />
                </Bar>
                <Bar
                  dataKey="ast-structural"
                  name="ast-structural"
                  fill={ARM_COLORS['ast-structural']}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={36}
                  isAnimationActive={false}
                >
                  <LabelList
                    dataKey="astLabel"
                    position="top"
                    fill="#047857"
                    fontSize={11}
                    fontWeight={600}
                  />
                </Bar>
                <Bar
                  dataKey="ast-plus-selector"
                  name="ast-plus-selector"
                  fill={ARM_COLORS['ast-plus-selector']}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={36}
                  isAnimationActive={false}
                >
                  <LabelList
                    dataKey="selLabel"
                    position="top"
                    fill="#4338ca"
                    fontSize={11}
                    fontWeight={600}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-xs">
            <div className="rounded-lg bg-emerald-50/70 px-3 py-2 text-emerald-900">
              <div className="font-semibold">Pattern Split (C01–C03)</div>
              <div className="mt-0.5 text-emerald-800/90">
                <code>ast-structural</code> solves 3/3 directly; <code>lexical-grep</code> fails 0/3 on stubs/comments.
              </div>
            </div>
            <div className="rounded-lg bg-indigo-50/70 px-3 py-2 text-indigo-950">
              <div className="font-semibold">Semantic Split (C04–C06)</div>
              <div className="mt-0.5 text-indigo-900/90">
                <code>ast-plus-selector</code> solves 3/3; AST-only hits 2 <strong>SymOnly</strong> misses in <code>discount.py</code>.
              </div>
            </div>
          </div>
        </div>

        {/* Chart 2: Tool-Call & Selector Overhead (Honest Selector Cost) */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Gauge className="h-4 w-4 shrink-0 text-amber-600" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Tool-Call &amp; Extra AI Lookup Overhead (Where Local AST Wins)
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                {overheadView === 'calls'
                  ? 'ast-plus-selector pays 2x tool calls (12 vs 6) and 6 osp-gen1 calls across 6 cases'
                  : '8,474 of 13,688 lookup input chars (62%) are spent on cases local AST already solves'}
              </p>
            </div>
            <div className="inline-flex shrink-0 rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-medium">
              <button
                type="button"
                onClick={() => setOverheadView('calls')}
                className={`rounded-md px-2.5 py-1 transition ${
                  overheadView === 'calls'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Tool &amp; AI Calls
              </button>
              <button
                type="button"
                onClick={() => setOverheadView('chars')}
                className={`rounded-md px-2.5 py-1 transition ${
                  overheadView === 'chars'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Input Chars / Case
              </button>
            </div>
          </div>

          <div className="h-64 w-full">
            {overheadView === 'calls' ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={callsData}
                  margin={{ top: 22, right: 16, left: -12, bottom: 4 }}
                  barGap={6}
                  barCategoryGap="24%"
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="arm"
                    tick={{ fill: '#334155', fontSize: 12, fontWeight: 500 }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 14]}
                    ticks={[0, 3, 6, 9, 12]}
                    tick={{ fill: '#64748b', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: '#f8fafc' }}
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      borderColor: '#e2e8f0',
                      borderRadius: '8px',
                      fontSize: '12px',
                      boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                    }}
                  />
                  <Legend
                    verticalAlign="bottom"
                    height={28}
                    iconType="circle"
                    wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }}
                  />
                  <Bar
                    dataKey="toolCalls"
                    name="Total Tool Calls"
                    fill="#334155"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={36}
                    isAnimationActive={false}
                  >
                    <LabelList
                      dataKey="toolCalls"
                      position="top"
                      fill="#1e293b"
                      fontSize={11}
                      fontWeight={600}
                    />
                  </Bar>
                  <Bar
                    dataKey="selectorCalls"
                    name="osp-gen1 Calls (Extra Overhead)"
                    fill="#d97706"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={36}
                    isAnimationActive={false}
                  >
                    <LabelList
                      dataKey="selectorCalls"
                      position="top"
                      fill="#b45309"
                      fontSize={11}
                      fontWeight={600}
                    />
                  </Bar>
                  <Bar
                    dataKey="symOnly"
                    name="Symbol-Only Misses"
                    fill="#e11d48"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={36}
                    isAnimationActive={false}
                  >
                    <LabelList
                      dataKey="symOnly"
                      position="top"
                      fill="#be123c"
                      fontSize={11}
                      fontWeight={600}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={charsByCaseData}
                  margin={{ top: 22, right: 16, left: 0, bottom: 4 }}
                  barCategoryGap="24%"
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="shortId"
                    tick={{ fill: '#334155', fontSize: 11, fontWeight: 600 }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 3000]}
                    ticks={[0, 1000, 2000, 3000]}
                    tick={{ fill: '#64748b', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: '#f8fafc' }}
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      borderColor: '#e2e8f0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                    formatter={(value: number, _name: string, props: { payload?: { cheaperWins?: boolean } }) => [
                      `${value.toLocaleString()} chars`,
                      props.payload?.cheaperWins
                        ? 'Unnecessary AI call (AST wins free)'
                        : 'Cross-file gain (osp-gen1 wins)',
                    ]}
                  />
                  <Bar
                    dataKey="selectorInputChars"
                    name="osp-gen1 Input Chars"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={42}
                    isAnimationActive={false}
                  >
                    {charsByCaseData.map((entry) => (
                      <Cell
                        key={entry.caseId}
                        fill={entry.cheaperWins ? '#d97706' : '#4f46e5'}
                      />
                    ))}
                    <LabelList
                      dataKey="selectorInputChars"
                      position="top"
                      fill="#334155"
                      fontSize={11}
                      fontWeight={600}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs">
            <div className="flex items-center gap-1.5 text-amber-800">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
              <span>
                <strong>Local AST wins with zero AI overhead in 4/6 cases:</strong>{' '}
                {results.cheaper_baseline_wins.map((w, idx) => (
                  <span key={w.case_id}>
                    {idx > 0 ? ', ' : ''}
                    <button
                      type="button"
                      onClick={() => onSelectCase?.(w.case_id)}
                      className="font-mono font-semibold underline decoration-amber-400 underline-offset-2 hover:text-amber-950"
                    >
                      {w.case_id.slice(0, 7)}
                    </button>
                  </span>
                ))}
              </span>
            </div>
            <div className="font-mono text-[11px] text-slate-500">
              Overhead chars: {wastedChars.toLocaleString()} vs value-add: {valueAddChars.toLocaleString()}
            </div>
          </div>
        </div>
      </div>

      {/* Honest Metrics & Live Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs shadow-xs">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-slate-700">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            <span>
              <strong>Verified Citations:</strong> 5/5 (100%) across all 3 arms — showing a real quote from the entry symbol still misses cross-file policy logic
            </span>
          </span>
          <span className="text-slate-300">|</span>
          <span>
            <strong>Total Lookup Input:</strong>{' '}
            <code className="font-mono text-slate-900">13,688 chars</code> (6 calls)
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-600">
          <span>
            selector_tokens:{' '}
            <strong className={sel.overall.total_selector_tokens !== null ? 'text-emerald-700' : 'text-slate-900'}>
              {sel.overall.total_selector_tokens !== null
                ? sel.overall.total_selector_tokens.toLocaleString()
                : 'N/A (null)'}
            </strong>
          </span>
          <span>
            measured_cost:{' '}
            <strong className={sel.overall.total_measured_cost !== null ? 'text-emerald-700' : 'text-slate-900'}>
              {sel.overall.total_measured_cost !== null
                ? `$${sel.overall.total_measured_cost.toFixed(6)}`
                : 'N/A (null)'}
            </strong>
          </span>
          <span
            className={`rounded px-1.5 py-0.5 font-sans font-semibold ring-1 ${
              results.live_api_executed
                ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                : 'bg-amber-50 text-amber-800 ring-amber-200'
            }`}
          >
            live_api_executed: {String(results.live_api_executed)}
          </span>
        </div>
      </div>
    </section>
  );
}
