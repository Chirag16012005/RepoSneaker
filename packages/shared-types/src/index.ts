export type SupportedLanguage = "cpp" | "c" | "python" | "javascript" | "typescript" | "unknown";

export type SymbolKind =
  | "function"
  | "method"
  | "class"
  | "struct"
  | "interface"
  | "type"
  | "namespace"
  | "module"
  | "variable"
  | "unknown";

export type EdgeStatus = "resolved" | "ambiguous" | "unresolved";

export type EdgeKind =
  | "defines"
  | "include"
  | "import"
  | "call"
  | "call_dependency"
  | "inherits"
  | "implements"
  | "reference";

export type RepositoryStatus = "pending" | "indexing" | "ready" | "failed";

export type IndexingStage =
  | "queued"
  | "cloning"
  | "scanning"
  | "parsing"
  | "graphing"
  | "chunking"
  | "embedding"
  | "persisting"
  | "completed"
  | "failed";

export interface SourceLocation {
  line: number;
  column: number;
  byteOffset: number;
}

export interface EngineSymbol {
  id: string;
  scope: string;
  name: string;
  qualifiedName: string;
  kind: SymbolKind;
  signature: string;
  start: SourceLocation;
  end: SourceLocation;
}

export interface EngineReference {
  text: string;
  kind: string;
  start: SourceLocation;
  end: SourceLocation;
}

export interface EngineChunk {
  text: string;
  symbolId?: string;
  symbolName?: string;
  symbolKind?: string;
  chunkIndex: number;
  start: SourceLocation;
  end: SourceLocation;
}

export interface EngineParseResult {
  path: string;
  language: SupportedLanguage;
  hasErrors: boolean;
  byteSize: number;
  lineCount: number;
  contentSha256: string;
  symbols: EngineSymbol[];
  references: EngineReference[];
  chunks: EngineChunk[];
}

export interface EngineGraphNode {
  id: string;
  label: string;
  kind: string;
  file: string;
  language: SupportedLanguage;
  start: SourceLocation;
}

export interface EngineGraphEdge {
  from: string;
  to: string;
  kind: EdgeKind;
  status: EdgeStatus;
  reference: string;
  line?: number;
}

export interface EngineIndexResult {
  files: EngineParseResult[];
  skipped: number;
  nodes: EngineGraphNode[];
  edges: EngineGraphEdge[];
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  createdAt: string;
}

export interface RepositoryDto {
  id: string;
  ownerId: string;
  githubUrl: string;
  fullName: string;
  defaultBranch: string;
  isPrivate: boolean;
  latestCommitSha: string | null;
  latestSnapshotId: string | null;
  status: RepositoryStatus;
  primaryLanguage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SnapshotDto {
  id: string;
  repositoryId: string;
  commitSha: string;
  branch: string;
  status: string;
  fileCount: number;
  symbolCount: number;
  edgeCount: number;
  chunkCount: number;
  languages: Record<string, number>;
  errorMessage: string | null;
  indexedAt: string | null;
  createdAt: string;
}

export interface IndexingJobDto {
  id: string;
  repositoryId: string;
  snapshotId: string | null;
  commitSha: string | null;
  branch: string;
  stage: IndexingStage;
  progressPercent: number;
  totalFiles: number;
  processedFiles: number;
  message: string;
  incremental: boolean;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CitationDto {
  filePath: string;
  startLine: number;
  endLine: number;
  symbolName?: string;
  symbolId?: string;
  commitSha?: string;
  snippet?: string;
}

export interface InvestigationStepDto {
  step: string;
  tool?: string;
  summary: string;
  timestamp: string;
}

export interface ChatMessageDto {
  id: string;
  conversationId: string;
  role: "user" | "assistant";
  content: string;
  citations: CitationDto[];
  investigationSteps: InvestigationStepDto[];
  graphNodeIds: string[];
  insufficientEvidence: boolean;
  createdAt: string;
}

export interface ImpactPathDto {
  nodes: string[];
  edgeKinds: string[];
  statuses: EdgeStatus[];
  confirmed: boolean;
}

export interface ImpactedSymbolDto {
  nodeId: string;
  name: string;
  kind: string;
  filePath: string;
  startLine: number;
  confirmed: boolean;
  distance: number;
  path: ImpactPathDto;
}

export interface ImpactAnalysisResultDto {
  id: string;
  repositoryId: string;
  baseRef: string;
  headRef: string;
  baseCommitSha: string;
  headCommitSha: string;
  changedFiles: Array<{
    path: string;
    status: "added" | "modified" | "deleted" | "renamed";
    additions: number;
    deletions: number;
    changedLineRanges: Array<{ start: number; end: number }>;
  }>;
  directlyModifiedSymbols: Array<{
    nodeId: string;
    name: string;
    kind: string;
    filePath: string;
    startLine: number;
    endLine: number;
  }>;
  impactedSymbols: ImpactedSymbolDto[];
  impactedFiles: Array<{
    filePath: string;
    confirmed: boolean;
    distance: number;
  }>;
  edgeDiff: {
    addedEdges: number;
    removedEdges: number;
  };
  highlightNodeIds: string[];
  createdAt: string;
}
