/**
 * Pure TypeScript slicing and line-offset utilities for highlighting cited lines in source files.
 */

export function sliceByCodePoints(text: string, startCp: number, endCp: number): string {
  const cps = Array.from(text);
  const s = Math.max(0, Math.min(startCp, cps.length));
  const e = Math.max(s, Math.min(endCp, cps.length));
  return cps.slice(s, e).join('');
}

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
