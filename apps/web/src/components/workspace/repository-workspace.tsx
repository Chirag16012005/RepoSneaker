"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Code2,
  FileCode2,
  FolderTree,
  GitCompareArrows,
  MessageSquare,
  Network,
} from "lucide-react";
import type { DemoRepository } from "@/lib/demo-data";
import { EmptyState } from "@/components/empty-state";
import { StatusIndicator } from "@/components/status-indicator";
import { cn } from "@/lib/utils";

type WorkspaceTab = "code" | "chat" | "architecture" | "impact";

const TABS: { id: WorkspaceTab; label: string; icon: typeof Code2 }[] = [
  { id: "code", label: "Source Viewer", icon: Code2 },
  { id: "chat", label: "Repository Chat", icon: MessageSquare },
  { id: "architecture", label: "Architecture Explorer", icon: Network },
  { id: "impact", label: "Change Impact", icon: GitCompareArrows },
];

export function RepositoryWorkspace({ repository }: { repository: DemoRepository }) {
  const [activeTab, setActiveTab] = React.useState<WorkspaceTab>("code");
  const [selectedPath, setSelectedPath] = React.useState<string>(
    repository.sampleFiles[0]?.path ?? "",
  );

  const selectedFile = repository.sampleFiles.find((file) => file.path === selectedPath);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4">
        <div className="min-w-0">
          <Link
            href="/repositories"
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to repositories
          </Link>
          <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
            <h2 className="font-mono text-base font-semibold text-foreground">
              {repository.fullName}
            </h2>
            <StatusIndicator tone="neutral" label="Demo Preview — Not Indexed" />
          </div>
          <p className="mt-1 text-xs text-muted-foreground">{repository.description}</p>
        </div>
        <div className="text-right font-mono text-xs text-muted-foreground">
          <div>Language: {repository.primaryLanguage}</div>
          <div>Branch: {repository.defaultBranch}</div>
        </div>
      </div>

      <div className="grid min-h-[540px] grid-cols-1 gap-4 lg:grid-cols-12">
        {/* File Explorer foundation */}
        <section
          className="flex flex-col rounded-lg border border-border bg-card lg:col-span-3"
          aria-label="File explorer"
        >
          <div className="flex items-center gap-2 border-b border-border px-3 py-2.5 text-xs font-medium text-foreground">
            <FolderTree className="h-4 w-4 text-muted-foreground" />
            File Explorer (Preview)
          </div>
          <ul className="flex-1 divide-y divide-border/60 p-2">
            {repository.sampleFiles.map((file) => {
              const selected = file.path === selectedPath;
              return (
                <li key={file.path}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPath(file.path);
                      setActiveTab("code");
                    }}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left font-mono text-xs transition-colors",
                      selected
                        ? "bg-accent text-foreground"
                        : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                    )}
                  >
                    <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{file.path}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="border-t border-border px-3 py-2 text-[11px] text-muted-foreground">
            Static layout entries only. Real trees will load from indexed commits.
          </p>
        </section>

        {/* Main multi-view workspace panel */}
        <section className="flex flex-col rounded-lg border border-border bg-card lg:col-span-9">
          <div
            className="flex flex-wrap items-center gap-1 border-b border-border px-2 py-2"
            role="tablist"
            aria-label="Workspace views"
          >
            {TABS.map(({ id, label, icon: Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(id)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                    active
                      ? "bg-accent text-foreground"
                      : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              );
            })}
          </div>

          <div className="flex-1 p-4" role="tabpanel">
            {activeTab === "code" ? (
              <div className="flex h-full flex-col gap-3">
                <div className="flex items-center justify-between rounded-md border border-border bg-background px-3 py-2 font-mono text-xs">
                  <span className="text-foreground">
                    {selectedFile ? selectedFile.path : "No file selected"}
                  </span>
                  <span className="text-muted-foreground">
                    {selectedFile ? selectedFile.language : "—"}
                  </span>
                </div>
                <EmptyState
                  icon={Code2}
                  title="Monaco Source-Code Viewer Planned"
                  description={
                    selectedFile
                      ? `Preview entry: ${selectedFile.summary} Full read-only source inspection with exact line citations will connect to indexed Git commits in a later phase.`
                      : "Select a preview file on the left to inspect its metadata."
                  }
                  className="flex-1"
                />
              </div>
            ) : null}

            {activeTab === "chat" ? (
              <EmptyState
                icon={MessageSquare}
                title="Grounded Repository Chat Not Active"
                description="Multi-step LangGraph investigation, hybrid retrieval (vector + lexical + symbol + graph), and verifiable source citations are planned for later phases. No simulated AI responses are generated in Phase 0."
                className="h-full"
              />
            ) : null}

            {activeTab === "architecture" ? (
              <EmptyState
                icon={Network}
                title="Architecture & Dependency Graph Planned"
                description="Interactive React Flow exploration of C++ Tree-sitter call graphs and cross-file dependencies (distinguishing resolved, ambiguous, and unresolved edges) will appear here once Phase 1–2 indexing is wired."
                className="h-full"
              />
            ) : null}

            {activeTab === "impact" ? (
              <EmptyState
                icon={GitCompareArrows}
                title="Change-Impact Analysis Planned"
                description="Commit-scoped Git diff analysis, impacted callers/tests traversal, and risk reporting will be enabled after the dependency graph and ingestion pipeline are implemented."
                className="h-full"
              />
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}
