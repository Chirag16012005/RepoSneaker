"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Save, ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ApiHealthIndicator } from "@/components/api-health-indicator";
import { useAuth } from "@/components/auth-provider";
import { useTheme } from "@/components/providers";
import { apiFetch } from "@/lib/api";
import { getApiBaseUrl } from "@/lib/health";
import { cn } from "@/lib/utils";

interface ProviderSettingsResponse {
  hasGithubToken: boolean;
}

export default function SettingsPage() {
  const { theme, setTheme } = useTheme();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const { data: settings } = useQuery({
    queryKey: ["provider-settings"],
    queryFn: () => apiFetch<ProviderSettingsResponse>("/settings/providers"),
    enabled: Boolean(user),
  });

  const [githubToken, setGithubToken] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!githubToken.trim()) return;
    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      await apiFetch("/settings/providers", {
        method: "PUT",
        body: JSON.stringify({ githubToken: githubToken.trim() }),
      });
      setGithubToken("");
      setNotice("GitHub token saved and encrypted at rest.");
      void queryClient.invalidateQueries({ queryKey: ["provider-settings"] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save GitHub token");
    } finally {
      setSaving(false);
    }
  };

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
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                Platform-Managed AI Infrastructure
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                LLM, embedding, and reranking providers are managed centrally by the platform on the
                server. You do not need to supply API keys or select models to ask questions or
                analyze repositories.
              </p>
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-border bg-card p-5">
          <h2 className="text-sm font-semibold text-foreground">API Configuration</h2>
          <div className="mt-3 rounded-md border border-border bg-background px-3 py-2 font-mono text-xs text-foreground">
            {getApiBaseUrl()}
          </div>
        </section>

        <ApiHealthIndicator />

        <section className="rounded-lg border border-border bg-card p-5">
          <h2 className="text-sm font-semibold text-foreground">
            GitHub Integration (Private Repositories)
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Public GitHub repositories require no token. For private repositories, optionally store
            a read-only GitHub token. It is encrypted with AES-256-GCM at rest and never returned in
            plaintext.
          </p>

          {!user ? (
            <p className="mt-4 text-xs text-muted-foreground">
              <Link href="/login" className="font-medium text-primary hover:underline">
                Sign in
              </Link>{" "}
              to manage private repository access.
            </p>
          ) : (
            <form onSubmit={handleSave} className="mt-4 space-y-4 text-xs">
              <label className="block space-y-1">
                <span className="font-medium text-foreground">
                  GitHub Personal Access Token{" "}
                  {settings?.hasGithubToken ? "(configured)" : "(not configured)"}
                </span>
                <input
                  type="password"
                  value={githubToken}
                  onChange={(e) => setGithubToken(e.target.value)}
                  placeholder={settings?.hasGithubToken ? "Leave blank to keep existing" : "ghp_..."}
                  className="h-9 w-full rounded border border-border bg-background px-3 font-mono text-xs text-foreground"
                />
              </label>

              {notice ? <p className="text-xs text-success">{notice}</p> : null}
              {error ? <p className="text-xs text-danger">{error}</p> : null}

              <button
                type="submit"
                disabled={saving || !githubToken.trim()}
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-4 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                Save Token
              </button>
            </form>
          )}
        </section>
      </div>
    </AppShell>
  );
}
