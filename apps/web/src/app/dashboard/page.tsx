"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ArrowUpRight, FolderGit2, GitBranch, Layers, LogIn } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ApiHealthIndicator } from "@/components/api-health-indicator";
import { useAuth } from "@/components/auth-provider";
import { EmptyState } from "@/components/empty-state";
import { LoadingState } from "@/components/loading-state";
import { StatusIndicator } from "@/components/status-indicator";
import { apiFetch } from "@/lib/api";

interface RepoListItem {
  id: string;
  fullName: string;
  githubUrl: string;
  defaultBranch: string;
  status: "pending" | "indexing" | "ready" | "failed";
  primaryLanguage: string | null;
  latestCommitSha: string | null;
  fileCount: number | null;
  symbolCount: number | null;
  edgeCount: number | null;
  updatedAt: string;
}

export default function DashboardPage() {
  const { user, loading: authLoading } = useAuth();

  const { data: repos = [], isLoading } = useQuery({
    queryKey: ["repositories"],
    queryFn: () => apiFetch<RepoListItem[]>("/repositories"),
    enabled: Boolean(user),
    refetchInterval: 10_000,
  });

  const totalFiles = repos.reduce((sum, r) => sum + (r.fileCount ?? 0), 0);
  const totalSymbols = repos.reduce((sum, r) => sum + (r.symbolCount ?? 0), 0);

  return (
    <AppShell title="Dashboard">
      <div className="space-y-6">
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-lg border border-border bg-card p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Connected Repositories</span>
              <FolderGit2 className="h-4 w-4" />
            </div>
            <p className="mt-2 font-mono text-2xl font-semibold text-foreground">{repos.length}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {repos.filter((r) => r.status === "ready").length} ready ·{" "}
              {repos.filter((r) => r.status === "indexing").length} indexing
            </p>
          </div>

          <div className="rounded-lg border border-border bg-card p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Indexed Files</span>
              <GitBranch className="h-4 w-4" />
            </div>
            <p className="mt-2 font-mono text-2xl font-semibold text-foreground">{totalFiles}</p>
            <p className="mt-1 text-xs text-muted-foreground">Across latest commit snapshots</p>
          </div>

          <div className="rounded-lg border border-border bg-card p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Extracted Symbols</span>
              <Layers className="h-4 w-4" />
            </div>
            <p className="mt-2 font-mono text-2xl font-semibold text-foreground">{totalSymbols}</p>
            <p className="mt-1 text-xs text-muted-foreground">Tree-sitter multi-language AST</p>
          </div>
        </section>

        <ApiHealthIndicator />

        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Your Repositories</h2>
              <p className="text-xs text-muted-foreground">
                Commit-scoped repositories indexed with C++20 Tree-sitter.
              </p>
            </div>
            {user ? (
              <Link
                href="/repositories"
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                Import / Manage
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            ) : null}
          </div>

          {authLoading ? (
            <LoadingState label="Checking session…" />
          ) : !user ? (
            <EmptyState
              icon={LogIn}
              title="Sign in to view your repositories"
              description="Authenticate or create an account to import GitHub repositories, inspect dependency graphs, and run grounded AI investigations."
              action={
                <div className="flex items-center gap-2">
                  <Link
                    href="/login"
                    className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:opacity-90"
                  >
                    Sign in
                  </Link>
                  <Link
                    href="/register"
                    className="inline-flex h-8 items-center rounded-md border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-accent"
                  >
                    Create account
                  </Link>
                </div>
              }
            />
          ) : isLoading ? (
            <LoadingState label="Loading repositories…" />
          ) : repos.length === 0 ? (
            <EmptyState
              icon={FolderGit2}
              title="No repositories indexed yet"
              description="Submit a GitHub repository URL to clone, scan, parse with Tree-sitter, and construct an interactive dependency graph."
              action={
                <Link
                  href="/repositories"
                  className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:opacity-90"
                >
                  Import a repository
                </Link>
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {repos.map((repo) => (
                <Link
                  key={repo.id}
                  href={`/repositories/${repo.id}`}
                  className="group flex flex-col justify-between rounded-lg border border-border bg-card p-4 transition-colors hover:border-muted-foreground/40 hover:bg-accent/40"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-mono text-sm font-medium text-foreground group-hover:text-primary">
                        {repo.fullName}
                      </p>
                      <p className="mt-1 truncate text-xs text-muted-foreground">
                        {repo.defaultBranch}
                        {repo.latestCommitSha ? ` · ${repo.latestCommitSha.slice(0, 8)}` : ""}
                      </p>
                    </div>
                    <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground group-hover:text-foreground" />
                  </div>
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
                    <span>
                      {repo.primaryLanguage ?? "—"} · {repo.fileCount ?? 0} files ·{" "}
                      {repo.symbolCount ?? 0} symbols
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
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
