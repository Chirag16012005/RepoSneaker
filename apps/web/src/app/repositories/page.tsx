"use client";

import * as React from "react";
import { FolderGit2, Plus, Search } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { EmptyState } from "@/components/empty-state";
import { RepositoryCard } from "@/components/repository-card";
import { DEMO_REPOSITORIES } from "@/lib/demo-data";

export default function RepositoriesPage() {
  const [query, setQuery] = React.useState("");

  const filtered = React.useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return DEMO_REPOSITORIES;
    return DEMO_REPOSITORIES.filter(
      (repo) =>
        repo.fullName.toLowerCase().includes(normalized) ||
        repo.description.toLowerCase().includes(normalized) ||
        repo.primaryLanguage.toLowerCase().includes(normalized),
    );
  }, [query]);

  return (
    <AppShell title="Repositories">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filter demo preview repositories…"
              aria-label="Filter repositories"
              className="h-9 w-full rounded-md border border-border bg-card pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </div>

          <button
            type="button"
            disabled
            title="GitHub repository connection is planned for a later phase"
            className="inline-flex h-9 cursor-not-allowed items-center gap-1.5 rounded-md border border-border bg-muted px-3 text-xs font-medium text-muted-foreground"
          >
            <Plus className="h-4 w-4" />
            Connect GitHub (Planned)
          </button>
        </div>

        <div className="rounded-md border border-border bg-card/70 px-4 py-3 text-xs text-muted-foreground">
          <strong className="font-medium text-foreground">Phase 0 notice:</strong> No GitHub
          repositories are connected or indexed. The entries below are static, explicitly labelled
          demo previews used only to validate the workspace layout.
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={FolderGit2}
            title="No matching preview repositories"
            description={`No demo preview entries matched "${query}".`}
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filtered.map((repo) => (
              <RepositoryCard key={repo.id} repository={repo} />
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
