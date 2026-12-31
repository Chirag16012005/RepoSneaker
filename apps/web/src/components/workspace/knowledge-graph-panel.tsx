"use client";

import * as React from "react";
import cytoscape from "cytoscape";
import dagre from "cytoscape-dagre";
import { useQuery } from "@tanstack/react-query";
import { Code2, Crosshair, Maximize2, RefreshCw, Search, ZoomIn, ZoomOut } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { EmptyState } from "@/components/empty-state";
import { LoadingState } from "@/components/loading-state";
import { cn } from "@/lib/utils";

let dagreRegistered = false;
if (!dagreRegistered) {
  try {
    cytoscape.use(dagre);
    dagreRegistered = true;
  } catch {
    // ignore duplicate registration
  }
}

interface GraphNodeData {
  id: string;
  label: string;
  kind: string;
  filePath: string;
  language: string;
  startLine?: number;
  inDegree: number;
  outDegree: number;
}

interface GraphEdgeData {
  id: string;
  source: string;
  target: string;
  kind: string;
  status: string;
  reference: string;
  line: number | null;
}

interface GraphResponse {
  snapshotId: string;
  commitSha: string;
  totalNodes: number;
  totalEdges: number;
  truncated: boolean;
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
}

interface NodeDetailResponse {
  nodeId: string;
  filePath: string;
  language: string;
  startLine: number;
  endLine: number;
  symbol: {
    name?: string;
    qualifiedName?: string;
    kind?: string;
    signature?: string;
  } | null;
  sourcePreview: string;
  incoming: Array<{ from_node_id: string; from_label: string; from_file: string; edge_kind: string; status: string }>;
  outgoing: Array<{ to_node_id: string; to_label: string; to_file: string | null; edge_kind: string; status: string }>;
}

const NODE_COLORS: Record<string, string> = {
  file: "#3b82f6",
  function: "#10b981",
  method: "#14b8a6",
  class: "#f59e0b",
  struct: "#f97316",
  interface: "#a855f7",
  type: "#ec4899",
  namespace: "#6366f1",
  resolved: "#22c55e",
  ambiguous: "#eab308",
  unresolved: "#ef4444",
};

