"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Code2,
  GitCompareArrows,
  LayoutGrid,
  Loader2,
  MessageSquare,
  Network,
  RefreshCw,
} from "lucide-react";
import type { IndexingJobDto, RepositoryDto, SnapshotDto } from "@reposneaker/shared-types";
import { apiFetch } from "@/lib/api";
import { EmptyState } from "@/components/empty-state";
import { LoadingState } from "@/components/loading-state";
import { StatusIndicator } from "@/components/status-indicator";
import { AiChatPanel } from "@/components/workspace/ai-chat-panel";
import { ImpactAnalysisPanel } from "@/components/workspace/impact-analysis-panel";
import { KnowledgeGraphPanel } from "@/components/workspace/knowledge-graph-panel";
import { SourceExplorerPanel } from "@/components/workspace/source-explorer-panel";
import { cn } from "@/lib/utils";

type WorkspaceTab = "overview" | "graph" | "code" | "chat" | "impact";

const TABS: { id: WorkspaceTab; label: string; icon: typeof Code2 }[] = [
  { id: "overview", label: "Overview", icon: LayoutGrid },
  { id: "graph", label: "Knowledge Graph", icon: Network },
  { id: "code", label: "Source Explorer", icon: Code2 },
  { id: "chat", label: "AI Chat", icon: MessageSquare },
  { id: "impact", label: "Change Impact", icon: GitCompareArrows },
];

