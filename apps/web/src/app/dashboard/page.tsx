import Link from "next/link";
import { ArrowRight, FolderGit2, GitBranch, Layers } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ApiHealthIndicator } from "@/components/api-health-indicator";
import { EmptyState } from "@/components/empty-state";
import { RepositoryCard } from "@/components/repository-card";
import { DEMO_REPOSITORIES } from "@/lib/demo-data";

export default function DashboardPage() {
  return (
    <AppShell title="Dashboard">
      <div className="space-y-6">
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-lg border border-border bg-card p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Connected Repositories</span>
              <FolderGit2 className="h-4 w-4" />
            </div>
            <p className="mt-2 font-mono text-2xl font-semibold text-foreground">0</p>
            <p className="mt-1 text-xs text-muted-foreground">
              GitHub OAuth &amp; ingestion planned
            </p>
          </div>

          <div className="rounded-lg border border-border bg-card p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Indexed Commits</span>
              <GitBranch className="h-4 w-4" />
            </div>
            <p className="mt-2 font-mono text-2xl font-semibold text-foreground">0</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Tree-sitter indexing starts in Phase 1
            </p>
          </div>

          <div className="rounded-lg border border-border bg-card p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Demo Layout Previews</span>
              <Layers className="h-4 w-4" />
            </div>
            <p className="mt-2 font-mono text-2xl font-semibold text-foreground">
              {DEMO_REPOSITORIES.length}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">Static UI placeholders only</p>
          </div>
        </section>

        <ApiHealthIndicator />

        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Connected Repositories</h2>
              <p className="text-xs text-muted-foreground">
                Live GitHub repository connections are not enabled in Phase 0.
              </p>
            </div>
          </div>
          <EmptyState
            icon={FolderGit2}
            title="No repositories connected yet"
            description="Phase 0 establishes the platform architecture without fake GitHub connections or ingestion. Once the C++ engine and ingestion pipeline are built, connected repositories will appear here."
          />
        </section>

        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                Workspace Layout Previews (Demo Data)
              </h2>
              <p className="text-xs text-muted-foreground">
                Explicitly labelled preview records to inspect the repository workspace shell.
              </p>
            </div>
            <Link
              href="/repositories"
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              View all
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {DEMO_REPOSITORIES.map((repo) => (
              <RepositoryCard key={repo.id} repository={repo} />
            ))}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
