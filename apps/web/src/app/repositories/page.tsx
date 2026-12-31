"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRight,
  FolderGit2,
  GitBranch,
  Loader2,
  LogIn,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { useAuth } from "@/components/auth-provider";
import { EmptyState } from "@/components/empty-state";
import { LoadingState } from "@/components/loading-state";
import { StatusIndicator } from "@/components/status-indicator";
import { apiFetch, getStoredToken } from "@/lib/api";
import { getApiBaseUrl } from "@/lib/health";

interface RepoListItem {
  id: string;
  fullName: string;
  githubUrl: string;
  defaultBranch: string;
  isPrivate: boolean;
  status: "pending" | "indexing" | "ready" | "failed";
  primaryLanguage: string | null;
  latestCommitSha: string | null;
  fileCount: number | null;
  symbolCount: number | null;
  edgeCount: number | null;
}

interface ActiveJobProgress {
  jobId: string;
  repositoryId: string;
  stage: string;
  progressPercent: number;
  message: string;
}

export default function RepositoriesPage() {
  const { user, loading: authLoading } = useAuth();
  const queryClient = useQueryClient();

  const [query, setQuery] = React.useState("");
  const [githubUrl, setGithubUrl] = React.useState("");
  const [branch, setBranch] = React.useState("");
  const [commitSha, setCommitSha] = React.useState("");
  const [exclusions, setExclusions] = React.useState("");
  const [isPrivate, setIsPrivate] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [activeJob, setActiveJob] = React.useState<ActiveJobProgress | null>(null);

  const { data: repos = [], isLoading } = useQuery({
    queryKey: ["repositories"],
    queryFn: () => apiFetch<RepoListItem[]>("/repositories"),
    enabled: Boolean(user),
    refetchInterval: 8_000,
  });

  const filtered = React.useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return repos;
    return repos.filter(
      (repo) =>
        repo.fullName.toLowerCase().includes(normalized) ||
        (repo.primaryLanguage ?? "").toLowerCase().includes(normalized),
    );
  }, [query, repos]);

  React.useEffect(() => {
    if (!activeJob) return;
    if (activeJob.stage === "completed" || activeJob.stage === "failed") return;

    const token = getStoredToken();
    const url = `${getApiBaseUrl()}/repositories/${activeJob.repositoryId}/jobs/${activeJob.jobId}/stream${
      token ? `?token=${encodeURIComponent(token)}` : ""
    }`;
    const source = new EventSource(url);

    source.addEventListener("progress", (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data) as {
          id?: string;
          jobId?: string;
          repositoryId?: string;
          stage: string;
          progressPercent: number;
          message: string;
        };
        setActiveJob({
          jobId: data.jobId ?? data.id ?? activeJob.jobId,
          repositoryId: data.repositoryId ?? activeJob.repositoryId,
          stage: data.stage,
          progressPercent: data.progressPercent,
          message: data.message,
        });
        if (data.stage === "completed" || data.stage === "failed") {
          source.close();
          void queryClient.invalidateQueries({ queryKey: ["repositories"] });
        }
      } catch {
        // ignore parse error
      }
    });

    source.onerror = () => {
      source.close();
    };

    return () => source.close();
  }, [activeJob, queryClient]);

  const handleImport = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const excludePatterns = exclusions
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await apiFetch<{
        repository: { id: string };
        job: { id: string; stage: string; progressPercent: number; message: string };
      }>("/repositories", {
        method: "POST",
        body: JSON.stringify({
          githubUrl: githubUrl.trim(),
          ...(branch.trim() ? { branch: branch.trim() } : {}),
          ...(commitSha.trim() ? { commitSha: commitSha.trim() } : {}),
          isPrivate,
          ...(excludePatterns.length > 0 ? { excludePatterns } : {}),
        }),
      });
      setActiveJob({
        jobId: res.job.id,
        repositoryId: res.repository.id,
        stage: res.job.stage,
        progressPercent: res.job.progressPercent,
        message: res.job.message,
      });
      setGithubUrl("");
      setBranch("");
      setCommitSha("");
      setExclusions("");
      void queryClient.invalidateQueries({ queryKey: ["repositories"] });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to import repository");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string, fullName: string) => {
    if (!window.confirm(`Delete ${fullName} and all indexed snapshots?`)) return;
    await apiFetch(`/repositories/${id}`, { method: "DELETE" });
    void queryClient.invalidateQueries({ queryKey: ["repositories"] });
  };

  return (
    <AppShell title="Repositories">
      <div className="space-y-6">
        {authLoading ? (
          <LoadingState label="Checking session…" />
        ) : !user ? (
          <EmptyState
            icon={LogIn}
            title="Authentication required"
            description="Sign in to import GitHub repositories, trigger incremental indexing, and view dependency graphs."
            action={
              <Link
                href="/login"
                className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:opacity-90"
              >
                Sign in
              </Link>
            }
          />
        ) : (
          <>
            <form
              onSubmit={handleImport}
              className="space-y-3 rounded-lg border border-border bg-card p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">
                    Import GitHub Repository
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    HTTPS GitHub URLs only. Repositories are analyzed statically and never executed.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
                <input
                  type="url"
                  required
                  value={githubUrl}
                  onChange={(e) => setGithubUrl(e.target.value)}
                  placeholder="https://github.com/owner/repository"
                  className="h-9 rounded-md border border-border bg-background px-3 font-mono text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary md:col-span-5"
                />
                <input
                  type="text"
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  placeholder="Branch (default)"
                  className="h-9 rounded-md border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary md:col-span-2"
                />
                <input
                  type="text"
                  value={commitSha}
                  onChange={(e) => setCommitSha(e.target.value)}
                  placeholder="Commit SHA (optional)"
                  className="h-9 rounded-md border border-border bg-background px-3 font-mono text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary md:col-span-3"
                />
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60 md:col-span-2"
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Plus className="h-4 w-4" />
                  )}
                  Import &amp; Index
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <input
                  type="text"
                  value={exclusions}
                  onChange={(e) => setExclusions(e.target.value)}
                  placeholder="Extra exclusions (comma-separated, e.g. generated, docs/assets)"
                  className="h-8 flex-1 rounded-md border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                />
                <label className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={isPrivate}
                    onChange={(e) => setIsPrivate(e.target.checked)}
                    className="rounded border-border"
                  />
                  Private repo (uses GitHub token in Settings)
                </label>
              </div>

              {formError ? (
                <p className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
                  {formError}
                </p>
              ) : null}
            </form>

            {activeJob ? (
              <div className="rounded-lg border border-border bg-card p-4">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-foreground">
                    Indexing progress · <span className="capitalize">{activeJob.stage}</span>
                  </span>
                  <span className="font-mono text-muted-foreground">
                    {activeJob.progressPercent}%
                  </span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full bg-primary transition-all duration-300"
                    style={{ width: `${Math.max(4, activeJob.progressPercent)}%` }}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>{activeJob.message}</span>
                  {activeJob.stage === "completed" ? (
                    <Link
                      href={`/repositories/${activeJob.repositoryId}`}
                      className="font-medium text-primary hover:underline"
                    >
                      Open workspace →
                    </Link>
                  ) : null}
                </div>
              </div>
            ) : null}

            <div className="relative w-full max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Filter repositories…"
                aria-label="Filter repositories"
                className="h-9 w-full rounded-md border border-border bg-card pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </div>

            {isLoading ? (
              <LoadingState label="Loading repositories…" />
            ) : filtered.length === 0 ? (
              <EmptyState
                icon={FolderGit2}
                title="No repositories found"
                description={
                  query
                    ? `No repositories matched "${query}".`
                    : "Submit a GitHub repository URL above to start indexing."
                }
              />
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {filtered.map((repo) => (
                  <div
                    key={repo.id}
                    className="flex flex-col justify-between rounded-lg border border-border bg-card p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <Link
                        href={`/repositories/${repo.id}`}
                        className="group min-w-0 flex-1"
                      >
                        <p className="flex items-center gap-1.5 truncate font-mono text-sm font-medium text-foreground group-hover:text-primary">
                          <span className="truncate">{repo.fullName}</span>
                          <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground group-hover:text-primary" />
                        </p>
                        <p className="mt-1 inline-flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
                          <GitBranch className="h-3 w-3" />
                          {repo.defaultBranch}
                          {repo.latestCommitSha ? ` · ${repo.latestCommitSha.slice(0, 8)}` : ""}
                        </p>
                      </Link>
                      <button
                        type="button"
                        onClick={() => void handleDelete(repo.id, repo.fullName)}
                        aria-label={`Delete ${repo.fullName}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-danger/10 hover:text-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
                      <span>
                        {repo.primaryLanguage ?? "—"} · {repo.fileCount ?? 0} files ·{" "}
                        {repo.symbolCount ?? 0} symbols · {repo.edgeCount ?? 0} edges
                      </span>
                      <StatusIndicator
                        tone={
                          repo.status === "ready"
                            ? "healthy"
                            : repo.status === "indexing"
                              ? "loading"
                              : repo.status === "failed"
                                ? "offline"
                                : "neutral"
                        }
                        label={repo.status}
                        className="py-0.5 text-[11px] capitalize"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
