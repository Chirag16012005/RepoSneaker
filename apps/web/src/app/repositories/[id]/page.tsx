import { AppShell } from "@/components/app-shell";
import { RepositoryWorkspace } from "@/components/workspace/repository-workspace";

export default async function RepositoryDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  return (
    <AppShell title="Repository Workspace">
      <RepositoryWorkspace repositoryId={id} />
    </AppShell>
  );
}
