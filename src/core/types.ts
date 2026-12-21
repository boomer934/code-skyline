export type RepoSource = 'github' | 'local' | 'demo';

export type FileRole =
  | 'ui'
  | 'logic'
  | 'api'
  | 'config'
  | 'test'
  | 'docs'
  | 'script'
  | 'asset';

export type FindingCategory =
  | 'install-hook'
  | 'obfuscation'
  | 'credentials'
  | 'network'
  | 'shell-exec'
  | 'ai-injection'
  | 'supply-chain';

export type FindingSeverity = 'critical' | 'high' | 'medium' | 'info';
export type FindingConfidence = 'high' | 'medium' | 'low';
export type AiTriageVerdict = 'benign' | 'review' | 'malicious';

export type RiskVerdict = 'low' | 'review' | 'high';

export interface TrustSignal {
  id: string;
  label: string;
  status: 'ok' | 'warn' | 'alert';
  detail: string;
}

export interface RepoMetadata {
  owner: string;
  name: string;
  source: RepoSource;
  url?: string;
  defaultBranch: string;
  description?: string;
  stars?: number;
  forks?: number;
  license?: string;
  pushedAt?: string;
  createdAt?: string;
  fetchedAt: string;
}

export interface RepoFile {
  path: string;
  name: string;
  directory: string;
  district: string;
  extension: string;
  language: string;
  role: FileRole;
  sizeBytes: number;
  lines: number;
  complexity: number;
  content?: string;
  deepScanned: boolean;
  imports: string[];
  importedBy: string[];
  commitHeat: number; // 0..1 normalized recent Git activity
  riskScore: number; // 0..100 file-level risk score
  findingsCount: number;
  highestSeverity?: FindingSeverity;
  installTimeReachable?: boolean;
}

export interface DependencyEdge {
  from: string;
  to: string;
  kind: 'import' | 'config';
}

export interface SecurityFinding {
  id: string;
  ruleId: string;
  title: string;
  category: FindingCategory;
  severity: FindingSeverity;
  confidence: FindingConfidence;
  filePath: string;
  line: number;
  snippet: string;
  explanation: string;
  remediation: string;
  installTimeReachable?: boolean;
  aiTriage?: string;
  aiVerdict?: AiTriageVerdict;
}

export interface CoverageStats {
  totalFiles: number;
  deepScannedFiles: number;
  skippedBinaryFiles: number;
  skippedLargeFiles: number;
  skippedRateLimitFiles: number;
  gitHistoryAvailable: boolean;
  executableBinaries: string[];
}

export interface RiskSummary {
  verdict: RiskVerdict;
  score: number; // 0..100
  counts: Record<FindingSeverity, number>;
  limitations: string[];
  trustSignals: TrustSignal[];
}

export interface DistrictLayout {
  name: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  fileCount: number;
  totalLines: number;
  avgHeat: number;
  riskScore: number;
  colorIndex: number;
}

export interface BuildingLayout {
  filePath: string;
  district: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  baseColor: string;
  heat: number;
  riskScore: number;
  highestSeverity?: FindingSeverity;
}

export interface CityLayout {
  districts: DistrictLayout[];
  buildings: BuildingLayout[];
  bounds: {
    width: number;
    depth: number;
    maxHeight: number;
    radius: number;
  };
}

export interface LanguageStat {
  language: string;
  files: number;
  lines: number;
  percentage: number;
  color: string;
}

export interface RepoReport {
  id: string;
  metadata: RepoMetadata;
  files: RepoFile[];
  edges: DependencyEdge[];
  findings: SecurityFinding[];
  coverage: CoverageStats;
  risk: RiskSummary;
  city: CityLayout;
  languages: LanguageStat[];
  totalLines: number;
}

export interface RawFileInput {
  path: string;
  sizeBytes?: number;
  content?: string;
  deepScanned?: boolean;
  commitHeat?: number;
  isBinary?: boolean;
}

export interface FetchProgress {
  stage: 'metadata' | 'tree' | 'history' | 'contents' | 'analyzing' | 'done';
  message: string;
  current?: number;
  total?: number;
}
