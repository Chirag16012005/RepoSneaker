"use client";

import { AppShell } from "@/components/app-shell";
import { ApiHealthIndicator } from "@/components/api-health-indicator";
import { useTheme } from "@/components/providers";
import { getApiBaseUrl } from "@/lib/health";
import { cn } from "@/lib/utils";

export default function SettingsPage() {
  const { theme, setTheme } = useTheme();

  return (
    <AppShell title="Settings">
      <div className="max-w-3xl space-y-6">
        <section className="rounded-lg border border-border bg-card p-5">
          <h2 className="text-sm font-semibold text-foreground">Appearance</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Choose between the default dark developer workspace and the optional light theme.
          </p>
          <div className="mt-4 flex gap-2">
            {(["dark", "light"] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setTheme(option)}
                className={cn(
                  "rounded-md border px-3 py-1.5 text-xs font-medium capitalize transition-colors",
                  theme === option
                    ? "border-primary bg-primary/10 text-foreground"
                    : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                {option}
              </button>
            ))}
          </div>
        </section>

        <section className="rounded-lg border border-border bg-card p-5">
          <h2 className="text-sm font-semibold text-foreground">API Configuration</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Configured via <code className="font-mono">NEXT_PUBLIC_API_URL</code>.
          </p>
          <div className="mt-3 rounded-md border border-border bg-background px-3 py-2 font-mono text-xs text-foreground">
            {getApiBaseUrl()}
          </div>
        </section>

        <ApiHealthIndicator />

        <section className="rounded-lg border border-border bg-card p-5">
          <h2 className="text-sm font-semibold text-foreground">Authentication &amp; Tokens</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            User authentication, GitHub App installation, and LLM provider settings are intentionally
            deferred beyond Phase 0. No credentials are stored or collected here.
          </p>
        </section>
      </div>
    </AppShell>
  );
}
