/**
 * Pure TypeScript Unicode coordinate utilities.
 *
 * JavaScript strings are indexed by UTF-16 code units (where astral characters like `💳`
 * occupy 2 units), Python `ast` reports line-local UTF-8 byte columns, and the evidence
 * receipt contract specifies half-open Unicode code-point offsets (`0 <= start < end <= cpLen`).
 */

const utf8Encoder = new TextEncoder();

export interface CodePointCell {
  /** Scalar glyph (single Unicode code point). */
  char: string;
  /** Unicode code point number (e.g., 0x1F4B3). */
  codePoint: number;
  /** Formatted U+XXXX scalar label. */
  unicodeHex: string;
  /** Raw UTF-8 bytes for this code point. */
  utf8Bytes: number[];
  /** Formatted hex UTF-8 byte sequence (e.g., "F0 9F 92 B3"). */
  utf8Hex: string;
  /** Raw UTF-16 code units (length 1 for BMP, 2 for astral surrogate pair). */
  utf16Units: number[];
  /** Formatted hex UTF-16 units (e.g., "D83D DCB3"). */
  utf16Hex: string;
  /** File-wide code-point offset before this character. */
  cpOffset: number;
  /** File-wide UTF-16 code-unit offset before this character. */
  utf16Offset: number;
  /** File-wide UTF-8 byte offset before this character. */
  utf8Offset: number;
  /** Line-local code-point column (0-based). */
  lineCpCol: number;
  /** Line-local UTF-16 column (0-based). */
  lineUtf16Col: number;
  /** Line-local UTF-8 byte column (0-based, matches Python ast col_offset). */
  lineUtf8Col: number;
  /** Whether UTF-8 byte width > 1 or UTF-16 width > 1. */
  isMultiByte: boolean;
  /** Whether this code point is astral (> U+FFFF, surrogate pair in UTF-16). */
  isAstral: boolean;
}

export interface OffsetTotals {
  codePoints: number;
  utf16Units: number;
  utf8Bytes: number;
}

export function measureOffsets(text: string): OffsetTotals {
  let codePoints = 0;
  for (const _ch of text) {
    codePoints += 1;
  }
  return {
    codePoints,
    utf16Units: text.length,
    utf8Bytes: utf8Encoder.encode(text).length,
  };
}

/**
 * Slice a JS string using half-open Unicode code-point offsets [startCp, endCp).
 */
export function sliceByCodePoints(text: string, startCp: number, endCp: number): string {
  const cps = Array.from(text);
  const s = Math.max(0, Math.min(startCp, cps.length));
  const e = Math.max(s, Math.min(endCp, cps.length));
  return cps.slice(s, e).join('');
}

/**
 * Slice a JS string using half-open UTF-8 byte offsets [startByte, endByte)
 * (decoding leniently to demonstrate what happens if AST byte offsets are treated as char offsets).
 */
export function sliceByUtf8BytesAsCodePoints(text: string, startByteAsCp: number, endByteAsCp: number): string {
  return sliceByCodePoints(text, startByteAsCp, endByteAsCp);
}

/**
 * Compute per-line start/end Unicode code-point spans for LF-normalized text.
 */
export interface SourceLineInfo {
  lineNumber: number; // 1-based
  text: string; // line content without trailing \n
  startCp: number; // inclusive
  endCp: number; // exclusive (excluding \n)
}

export function splitSourceLinesWithCodePointOffsets(text: string): SourceLineInfo[] {
  const rawLines = text.split('\n');
  const result: SourceLineInfo[] = [];
  let cursor = 0;

  for (let i = 0; i < rawLines.length; i += 1) {
    const lineText = rawLines[i];
    const cpLen = Array.from(lineText).length;
    result.push({
      lineNumber: i + 1,
      text: lineText,
      startCp: cursor,
      endCp: cursor + cpLen,
    });
    cursor += cpLen + 1; // +1 for LF
  }
  return result;
}

/**
 * Analyze a substring starting at given base offsets (e.g., line 13 + start of line 14
 * of src/billing/discount.py) into per-code-point cells showing exact divergence between
 * Unicode code points, UTF-16 code units, and UTF-8 bytes.
 */
export function analyzeCodePointStrip(
  segment: string,
  baseOffsets: OffsetTotals = { codePoints: 0, utf16Units: 0, utf8Bytes: 0 },
): { cells: CodePointCell[]; endTotals: OffsetTotals } {
  const cells: CodePointCell[] = [];
  let cpOffset = baseOffsets.codePoints;
  let utf16Offset = baseOffsets.utf16Units;
  let utf8Offset = baseOffsets.utf8Bytes;

  let lineCpCol = 0;
  let lineUtf16Col = 0;
  let lineUtf8Col = 0;

  for (const ch of segment) {
    const codePoint = ch.codePointAt(0) ?? 0;
    const utf8Bytes = Array.from(utf8Encoder.encode(ch));
    const utf16Units: number[] = [];
    for (let i = 0; i < ch.length; i += 1) {
      utf16Units.push(ch.charCodeAt(i));
    }

    const hexWidth = codePoint > 0xffff ? 5 : 4;
    const unicodeHex = `U+${codePoint.toString(16).toUpperCase().padStart(hexWidth, '0')}`;
    const utf8Hex = utf8Bytes.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
    const utf16Hex = utf16Units.map((u) => u.toString(16).toUpperCase().padStart(4, '0')).join(' ');

    cells.push({
      char: ch,
      codePoint,
      unicodeHex,
      utf8Bytes,
      utf8Hex,
      utf16Units,
      utf16Hex,
      cpOffset,
      utf16Offset,
      utf8Offset,
      lineCpCol,
      lineUtf16Col,
      lineUtf8Col,
      isMultiByte: utf8Bytes.length > 1,
      isAstral: codePoint > 0xffff,
    });

    cpOffset += 1;
    utf16Offset += utf16Units.length;
    utf8Offset += utf8Bytes.length;

    if (ch === '\n') {
      lineCpCol = 0;
      lineUtf16Col = 0;
      lineUtf8Col = 0;
    } else {
      lineCpCol += 1;
      lineUtf16Col += utf16Units.length;
      lineUtf8Col += utf8Bytes.length;
    }
  }

  return {
    cells,
    endTotals: {
      codePoints: cpOffset,
      utf16Units: utf16Offset,
      utf8Bytes: utf8Offset,
    },
  };
}

export function formatVisibleGlyph(ch: string): string {
  if (ch === '\n') return '↵';
  if (ch === ' ') return '·';
  if (ch === '\t') return '⇥';
  return ch;
}
