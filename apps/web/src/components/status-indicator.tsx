import { cn } from "@/lib/utils";

export type StatusTone = "healthy" | "degraded" | "offline" | "loading" | "neutral";

const toneDotClass: Record<StatusTone, string> = {
  healthy: "bg-success",
  degraded: "bg-warning",
  offline: "bg-danger",
  loading: "bg-muted-foreground animate-pulse",
  neutral: "bg-muted-foreground/70",
};

export function StatusIndicator({
  tone,
  label,
  detail,
  className,
}: {
  tone: StatusTone;
  label: string;
  detail?: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground",
        className,
      )}
      role="status"
      aria-live="polite"
    >
      <span className={cn("h-2 w-2 shrink-0 rounded-full", toneDotClass[tone])} aria-hidden />
      <span>{label}</span>
      {detail ? <span className="text-muted-foreground">· {detail}</span> : null}
    </span>
  );
}
