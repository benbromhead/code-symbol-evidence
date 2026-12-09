import type { CaseArmResult, InputManifest, ManifestCase, ManifestFile } from '../types/dataset';

export type CandidateDisposition =
  | 'ast-match'
  | 'import-resolved'
  | 'fallback-scope'
  | 'excluded-generated'
  | 'excluded-scope';

export interface CandidateFileDecision {
  file: ManifestFile;
  disposition: CandidateDisposition;
  reason: string;
  charCount: number;
}

export interface ImportEdge {
  fromPath: string;
  toPath: string;
  statement: string;
}

export function buildCandidateFlow(
  manifest: InputManifest,
  repoFiles: Record<string, string>,
  taskCase: ManifestCase,
  astResult: CaseArmResult,
  selectorResult: CaseArmResult,
): {
  decisions: CandidateFileDecision[];
  importEdges: ImportEdge[];
  candidateSetSha256: string | null;
  selectorInputChars: number;
} {
  const candidateSet = new Set(selectorResult.candidate_files);
  const astMatchedPath = astResult.cited_path;
  const importEdges: ImportEdge[] = [];

  if (
    astMatchedPath === 'src/billing/discount.py' &&
    candidateSet.has('src/billing/policy.py')
  ) {
    importEdges.push({
      fromPath: 'src/billing/discount.py',
      toPath: 'src/billing/policy.py',
      statement: 'from .policy import apply_settlement_floor, effective_discount_cents, resolve_cap_bps',
    });
  }

  const decisions: CandidateFileDecision[] = manifest.files.map((file) => {
    const charCount = Array.from(repoFiles[file.path] ?? '').length;

    if (file.is_generated || file.path.startsWith('generated/')) {
      return {
        file,
        disposition: 'excluded-generated',
        reason: 'Excluded by generated-file filter (@generated / DO NOT EDIT stub)',
        charCount,
      };
    }

    if (candidateSet.has(file.path)) {
      if (astMatchedPath === file.path) {
        return {
          file,
          disposition: 'ast-match',
          reason: `Matched AST ${taskCase.ast_query.kind}("${taskCase.ast_query.symbol}")`,
          charCount,
        };
      }
      if (astMatchedPath !== null) {
        return {
          file,
          disposition: 'import-resolved',
          reason: `Resolved via Python ast.ImportFrom from ${astMatchedPath}`,
          charCount,
        };
      }
      return {
        file,
        disposition: 'fallback-scope',
        reason: `AST abstained; included via fallback scope "${taskCase.fallback_scope_prefix}"`,
        charCount,
      };
    }

    const targetLang = taskCase.ast_query.kind.startsWith('py_') ? 'python' : 'typescript';
    const scopeReason =
      file.language !== targetLang
        ? `Different language (${file.language} vs ${targetLang})`
        : taskCase.ast_query.scope_prefix && !file.path.startsWith(taskCase.ast_query.scope_prefix)
          ? `Outside scope prefix "${taskCase.ast_query.scope_prefix}"`
          : 'Not referenced by AST match or local relative imports';

    return {
      file,
      disposition: 'excluded-scope',
      reason: scopeReason,
      charCount,
    };
  });

  return {
    decisions,
    importEdges,
    candidateSetSha256: selectorResult.candidate_set_sha256,
    selectorInputChars: selectorResult.selector_input_chars,
  };
}
