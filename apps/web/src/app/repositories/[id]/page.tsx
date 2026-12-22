import Link from "next/link";
import { FolderGit2 } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { EmptyState } from "@/components/empty-state";
import { RepositoryWorkspace } from "@/components/workspace/repository-workspace";
import { findDemoRepository } from "@/lib/demo-data";

export default async function RepositoryDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const repository = findDemoRepository(id);

  if (!repository) {
    return (
      <AppShell title="Repository Workspace">
        <EmptyState
          icon={FolderGit2}
          title="Repository not found"
          description={`No demo preview exists for "${id}". Connected GitHub repositories are not enabled in Phase 0.`}
          action={
            <Link
              href="/repositories"
              className="inline-flex h-8 items-center rounded-md border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-accent"
            >
              Return to repositories
            </Link>
          }
        />
      </AppShell>
    );
  }

  return (
    <AppShell title={repository.fullName}>
      <RepositoryWorkspace repository={repository} />
    </AppShell>
  );
}
