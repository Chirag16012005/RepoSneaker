"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { useQuery } from "@tanstack/react-query";
import { FileCode2, FolderTree, Search } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { EmptyState } from "@/components/empty-state";
import { LoadingState } from "@/components/loading-state";
import { cn } from "@/lib/utils";

const MonacoEditor = dynamic(() => import("@monaco-editor/react"), {
  ssr: false,
  loading: () => <LoadingState label="Loading code editor…" />,
});

interface FileListResponse {
  snapshotId: string;
  commitSha: string;
  files: Array<{
    id: string;
    path: string;
    language: string;
    byteSize: number;
    lineCount: number;
    hasParseErrors: boolean;
  }>;
}

interface FileContentResponse {
  snapshotId: string;
  commitSha: string;
  file: {
    id: string;
    path: string;
    language: string;
    byteSize: number;
    lineCount: number;
    hasParseErrors: boolean;
    content: string;
  };
  symbols: Array<{
    id: string;
    name: string;
    qualifiedName: string;
    kind: string;
    startLine: number;
    endLine: number;
  }>;
}

function monacoLanguage(lang: string): string {
  switch (lang) {
    case "cpp":
    case "c":
      return "cpp";
    case "tsx":
    case "typescript":
      return "typescript";
    case "javascript":
      return "javascript";
    case "python":
      return "python";
    default:
      return "plaintext";
  }
}

export function SourceExplorerPanel({
  repositoryId,
  snapshotId,
  selectedFilePath,
  onSelectFile,
  jumpToLine,
}: {
  repositoryId: string;
  snapshotId?: string;
  selectedFilePath: string | null;
  onSelectFile: (path: string) => void;
  jumpToLine?: number;
}) {
  const [filter, setFilter] = React.useState("");
  const [activeLine, setActiveLine] = React.useState<number | undefined>(jumpToLine);
  const editorRef = React.useRef<{ revealLineInCenter: (line: number) => void; setPosition: (pos: { lineNumber: number; column: number }) => void } | null>(null);

  React.useEffect(() => {
    setActiveLine(jumpToLine);
    if (jumpToLine && editorRef.current) {
      editorRef.current.revealLineInCenter(jumpToLine);
      editorRef.current.setPosition({ lineNumber: jumpToLine, column: 1 });
    }
  }, [jumpToLine, selectedFilePath]);

  const { data: fileList, isLoading: listLoading } = useQuery({
    queryKey: ["repo-files", repositoryId, snapshotId],
    queryFn: () =>
      apiFetch<FileListResponse>(
        `/repositories/${repositoryId}/files${snapshotId ? `?snapshotId=${encodeURIComponent(snapshotId)}` : ""}`,
      ),
  });

  const files = React.useMemo(() => {
    const all = fileList?.files ?? [];
    const needle = filter.trim().toLowerCase();
    if (!needle) return all;
    return all.filter((f) => f.path.toLowerCase().includes(needle));
  }, [fileList, filter]);

  const effectivePath = selectedFilePath ?? files[0]?.path ?? null;

  const { data: fileContent, isLoading: contentLoading } = useQuery({
    queryKey: ["repo-file-content", repositoryId, snapshotId, effectivePath],
    queryFn: () =>
      apiFetch<FileContentResponse>(
        `/repositories/${repositoryId}/file?path=${encodeURIComponent(effectivePath!)}${
          snapshotId ? `&snapshotId=${encodeURIComponent(snapshotId)}` : ""
        }`,
      ),
    enabled: Boolean(effectivePath),
  });

  return (
    <div className="grid min-h-[580px] grid-cols-1 gap-3 lg:grid-cols-12">
      {/* File Tree */}
      <aside className="flex max-h-[600px] flex-col rounded-md border border-border bg-background lg:col-span-3">
        <div className="border-b border-border p-2">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-foreground">
            <FolderTree className="h-3.5 w-3.5 text-muted-foreground" />
            Files ({fileList?.files.length ?? 0})
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter files…"
              className="h-7 w-full rounded border border-border bg-card pl-7 pr-2 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
            />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-1.5">
          {listLoading ? (
            <LoadingState label="Loading files…" className="border-0 py-4 text-xs" />
          ) : files.length === 0 ? (
            <p className="p-3 text-xs text-muted-foreground">No indexed files match.</p>
          ) : (
            <ul className="space-y-0.5">
              {files.map((f) => (
                <li key={f.id}>
                  <button
                    type="button"
                    onClick={() => onSelectFile(f.path)}
                    className={cn(
                      "flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left font-mono text-[11px] transition-colors",
                      effectivePath === f.path
                        ? "bg-accent text-foreground"
                        : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                    )}
                  >
                    <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{f.path}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>

      {/* Monaco Editor */}
      <div className="flex min-h-[540px] flex-col overflow-hidden rounded-md border border-border bg-background lg:col-span-7">
        <div className="flex items-center justify-between border-b border-border bg-card px-3 py-2 font-mono text-xs">
          <span className="truncate text-foreground">{effectivePath ?? "No file selected"}</span>
          <span className="text-muted-foreground">
            {fileContent
              ? `${fileContent.file.language} · ${fileContent.file.lineCount} lines`
              : "—"}
          </span>
        </div>
        <div className="flex-1">
          {contentLoading ? (
            <LoadingState label="Loading file content…" className="h-full border-0" />
          ) : !fileContent ? (
            <EmptyState
              title="Select a file"
              description="Choose an indexed file on the left to inspect its source code."
              className="h-full border-0"
            />
          ) : (
            <MonacoEditor
              height="520px"
              language={monacoLanguage(fileContent.file.language)}
              value={fileContent.file.content}
              theme="vs-dark"
              options={{
                readOnly: true,
                minimap: { enabled: false },
                fontSize: 12,
                scrollBeyondLastLine: false,
                wordWrap: "off",
              }}
              onMount={(editor) => {
                editorRef.current = editor;
                if (activeLine) {
                  editor.revealLineInCenter(activeLine);
                  editor.setPosition({ lineNumber: activeLine, column: 1 });
                }
              }}
            />
          )}
        </div>
      </div>

      {/* Symbol Outline */}
      <aside className="flex max-h-[600px] flex-col rounded-md border border-border bg-background lg:col-span-2">
        <div className="border-b border-border px-3 py-2 text-xs font-medium text-foreground">
          Symbols ({fileContent?.symbols.length ?? 0})
        </div>
        <div className="flex-1 overflow-y-auto p-1.5">
          {!fileContent || fileContent.symbols.length === 0 ? (
            <p className="p-2 text-[11px] text-muted-foreground">No extracted symbols.</p>
          ) : (
            <ul className="space-y-0.5">
              {fileContent.symbols.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveLine(s.startLine);
                      editorRef.current?.revealLineInCenter(s.startLine);
                      editorRef.current?.setPosition({ lineNumber: s.startLine, column: 1 });
                    }}
                    className="w-full rounded px-2 py-1 text-left font-mono text-[11px] hover:bg-accent"
                  >
                    <div className="truncate text-foreground">{s.name}</div>
                    <div className="text-[10px] text-muted-foreground">
                      {s.kind} · L{s.startLine}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>
    </div>
  );
}
