import Link from "next/link";
import { ArrowUpRight, GitBranch } from "lucide-react";
import type { DemoRepository } from "@/lib/demo-data";
import { StatusIndicator } from "@/components/status-indicator";

export function RepositoryCard({ repository }: { repository: DemoRepository }) {
  return (
    <Link
      href={`/repositories/${repository.id}`}
      className="group flex flex-col justify-between rounded-lg border border-border bg-card p-4 transition-colors hover:border-muted-foreground/40 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <div>
        <div className="flex items-start justify-between gap-2">
          <p className="font-mono text-sm font-medium text-foreground group-hover:text-primary">
            {repository.fullName}
          </p>
          <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground" />
        </div>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          {repository.description}
        </p>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
        <div className="flex items-center gap-3">
          <span className="font-medium text-foreground">{repository.primaryLanguage}</span>
          <span className="inline-flex items-center gap-1 font-mono">
            <GitBranch className="h-3.5 w-3.5" />
            {repository.defaultBranch}
          </span>
        </div>
        <StatusIndicator tone="neutral" label="Demo Preview" className="py-0.5 text-[11px]" />
      </div>
    </Link>
  );
}
