export type ArmId = 'lexical-grep' | 'ast-structural' | 'ast-plus-selector';
export type CategoryGroup = 'pattern' | 'semantic';
export type ReceiptStatus = 'answered' | 'abstained' | 'error' | 'ambiguous';
export type ReportMode = 'live' | 'fixture';

export interface ManifestFile {
  source_id: string;
  path: string;
  language: 'python' | 'typescript';
  scope: string;
  is_generated: boolean;
  sha256: string;
}

export interface AstQuery {
  kind: 'py_call' | 'py_funcdef_header' | 'ts_call';
  symbol: string;
  scope_prefix: string | null;
  exclude_generated: boolean;
  ast_grep_pattern: string;
}

export interface ManifestCase {
  case_id: string;
  category_group: CategoryGroup;
  subcategory: string;
  question: string;
  lexical_pattern: string;
  ast_query: AstQuery;
  fallback_scope_prefix: string;
}

export interface InputManifest {
  fixture_id: string;
  description: string;
  repo: string;
  commit: string;
  text_normalization: string;
  files: ManifestFile[];
  cases: ManifestCase[];
}

export interface AcceptableEvidence {
  path: string;
  required_substrings: string[];
  line_start?: number;
  line_end?: number;
  key_substrings?: string[];
}

export interface GoldCase {
  category_group: CategoryGroup;
  expected_status: 'answered' | 'abstained';
  expected_path: string | null;
  expected_answer: string | null;
  acceptable_evidence: AcceptableEvidence[];
  entry_symbol_path?: string;
  entry_symbol_substring?: string;
  cheaper_baseline_expected_winner: ArmId | null;
  notes: string;
}

export interface GoldFile {
  fixture_id: string;
  note: string;
  cases: Record<string, GoldCase>;
}

export interface ArmBucketSummary {
  total_cases: number;
  answerable_cases: number;
  unanswerable_cases: number;
  answered_correctly: number;
  correct_abstentions: number;
  overall_pass_count: number;
  overall_pass_rate: number;
  answerable_recall: number;
  answerable_coverage: number;
  abstention_accuracy: number | null;
  emitted_spans: number;
  valid_spans: number;
  valid_span_rate: number;
  right_symbol_wrong_lines_count: number;
  false_abstentions: number;
  false_answers_on_absent: number;
  invalid_spans: number;
  ambiguous_cases: number;
  errors: number;
  total_tool_calls: number;
  total_selector_calls: number;
  total_selector_input_chars: number;
  total_selector_tokens: number | null;
  total_measured_cost: number | null;
  tokens_per_success: number | null;
}

export interface ArmSummary {
  overall: ArmBucketSummary;
  pattern: ArmBucketSummary;
  semantic: ArmBucketSummary;
}

export interface CheaperBaselineWin {
  case_id: string;
  category_group: CategoryGroup;
  winner: ArmId;
  reason: string;
}

export interface EvidenceReceipt {
  status: ReceiptStatus;
  source_id: string | null;
  repo: string | null;
  commit: string | null;
  path: string | null;
  submitted_text_sha256: string | null;
  start: number | null;
  end: number | null;
  quoted_text: string | null;
  line_start: number | null;
  line_end: number | null;
  text_normalization: string;
}

export interface CaseArmResult {
  case_id: string;
  category_group: CategoryGroup;
  expected_status: 'answered' | 'abstained';
  arm: ArmId;
  mode: string;
  model: string | null;
  version: string;
  outcome: 'correct_evidence' | 'wrong_evidence' | 'correct_abstention' | string;
  valid_span: boolean | null;
  right_evidence: boolean | null;
  found_right_symbol_only: boolean;
  abstained: boolean;
  end_to_end_ms: number;
  provider_latency_ms: number | null;
  tool_calls: number;
  selector_calls: number;
  files_scanned: number;
  chars_scanned: number;
  selector_input_chars: number;
  candidate_files: string[];
  candidate_set_sha256: string | null;
  input_uncached_tokens: number | null;
  input_cached_tokens: number | null;
  output_tokens: number | null;
  selector_tokens: number | null;
  measured_cost: number | null;
  cited_path: string | null;
  cited_lines: string | null;
  answer: string | null;
  receipt: EvidenceReceipt;
  evidence_receipts?: EvidenceReceipt[];
  api_status?: string | null;
  diagnostics_note?: string | null;
  validation_errors: string[];
  error_message: string | null;
}

export interface FixtureReplayResults {
  variant: string;
  fixture_id: string;
  repo: string;
  commit: string;
  mode: string;
  run_label: string;
  live_api_executed: boolean;
  live_status: string;
  condition: string;
  executed_at_utc: string;
  text_normalization: string;
  arms: ArmId[];
  summary: Record<ArmId, ArmSummary>;
  cheaper_baseline_wins: CheaperBaselineWin[];
  cases: CaseArmResult[];
}

export interface DemoDataset {
  manifest: InputManifest;
  gold: GoldFile;
  results: FixtureReplayResults;
  liveResults: FixtureReplayResults;
  repoFiles: Record<string, string>;
}
