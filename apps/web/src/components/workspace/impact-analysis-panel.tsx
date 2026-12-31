"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { GitCompareArrows, Loader2, Network } from "lucide-react";
import type { ImpactAnalysisResultDto } from "@reposneaker/shared-types";
import { apiFetch } from "@/lib/api";
import { EmptyState } from "@/components/empty-state";
import { StatusIndicator } from "@/components/status-indicator";

export function ImpactAnalysisPanel({
  repositoryId,
  defaultBranch,
  onHighlightInGraph,
}: {
  repositoryId: string;
  defaultBranch: string;
  onHighlightInGraph: (nodeIds: string[]) => void;
}) {
  const queryClient = useQueryClient();
  const [baseRef, setBaseRef] = React.useState(`${defaultBranch}~1`);
  const [headRef, setHeadRef] = React.useState("HEAD");
  const [maxDepth, setMaxDepth] = React.useState(4);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [latestResult, setLatestResult] = React.useState<ImpactAnalysisResultDto | null>(null);

  const { data: history = [] } = useQuery({
    queryKey: ["repo-impact-history", repositoryId],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          baseRef: string;
          headRef: string;
          baseCommitSha: string;
          headCommitSha: string;
          summary: Omit<
            ImpactAnalysisResultDto,
            "id" | "repositoryId" | "baseRef" | "headRef" | "baseCommitSha" | "headCommitSha" | "createdAt"
          >;
          createdAt: string;
        }>
      >(`/repositories/${repositoryId}/impact`),
  });

  const active =
    latestResult ??
    (history[0]
      ? {
          id: history[0].id,
          repositoryId,
          baseRef: history[0].baseRef,
          headRef: history[0].headRef,
          baseCommitSha: history[0].baseCommitSha,
          headCommitSha: history[0].headCommitSha,
          ...history[0].summary,
          createdAt: history[0].createdAt,
        }
      : null);

  const runAnalysis = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<ImpactAnalysisResultDto>(`/repositories/${repositoryId}/impact`, {
        method: "POST",
        body: JSON.stringify({ baseRef: baseRef.trim(), headRef: headRef.trim(), maxDepth }),
      });
      setLatestResult(res);
      void queryClient.invalidateQueries({ queryKey: ["repo-impact-history", repositoryId] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to run change-impact analysis");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={runAnalysis}
        className="flex flex-wrap items-end gap-3 rounded-md border border-border bg-background p-3"
      >
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-muted-foreground">Base ref / commit</label>
          <input
            type="text"
            required
            value={baseRef}
            onChange={(e) => setBaseRef(e.target.value)}
            className="h-8 w-44 rounded border border-border bg-card px-2.5 font-mono text-xs text-foreground"
          />
        </div>
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-muted-foreground">Head ref / commit</label>
          <input
            type="text"
            required
            value={headRef}
            onChange={(e) => setHeadRef(e.target.value)}
            className="h-8 w-44 rounded border border-border bg-card px-2.5 font-mono text-xs text-foreground"
          />
        </div>
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-muted-foreground">Depth</label>
          <input
            type="number"
            min={1}
            max={8}
            value={maxDepth}
            onChange={(e) => setMaxDepth(Math.max(1, Math.min(8, Number(e.target.value) || 4)))}
            className="h-8 w-16 rounded border border-border bg-card px-2 text-center text-xs text-foreground"
          />
        </div>
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-60"
        >
          {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <GitCompareArrows className="h-3.5 w-3.5" />}
          Analyze Impact
        </button>
      </form>

      {error ? (
        <p className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
          {error}
        </p>
      ) : null}

      {!active ? (
        <EmptyState
          icon={GitCompareArrows}
          title="No impact analysis yet"
          description="Compare two Git refs or commit SHAs to map changed lines to modified symbols and traverse confirmed vs potential downstream impacts."
        />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card p-3 text-xs">
            <div className="font-mono">
              {active.baseRef} ({active.baseCommitSha.slice(0, 7)}) → {active.headRef} (
              {active.headCommitSha.slice(0, 7)})
            </div>
            <div className="flex items-center gap-3">
              <span className="text-muted-foreground">
                +{active.edgeDiff.addedEdges} / -{active.edgeDiff.removedEdges} edges
              </span>
              <button
                type="button"
                onClick={() => onHighlightInGraph(active.highlightNodeIds)}
                className="inline-flex items-center gap-1 rounded border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:bg-accent"
              >
                <Network className="h-3.5 w-3.5" />
                Highlight in Graph ({active.highlightNodeIds.length})
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-md border border-border bg-background p-3">
              <h3 className="text-xs font-semibold text-foreground">
                Changed Files ({active.changedFiles.length})
              </h3>
              <ul className="mt-2 max-h-60 space-y-1 overflow-y-auto font-mono text-[11px]">
                {active.changedFiles.map((f) => (
                  <li
                    key={f.path}
                    className="flex items-center justify-between rounded border border-border/50 bg-card px-2 py-1"
                  >
                    <span className="truncate text-foreground">{f.path}</span>
                    <span className="ml-2 shrink-0 text-muted-foreground">
                      {f.status} +{f.additions}/-{f.deletions}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-md border border-border bg-background p-3">
              <h3 className="text-xs font-semibold text-foreground">
                Impacted Symbols ({active.impactedSymbols.length})
              </h3>
              <ul className="mt-2 max-h-60 space-y-1.5 overflow-y-auto text-[11px]">
                {active.impactedSymbols.length === 0 ? (
                  <li className="text-muted-foreground">No downstream callers found within depth.</li>
                ) : (
                  active.impactedSymbols.map((s) => (
                    <li
                      key={s.nodeId}
                      className="rounded border border-border/50 bg-card px-2.5 py-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-medium text-foreground">{s.name}</span>
                        <StatusIndicator
                          tone={s.confirmed ? "healthy" : "degraded"}
                          label={s.confirmed ? "Confirmed" : "Potential"}
                          detail={`hop ${s.distance}`}
                          className="py-0 text-[10px]"
                        />
                      </div>
                      <p className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">
                        {s.path.nodes.join(" → ")}
                      </p>
                    </li>
                  ))
                )}
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