export function KnowledgeGraphPanel({
  repositoryId,
  snapshotId,
  highlightNodeIds = [],
  focusNodeId,
  onOpenFile,
}: {
  repositoryId: string;
  snapshotId?: string;
  highlightNodeIds?: string[];
  focusNodeId?: string | null;
  onOpenFile: (filePath: string, line?: number) => void;
}) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const cyRef = React.useRef<cytoscape.Core | null>(null);

  const [level, setLevel] = React.useState<"file" | "symbol">("symbol");
  const [layoutName, setLayoutName] = React.useState<"dagre" | "cose" | "breadthfirst" | "concentric" | "grid">("dagre");
  const [depth, setDepth] = React.useState(2);
  const [language, setLanguage] = React.useState("");
  const [edgeKind, setEdgeKind] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("");
  const [searchInput, setSearchInput] = React.useState("");
  const [searchTerm, setSearchTerm] = React.useState("");
  const [centerNodeId, setCenterNodeId] = React.useState<string | null>(focusNodeId ?? null);
  const [selectedNodeId, setSelectedNodeId] = React.useState<string | null>(focusNodeId ?? null);

  React.useEffect(() => {
    if (focusNodeId) {
      setCenterNodeId(focusNodeId);
      setSelectedNodeId(focusNodeId);
    }
  }, [focusNodeId]);

  const queryParams = React.useMemo(() => {
    const p = new URLSearchParams();
    p.set("level", level);
    p.set("depth", String(depth));
    p.set("limit", "250");
    if (snapshotId) p.set("snapshotId", snapshotId);
    if (language) p.set("language", language);
    if (edgeKind) p.set("edgeKind", edgeKind);
    if (statusFilter) p.set("status", statusFilter);
    if (centerNodeId) p.set("centerNodeId", centerNodeId);
    else if (searchTerm) p.set("search", searchTerm);
    return p.toString();
  }, [level, depth, snapshotId, language, edgeKind, statusFilter, centerNodeId, searchTerm]);

  const { data: graph, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["repo-graph", repositoryId, queryParams],
    queryFn: () => apiFetch<GraphResponse>(`/repositories/${repositoryId}/graph?${queryParams}`),
  });

  const { data: nodeDetail } = useQuery({
    queryKey: ["repo-node-detail", repositoryId, snapshotId, selectedNodeId],
    queryFn: () =>
      apiFetch<NodeDetailResponse>(
        `/repositories/${repositoryId}/nodes/${encodeURIComponent(selectedNodeId!)}${
          snapshotId ? `?snapshotId=${encodeURIComponent(snapshotId)}` : ""
        }`,
      ),
    enabled: Boolean(selectedNodeId),
  });

  React.useEffect(() => {
    if (!containerRef.current || !graph) return;

    const highlightSet = new Set(highlightNodeIds);
    const elements: cytoscape.ElementDefinition[] = [
      ...graph.nodes.map((n) => ({
        data: {
          id: n.id,
          label: n.label.length > 28 ? `${n.label.slice(0, 26)}…` : n.label,
          kind: n.kind,
          color: NODE_COLORS[n.kind] ?? "#64748b",
          highlighted: highlightSet.has(n.id) ? "yes" : "no",
        },
      })),
      ...graph.edges.map((e) => ({
        data: {
          id: e.id,
          source: e.source,
          target: e.target,
          label: e.kind,
          status: e.status,
        },
      })),
    ];

    if (cyRef.current) {
      cyRef.current.destroy();
    }

    const cy = cytoscape({
      container: containerRef.current,
      elements,
      style: [
        {
          selector: "node",
          style: {
            label: "data(label)",
            "background-color": "data(color)",
            color: "#e5e7eb",
            "font-size": "10px",
            "text-valign": "bottom",
            "text-margin-y": 5,
            width: 26,
            height: 26,
            "border-width": 1.5,
            "border-color": "#1f2937",
          },
        },
        {
          selector: 'node[kind = "file"]',
          style: { shape: "round-rectangle", width: 32, height: 22 },
        },
        {
          selector: 'node[kind = "class"], node[kind = "struct"], node[kind = "interface"]',
          style: { shape: "diamond", width: 28, height: 28 },
        },
        {
          selector: 'node[highlighted = "yes"]',
          style: {
            "border-width": 3,
            "border-color": "#f97316",
            width: 34,
            height: 34,
          },
        },
        {
          selector: "edge",
          style: {
            width: 1.5,
            "line-color": "#52525b",
            "target-arrow-color": "#52525b",
            "target-arrow-shape": "triangle",
            "curve-style": "bezier",
            label: "data(label)",
            "font-size": "8px",
            color: "#a1a1aa",
            "text-rotation": "autorotate",
          },
        },
        {
          selector: 'edge[status = "ambiguous"]',
          style: { "line-color": "#eab308", "target-arrow-color": "#eab308", "line-style": "dashed" },
        },
        {
          selector: 'edge[status = "unresolved"]',
          style: { "line-color": "#ef4444", "target-arrow-color": "#ef4444", "line-style": "dotted" },
        },
        {
          selector: ":selected",
          style: { "border-width": 3, "border-color": "#60a5fa" },
        },
      ],
      layout: { name: layoutName } as cytoscape.LayoutOptions,
    });

    cy.on("tap", "node", (evt) => {
      const id = evt.target.id();
      setSelectedNodeId(id);
    });

    cyRef.current = cy;
    return () => {
      cy.destroy();
      cyRef.current = null;
    };
  }, [graph, layoutName, highlightNodeIds]);

  return (
    <div className="flex h-full min-h-[600px] flex-col gap-3">
      {/* Controls Bar */}
      <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-background p-2 text-xs">
        <div className="flex rounded-md border border-border bg-card p-0.5">
          {(["file", "symbol"] as const).map((lvl) => (
            <button
              key={lvl}
              type="button"
              onClick={() => setLevel(lvl)}
              className={cn(
                "rounded px-2.5 py-1 capitalize transition-colors",
                level === lvl ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {lvl}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setCenterNodeId(null);
            setSearchTerm(searchInput.trim());
          }}
          className="relative flex items-center"
        >
          <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-muted-foreground" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search nodes…"
            className="h-7 w-40 rounded-md border border-border bg-card pl-7 pr-2 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
          />
        </form>

        <select
          value={language}
          onChange={(e) => setLanguage(e.target.value)}
          className="h-7 rounded-md border border-border bg-card px-2 text-xs text-foreground"
        >
          <option value="">All languages</option>
          <option value="cpp">C++</option>
          <option value="c">C</option>
          <option value="python">Python</option>
          <option value="typescript">TypeScript</option>
          <option value="tsx">TSX</option>
          <option value="javascript">JavaScript</option>
        </select>

        <select
          value={edgeKind}
          onChange={(e) => setEdgeKind(e.target.value)}
          className="h-7 rounded-md border border-border bg-card px-2 text-xs text-foreground"
        >
          <option value="">All edges</option>
          <option value="call">call</option>
          <option value="call_dependency">call_dependency</option>
          <option value="import">import</option>
          <option value="include">include</option>
          <option value="inherits">inherits</option>
          <option value="implements">implements</option>
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-7 rounded-md border border-border bg-card px-2 text-xs text-foreground"
        >
          <option value="">All statuses</option>
          <option value="resolved">resolved</option>
          <option value="ambiguous">ambiguous</option>
          <option value="unresolved">unresolved</option>
        </select>

        <select
          value={layoutName}
          onChange={(e) => setLayoutName(e.target.value as typeof layoutName)}
          className="h-7 rounded-md border border-border bg-card px-2 text-xs text-foreground"
        >
          <option value="dagre">Dagre (hierarchical)</option>
          <option value="cose">CoSE (force)</option>
          <option value="breadthfirst">Breadthfirst</option>
          <option value="concentric">Concentric</option>
          <option value="grid">Grid</option>
        </select>

        <label className="inline-flex items-center gap-1.5 text-muted-foreground">
          Depth
          <input
            type="number"
            min={1}
            max={5}
            value={depth}
            onChange={(e) => setDepth(Math.max(1, Math.min(5, Number(e.target.value) || 2)))}
            className="h-7 w-12 rounded-md border border-border bg-card px-1.5 text-center text-xs text-foreground"
          />
        </label>

        {centerNodeId ? (
          <button
            type="button"
            onClick={() => setCenterNodeId(null)}
            className="rounded-md border border-border bg-card px-2 py-1 text-xs text-foreground hover:bg-accent"
          >
            Reset focus
          </button>
        ) : null}

        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            onClick={() => cyRef.current?.zoom((cyRef.current.zoom() ?? 1) * 1.25)}
            title="Zoom in"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-card text-muted-foreground hover:text-foreground"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => cyRef.current?.zoom((cyRef.current.zoom() ?? 1) * 0.8)}
            title="Zoom out"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-card text-muted-foreground hover:text-foreground"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => cyRef.current?.fit(undefined, 30)}
            title="Fit to view"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-card text-muted-foreground hover:text-foreground"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void refetch()}
            title="Refresh graph"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-card text-muted-foreground hover:text-foreground"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Canvas + Inspector */}
      <div className="grid flex-1 grid-cols-1 gap-3 lg:grid-cols-12">
        <div className="relative flex min-h-[500px] flex-col overflow-hidden rounded-md border border-border bg-background lg:col-span-8">
          {isLoading ? (
            <LoadingState label="Loading dependency graph…" className="h-full border-0" />
          ) : isError ? (
            <EmptyState
              title="Failed to load dependency graph"
              description={error instanceof Error ? error.message : "Unknown error"}
              className="h-full border-0"
            />
          ) : !graph || graph.nodes.length === 0 ? (
            <EmptyState
              title="No matching graph nodes"
              description="Adjust filters or search terms to explore another subgraph of this repository."
              className="h-full border-0"
            />
          ) : (
            <>
              <div ref={containerRef} className="h-full w-full flex-1" />
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-card/80 px-3 py-1.5 font-mono text-[11px] text-muted-foreground">
                <span>
                  {graph.nodes.length} nodes · {graph.edges.length} edges
                  {graph.truncated ? ` (truncated from ${graph.totalNodes})` : ""}
                </span>
                <span>Green: resolved · Yellow dashed: ambiguous · Red dotted: unresolved</span>
              </div>
            </>
          )}
        </div>

        {/* Node Details Inspector */}
        <aside className="flex max-h-[560px] flex-col overflow-y-auto rounded-md border border-border bg-background p-3 text-xs lg:col-span-4">
          {!selectedNodeId ? (
            <EmptyState
              title="Select a node"
              description="Click any file, class, or function node in the graph to inspect callers, callees, and source code."
              className="h-full border-0"
            />
          ) : !nodeDetail ? (
            <LoadingState label="Loading node details…" className="border-0" />
          ) : (
            <div className="space-y-4">
              <div>
                <p className="font-mono text-xs font-semibold text-foreground break-all">
                  {nodeDetail.symbol?.qualifiedName ?? nodeDetail.filePath ?? nodeDetail.nodeId}
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {nodeDetail.symbol?.kind ?? "file"} · {nodeDetail.language}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setCenterNodeId(nodeDetail.nodeId)}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-[11px] text-foreground hover:bg-accent"
                  >
                    <Crosshair className="h-3 w-3" />
                    Expand neighbors
                  </button>
                  {nodeDetail.filePath ? (
                    <button
                      type="button"
                      onClick={() => onOpenFile(nodeDetail.filePath, nodeDetail.startLine)}
                      className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-[11px] text-foreground hover:bg-accent"
                    >
                      <Code2 className="h-3 w-3" />
                      Open source
                    </button>
                  ) : null}
                </div>
              </div>

              {nodeDetail.sourcePreview ? (
                <div>
                  <p className="mb-1 text-[11px] font-medium text-muted-foreground">
                    Source preview ({nodeDetail.filePath}:{nodeDetail.startLine}-{nodeDetail.endLine})
                  </p>
                  <pre className="max-h-44 overflow-auto rounded border border-border bg-card p-2 font-mono text-[11px] leading-relaxed text-foreground">
                    {nodeDetail.sourcePreview}
                  </pre>
                </div>
              ) : null}

              <div>
                <p className="mb-1 text-[11px] font-medium text-muted-foreground">
                  Incoming / Callers ({nodeDetail.incoming.length})
                </p>
                {nodeDetail.incoming.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground">None in this snapshot.</p>
                ) : (
                  <ul className="space-y-1">
                    {nodeDetail.incoming.slice(0, 15).map((e, i) => (
                      <li key={i}>
                        <button
                          type="button"
                          onClick={() => setSelectedNodeId(e.from_node_id)}
                          className="w-full rounded border border-border/60 bg-card px-2 py-1 text-left font-mono text-[11px] hover:bg-accent"
                        >
                          <span className="text-foreground">{e.from_label}</span>
                          <span className="ml-1.5 text-muted-foreground">
                            ({e.edge_kind}, {e.status})
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <p className="mb-1 text-[11px] font-medium text-muted-foreground">
                  Outgoing / Callees ({nodeDetail.outgoing.length})
                </p>
                {nodeDetail.outgoing.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground">None in this snapshot.</p>
                ) : (
                  <ul className="space-y-1">
                    {nodeDetail.outgoing.slice(0, 15).map((e, i) => (
                      <li key={i}>
                        <button
                          type="button"
                          onClick={() => setSelectedNodeId(e.to_node_id)}
                          className="w-full rounded border border-border/60 bg-card px-2 py-1 text-left font-mono text-[11px] hover:bg-accent"
                        >
                          <span className="text-foreground">{e.to_label}</span>
                          <span className="ml-1.5 text-muted-foreground">
                            ({e.edge_kind}, {e.status})
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