export function RepositoryWorkspace({ repositoryId }: { repositoryId: string }) {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = React.useState<WorkspaceTab>("overview");
  const [selectedSnapshotId, setSelectedSnapshotId] = React.useState<string | undefined>(undefined);
  const [selectedFilePath, setSelectedFilePath] = React.useState<string | null>(null);
  const [jumpToLine, setJumpToLine] = React.useState<number | undefined>(undefined);
  const [focusNodeId, setFocusNodeId] = React.useState<string | null>(null);
  const [highlightNodeIds, setHighlightNodeIds] = React.useState<string[]>([]);
  const [reindexing, setReindexing] = React.useState(false);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["repo-details", repositoryId],
    queryFn: () =>
      apiFetch<{
        repository: RepositoryDto;
        snapshots: SnapshotDto[];
        jobs: IndexingJobDto[];
      }>(`/repositories/${repositoryId}`),
    refetchInterval: (query) =>
      query.state.data?.repository.status === "indexing" ? 3000 : false,
  });

  if (isLoading) {
    return <LoadingState label="Loading repository workspace…" />;
  }

  if (isError || !data) {
    return (
      <EmptyState
        title="Could not load repository"
        description={error instanceof Error ? error.message : "Repository not found"}
        action={
          <Link
            href="/repositories"
            className="inline-flex h-8 items-center rounded-md border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-accent"
          >
            Back to repositories
          </Link>
        }
      />
    );
  }

  const { repository, snapshots, jobs } = data;
  const activeSnapshot =
    snapshots.find((s) => s.id === selectedSnapshotId) ??
    snapshots.find((s) => s.id === repository.latestSnapshotId) ??
    snapshots[0];

  const handleOpenFile = (filePath: string, line?: number) => {
    setSelectedFilePath(filePath);
    setJumpToLine(line);
    setActiveTab("code");
  };

  const handleFocusGraphNode = (nodeId: string) => {
    setFocusNodeId(nodeId);
    setActiveTab("graph");
  };

  const handleHighlightInGraph = (nodeIds: string[]) => {
    setHighlightNodeIds(nodeIds);
    setActiveTab("graph");
  };

  const triggerReindex = async () => {
    setReindexing(true);
    try {
      await apiFetch(`/repositories/${repositoryId}/reindex`, {
        method: "POST",
        body: JSON.stringify({ branch: repository.defaultBranch }),
      });
      void queryClient.invalidateQueries({ queryKey: ["repo-details", repositoryId] });
    } finally {
      setReindexing(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4">
        <div className="min-w-0">
          <Link
            href="/repositories"
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to repositories
          </Link>
          <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
            <h2 className="font-mono text-base font-semibold text-foreground">
              {repository.fullName}
            </h2>
            <StatusIndicator
              tone={
                repository.status === "ready"
                  ? "healthy"
                  : repository.status === "indexing"
                    ? "loading"
                    : repository.status === "failed"
                      ? "offline"
                      : "neutral"
              }
              label={repository.status}
              className="capitalize"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {snapshots.length > 0 ? (
            <select
              value={activeSnapshot?.id ?? ""}
              onChange={(e) => setSelectedSnapshotId(e.target.value || undefined)}
              className="h-8 rounded-md border border-border bg-background px-2 font-mono text-xs text-foreground"
            >
              {snapshots.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.branch} · {s.commitSha.slice(0, 8)} ({s.fileCount} files)
                </option>
              ))}
            </select>
          ) : null}

          <button
            type="button"
            onClick={() => void triggerReindex()}
            disabled={reindexing || repository.status === "indexing"}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-accent disabled:opacity-50"
          >
            {reindexing || repository.status === "indexing" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            Re-index
          </button>
        </div>
      </div>

      {/* Tabs Container */}
      <section className="flex flex-col rounded-lg border border-border bg-card">
        <div
          className="flex flex-wrap items-center gap-1 border-b border-border px-2 py-2"
          role="tablist"
          aria-label="Workspace views"
        >
          {TABS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                  active
                    ? "bg-accent text-foreground"
                    : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            );
          })}
        </div>

        <div className="p-4" role="tabpanel">
          {activeTab === "overview" ? (
            <div className="space-y-4">
              {!activeSnapshot ? (
                <EmptyState
                  title="Snapshot not ready yet"
                  description="Indexing is in progress or has not completed yet. Check recent jobs below."
                />
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-md border border-border bg-background p-3">
                      <p className="text-[11px] text-muted-foreground">Files</p>
                      <p className="mt-1 font-mono text-xl font-semibold">
                        {activeSnapshot.fileCount}
                      </p>
                    </div>
                    <div className="rounded-md border border-border bg-background p-3">
                      <p className="text-[11px] text-muted-foreground">Symbols</p>
                      <p className="mt-1 font-mono text-xl font-semibold">
                        {activeSnapshot.symbolCount}
                      </p>
                    </div>
                    <div className="rounded-md border border-border bg-background p-3">
                      <p className="text-[11px] text-muted-foreground">Graph Edges</p>
                      <p className="mt-1 font-mono text-xl font-semibold">
                        {activeSnapshot.edgeCount}
                      </p>
                    </div>
                    <div className="rounded-md border border-border bg-background p-3">
                      <p className="text-[11px] text-muted-foreground">Code Chunks</p>
                      <p className="mt-1 font-mono text-xl font-semibold">
                        {activeSnapshot.chunkCount}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-md border border-border bg-background p-3">
                    <p className="text-xs font-semibold text-foreground">Language Breakdown</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {Object.entries(activeSnapshot.languages ?? {}).map(([lang, count]) => (
                        <span
                          key={lang}
                          className="rounded border border-border bg-card px-2.5 py-1 font-mono text-xs text-foreground"
                        >
                          {lang}: {count}
                        </span>
                      ))}
                    </div>
                  </div>
                </>
              )}

              <div className="rounded-md border border-border bg-background p-3">
                <p className="text-xs font-semibold text-foreground">Recent Indexing Jobs</p>
                <ul className="mt-2 space-y-1.5 text-xs">
                  {jobs.slice(0, 6).map((j) => (
                    <li
                      key={j.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-border/50 bg-card px-3 py-1.5"
                    >
                      <span className="text-foreground">{j.message}</span>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {j.stage} · {j.progressPercent}%
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}

          {activeTab === "graph" ? (
            <KnowledgeGraphPanel
              repositoryId={repositoryId}
              snapshotId={activeSnapshot?.id}
              highlightNodeIds={highlightNodeIds}
              focusNodeId={focusNodeId}
              onOpenFile={handleOpenFile}
            />
          ) : null}

          {activeTab === "code" ? (
            <SourceExplorerPanel
              repositoryId={repositoryId}
              snapshotId={activeSnapshot?.id}
              selectedFilePath={selectedFilePath}
              onSelectFile={setSelectedFilePath}
              jumpToLine={jumpToLine}
            />
          ) : null}

          {activeTab === "chat" ? (
            <AiChatPanel
              repositoryId={repositoryId}
              snapshotId={activeSnapshot?.id}
              onOpenFile={handleOpenFile}
              onFocusGraphNode={handleFocusGraphNode}
            />
          ) : null}

          {activeTab === "impact" ? (
            <ImpactAnalysisPanel
              repositoryId={repositoryId}
              defaultBranch={repository.defaultBranch}
              onHighlightInGraph={handleHighlightInGraph}
            />
          ) : null}
        </div>
      </section>
    </div>
  );
}
