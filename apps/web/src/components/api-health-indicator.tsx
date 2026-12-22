"use client";

import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { fetchApiHealth, getApiBaseUrl } from "@/lib/health";
import { StatusIndicator } from "@/components/status-indicator";
import { cn } from "@/lib/utils";

export function ApiHealthIndicator({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ["api-health"],
    queryFn: ({ signal }) => fetchApiHealth(signal),
    refetchInterval: 30_000,
  });

  if (compact) {
    if (isLoading) {
      return <StatusIndicator tone="loading" label="API checking" className={className} />;
    }
    if (isError || !data) {
      return <StatusIndicator tone="offline" label="API offline" className={className} />;
    }
    return (
      <StatusIndicator
        tone={data.status === "ok" ? "healthy" : "degraded"}
        label={data.status === "ok" ? "API online" : "API degraded"}
        detail={`v${data.version}`}
        className={className}
      />
    );
  }

  return (
    <div className={cn("rounded-lg border border-border bg-card p-4", className)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-foreground">Backend API Health</p>
          <p className="mt-0.5 font-mono text-xs text-muted-foreground">
            GET {getApiBaseUrl()}/health
          </p>
        </div>
        <div className="flex items-center gap-2">
          {isLoading ? (
            <StatusIndicator tone="loading" label="Checking" />
          ) : isError || !data ? (
            <StatusIndicator tone="offline" label="Unreachable" />
          ) : (
            <StatusIndicator
              tone={data.status === "ok" ? "healthy" : "degraded"}
              label={data.status === "ok" ? "Healthy" : data.status}
              detail={`v${data.version}`}
            />
          )}
          <button
            type="button"
            onClick={() => void refetch()}
            disabled={isFetching}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-50"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", isFetching && "animate-spin")} />
            Refresh
          </button>
        </div>
      </div>

      {isError ? (
        <p className="mt-3 text-xs text-danger">
          Could not reach the NestJS API ({error instanceof Error ? error.message : "Network error"}
          ). Start it with <code className="font-mono">pnpm dev:api</code>.
        </p>
      ) : data ? (
        <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-border pt-3 text-xs sm:grid-cols-4">
          <div>
            <dt className="text-muted-foreground">Service</dt>
            <dd className="mt-0.5 font-mono text-foreground">{data.service}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Environment</dt>
            <dd className="mt-0.5 font-mono text-foreground">{data.environment}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Uptime</dt>
            <dd className="mt-0.5 font-mono text-foreground">{data.uptimeSeconds}s</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Last Checked</dt>
            <dd className="mt-0.5 font-mono text-foreground">
              {new Date(data.timestamp).toLocaleTimeString()}
            </dd>
          </div>
        </dl>
      ) : null}
    </div>
  );
}
