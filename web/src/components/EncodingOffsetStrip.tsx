import { useMemo, useState } from 'react';
import { Binary, RotateCcw, Sparkles } from 'lucide-react';
import {
  analyzeCodePointStrip,
  formatVisibleGlyph,
  measureOffsets,
  sliceByCodePoints,
} from '../lib/encoding';

interface EncodingOffsetStripProps {
  discountPyText: string;
}

const LANDMARK_CHARS = [
  { glyph: '💳', label: '💳 U+1F4B3 (Astral · 4B / 2u16)' },
  { glyph: '—', label: '— U+2014 (3B / 1u16)' },
  { glyph: '€', label: '€ U+20AC (3B / 1u16)' },
  { glyph: '¥', label: '¥ U+00A5 (2B / 1u16)' },
  { glyph: '→', label: '→ U+2192 (3B / 1u16)' },
];

export function EncodingOffsetStrip({ discountPyText }: EncodingOffsetStripProps) {
  // Locate line 13 ("# Pricing rules 💳 ...") and the start of line 14 ("def compute_discount(")
  const fixtureSegmentData = useMemo(() => {
    const marker = '# Pricing rules ';
    const startIdx = discountPyText.indexOf(marker);
    const defIdx = discountPyText.indexOf('def compute_discount(');
    const prefixBeforeLine13 = discountPyText.slice(0, startIdx);
    const baseOffsets = measureOffsets(prefixBeforeLine13);
    const snippet = discountPyText.slice(startIdx, defIdx + 'def compute_discount('.length);
    const analyzed = analyzeCodePointStrip(snippet, baseOffsets);
    const defCellIndex = analyzed.cells.findIndex(
      (c, i) =>
        c.char === 'd' &&
        analyzed.cells[i + 1]?.char === 'e' &&
        analyzed.cells[i + 2]?.char === 'f',
    );
    return {
      snippet,
      baseOffsets,
      cells: analyzed.cells,
      defCellIndex: defCellIndex >= 0 ? defCellIndex : analyzed.cells.length - 1,
    };
  }, [discountPyText]);

  const [customMode, setCustomMode] = useState(false);
  const [customText, setCustomText] = useState(
    '# Pricing rules 💳 — supports € / ¥ floors → def compute_discount(',
  );

  const activeAnalysis = useMemo(() => {
    if (!customMode) {
      return {
        cells: fixtureSegmentData.cells,
        defaultIdx: fixtureSegmentData.defCellIndex,
      };
    }
    const res = analyzeCodePointStrip(customText, { codePoints: 0, utf16Units: 0, utf8Bytes: 0 });
    return {
      cells: res.cells,
      defaultIdx: Math.max(0, res.cells.length - 1),
    };
  }, [customMode, customText, fixtureSegmentData]);

  const [selectedIndex, setSelectedIndex] = useState<number>(fixtureSegmentData.defCellIndex);
  const safeIndex = Math.min(selectedIndex, Math.max(0, activeAnalysis.cells.length - 1));
  const selectedCell = activeAnalysis.cells[safeIndex];

  const defCell = fixtureSegmentData.cells[fixtureSegmentData.defCellIndex];

  // Wrong-coordinate slice demonstration on real src/billing/discount.py
  const correctSlice = useMemo(
    () => sliceByCodePoints(discountPyText, 490, 511),
    [discountPyText],
  );
  const utf16BrokenSlice = useMemo(
    () => sliceByCodePoints(discountPyText, 491, 512),
    [discountPyText],
  );
  const utf8BrokenSlice = useMemo(
    () => sliceByCodePoints(discountPyText, 500, 521),
    [discountPyText],
  );

  const jumpToGlyph = (glyph: string) => {
    setCustomMode(false);
    const idx = fixtureSegmentData.cells.findIndex((c) => c.char === glyph);
    if (idx >= 0) {
      setSelectedIndex(idx);
    }
  };

  return (
    <section
      aria-label="Interactive Encoding-Offset Strip"
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Binary className="h-4 w-4 text-indigo-600" />
            <h2 className="text-sm font-semibold text-slate-900">
              Interactive Encoding-Offset Strip (Pure TypeScript)
            </h2>
            <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
              src/billing/discount.py · L13–L14
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Why Python AST UTF-8 byte offsets ({defCell?.utf8Offset ?? 500}) ≠ JS UTF-16 code units (
            {defCell?.utf16Offset ?? 491}) ≠ Receipt Unicode code-point indices ({defCell?.cpOffset ?? 490})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setCustomMode(false);
              setSelectedIndex(fixtureSegmentData.defCellIndex);
            }}
            className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
              !customMode
                ? 'border-indigo-300 bg-indigo-50 text-indigo-900'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            Fixture L13–L14
          </button>
          <button
            type="button"
            onClick={() => {
              setCustomMode(true);
              setSelectedIndex(0);
            }}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
              customMode
                ? 'border-indigo-300 bg-indigo-50 text-indigo-900'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Sparkles className="h-3 w-3" />
            Try Custom Text
          </button>
        </div>
      </div>

      {/* Headline 3-Column Divergence Cards at `def compute_discount(` */}
      <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800">
              Unicode Code Points (Contract)
            </span>
            <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-900">
              Exact · +0
            </span>
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-emerald-950">
              {defCell?.cpOffset ?? 490}
            </span>
            <span className="font-mono text-xs text-emerald-800">Python str index</span>
          </div>
          <div className="mt-1.5 rounded bg-white/90 px-2 py-1 font-mono text-[11px] text-emerald-950 ring-1 ring-emerald-200/70">
            text[490:511] → <span className="font-semibold">{JSON.stringify(correctSlice)}</span>
          </div>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-amber-900">
              UTF-16 Code Units (JS / LSP)
            </span>
            <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-950">
              Drift · +1
            </span>
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-amber-950">
              {defCell?.utf16Offset ?? 491}
            </span>
            <span className="font-mono text-xs text-amber-800">U+1F4B3 = D83D DCB3 (2 units)</span>
          </div>
          <div className="mt-1.5 rounded bg-white/90 px-2 py-1 font-mono text-[11px] text-amber-950 ring-1 ring-amber-200/70">
            if used as cp [491:512] →{' '}
            <span className="font-semibold text-rose-700">{JSON.stringify(utf16BrokenSlice)}</span>
          </div>
        </div>

        <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-rose-900">
              UTF-8 Bytes (Python ast)
            </span>
            <span className="rounded bg-rose-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-rose-950">
              Drift · +10
            </span>
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-rose-950">
              {defCell?.utf8Offset ?? 500}
            </span>
            <span className="font-mono text-xs text-rose-800">+3 +2 +2 +1 +2 bytes</span>
          </div>
          <div className="mt-1.5 rounded bg-white/90 px-2 py-1 font-mono text-[11px] text-rose-950 ring-1 ring-rose-200/70">
            if used as cp [500:521] →{' '}
            <span className="font-semibold text-rose-700">{JSON.stringify(utf8BrokenSlice)}</span>
          </div>
        </div>
      </div>

      {/* Custom Input or Quick Landmark Jump Bar */}
      <div className="mt-4">
        {customMode ? (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={customText}
              onChange={(e) => {
                setCustomText(e.target.value);
                setSelectedIndex(0);
              }}
              aria-label="Custom Unicode test string"
              className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
              placeholder="Type emoji, CJK, or multi-byte characters..."
            />
            <button
              type="button"
              onClick={() =>
                setCustomText('# Pricing rules 💳 — supports € / ¥ floors → def compute_discount(')
              }
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="font-medium text-slate-500">Jump to multi-byte landmark:</span>
            {LANDMARK_CHARS.map((lm) => (
              <button
                key={lm.glyph}
                type="button"
                onClick={() => jumpToGlyph(lm.glyph)}
                className={`rounded-md border px-2 py-0.5 font-mono text-[11px] transition ${
                  selectedCell?.char === lm.glyph
                    ? 'border-indigo-500 bg-indigo-50 font-bold text-indigo-900'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-300 hover:bg-white'
                }`}
              >
                {lm.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setSelectedIndex(fixtureSegmentData.defCellIndex)}
              className={`rounded-md border px-2 py-0.5 font-mono text-[11px] transition ${
                safeIndex === fixtureSegmentData.defCellIndex
                  ? 'border-emerald-500 bg-emerald-50 font-bold text-emerald-900'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-emerald-300 hover:bg-white'
              }`}
            >
              d of def compute_discount (490 / 491 / 500)
            </button>
          </div>
        )}
      </div>

      {/* Interactive Character Strip (wrapped so full line + def compute_discount are visible) */}
      <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
        <div className="flex flex-wrap items-stretch gap-1">
          {activeAnalysis.cells.map((cell, idx) => {
            const isSelected = idx === safeIndex;
            const isDefStart = !customMode && idx === fixtureSegmentData.defCellIndex;
            const badgeClass = cell.isAstral
              ? 'border-rose-300 bg-rose-50 text-rose-950'
              : cell.isMultiByte
                ? 'border-amber-300 bg-amber-50 text-amber-950'
                : isDefStart
                  ? 'border-emerald-500 bg-emerald-50 text-emerald-950'
                  : 'border-slate-200 bg-white text-slate-700';

            return (
              <button
                key={`${idx}-${cell.cpOffset}`}
                type="button"
                onClick={() => setSelectedIndex(idx)}
                title={`${cell.unicodeHex} | cp=${cell.cpOffset} u16=${cell.utf16Offset} u8=${cell.utf8Offset}`}
                className={`flex min-w-[28px] flex-col items-center justify-between rounded-md border px-1.5 py-1 font-mono transition ${badgeClass} ${
                  isSelected
                    ? 'ring-2 ring-indigo-600 ring-offset-1'
                    : 'hover:border-indigo-400'
                }`}
              >
                <span className="text-[11px] font-bold leading-4">
                  {cell.isAstral ? `${cell.char} ${cell.unicodeHex}` : formatVisibleGlyph(cell.char)}
                </span>
                <span className="mt-0.5 text-[9px] leading-3 opacity-80">
                  {cell.isAstral
                    ? `${cell.utf8Bytes.length}B/${cell.utf16Units.length}u`
                    : `${cell.utf8Bytes.length}B`}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Code Point Inspector Readout */}
      {selectedCell && (
        <div className="mt-3 grid grid-cols-2 gap-2.5 rounded-xl border border-slate-200 bg-slate-50/80 p-3 font-mono text-xs sm:grid-cols-6">
          <div>
            <div className="font-sans text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              Selected Glyph
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 font-bold text-slate-900">
              <span className="rounded bg-white px-1.5 py-0.5 text-sm ring-1 ring-slate-200">
                {formatVisibleGlyph(selectedCell.char)}
              </span>
              <span>{selectedCell.unicodeHex}</span>
            </div>
          </div>
          <div>
            <div className="font-sans text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              UTF-8 Hex ({selectedCell.utf8Bytes.length}B)
            </div>
            <div className="mt-1 font-semibold text-rose-800">{selectedCell.utf8Hex}</div>
          </div>
          <div>
            <div className="font-sans text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              UTF-16 Hex ({selectedCell.utf16Units.length}u)
            </div>
            <div className="mt-1 font-semibold text-amber-800">{selectedCell.utf16Hex}</div>
          </div>
          <div>
            <div className="font-sans text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              Code-Point Offset
            </div>
            <div className="mt-1 font-bold text-emerald-800">
              {selectedCell.cpOffset} <span className="font-normal text-slate-400">(col {selectedCell.lineCpCol})</span>
            </div>
          </div>
          <div>
            <div className="font-sans text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              UTF-16 Unit Offset
            </div>
            <div className="mt-1 font-bold text-amber-800">
              {selectedCell.utf16Offset}{' '}
              <span className="font-normal text-slate-400">
                (+{selectedCell.utf16Offset - selectedCell.cpOffset})
              </span>
            </div>
          </div>
          <div>
            <div className="font-sans text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              UTF-8 Byte Offset
            </div>
            <div className="mt-1 font-bold text-rose-800">
              {selectedCell.utf8Offset}{' '}
              <span className="font-normal text-slate-400">
                (+{selectedCell.utf8Offset - selectedCell.cpOffset})
              </span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
