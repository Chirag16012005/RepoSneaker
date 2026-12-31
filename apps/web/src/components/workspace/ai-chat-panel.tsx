"use client";

import * as React from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Loader2,
  MessageSquare,
  Network,
  Plus,
  RotateCcw,
  Send,
  Square,
} from "lucide-react";
import type {
  ChatMessageDto,
  CitationDto,
  InvestigationStepDto,
} from "@reposneaker/shared-types";
import { apiFetch, streamSsePost } from "@/lib/api";
import { cn } from "@/lib/utils";

interface ConversationSummary {
  id: string;
  title: string;
  updatedAt: string;
}

interface PendingTurn {
  requestId: string;
  question: string;
  steps: InvestigationStepDto[];
  answer: string;
}

const SUGGESTED_QUESTIONS = [
  "Explain the entire repository architecture",
  "How does a request travel through the codebase?",
  "Where are the main entry points defined?",
  "Which modules have the most dependencies?",
];

function extractAnswerText(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    if (typeof obj.answer === "string") return obj.answer;
    if (typeof obj.content === "string") return obj.content;
    if (typeof obj.text === "string") return obj.text;
  }
  return "";
}

function CodeBlock({
  className,
  children,
}: {
  className?: string;
  children?: React.ReactNode;
}) {
  const [copied, setCopied] = React.useState(false);
  const codeText = String(children ?? "").replace(/\n$/, "");

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(codeText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <div className="group relative my-2 overflow-hidden rounded-md border border-border bg-background">
      <button
        type="button"
        onClick={() => void handleCopy()}
        aria-label="Copy code"
        className="absolute right-2 top-2 inline-flex h-6 items-center gap-1 rounded border border-border bg-card px-2 text-[10px] text-muted-foreground opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100"
      >
        {copied ? <Check className="h-3 w-3 text-success" /> : <Copy className="h-3 w-3" />}
        {copied ? "Copied" : "Copy"}
      </button>
      <pre className="overflow-x-auto p-3 font-mono text-[11px] leading-relaxed text-foreground">
        <code className={className}>{codeText}</code>
      </pre>
    </div>
  );
}

function MarkdownAnswer({ content }: { content: string }) {
  return (
    <div className="prose prose-invert max-w-none text-xs leading-relaxed prose-headings:mb-2 prose-headings:mt-3 prose-headings:text-sm prose-headings:font-semibold prose-p:my-1.5 prose-ul:my-1.5 prose-ol:my-1.5 prose-li:my-0.5 prose-code:rounded prose-code:bg-background prose-code:px-1 prose-code:py-0.5 prose-code:font-mono prose-code:text-[11px] prose-table:text-[11px]">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre({ children }) {
            return <>{children}</>;
          },
          code({ className, children, ...props }) {
            const isBlock = Boolean(className) || String(children ?? "").includes("\n");
            if (isBlock) {
              return <CodeBlock className={className}>{children}</CodeBlock>;
            }
            return (
              <code className="font-mono text-[11px]" {...props}>
                {children}
              </code>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

export function AiChatPanel({
  repositoryId,
  snapshotId,
  onOpenFile,
  onFocusGraphNode,
}: {
  repositoryId: string;
  snapshotId?: string;
  onOpenFile: (filePath: string, line?: number) => void;
  onFocusGraphNode: (nodeId: string) => void;
}) {
  const queryClient = useQueryClient();
  const [activeConvId, setActiveConvId] = React.useState<string | null>(null);
  const [question, setQuestion] = React.useState("");
  const [lastQuestion, setLastQuestion] = React.useState<string | null>(null);
  const [streaming, setStreaming] = React.useState(false);
  const [streamError, setStreamError] = React.useState<string | null>(null);
  const [pendingTurn, setPendingTurn] = React.useState<PendingTurn | null>(null);

  const inFlightRef = React.useRef(false);
  const abortRef = React.useRef<AbortController | null>(null);
  const endRef = React.useRef<HTMLDivElement | null>(null);

  const { data: conversations = [] } = useQuery({
    queryKey: ["repo-conversations", repositoryId],
    queryFn: () => apiFetch<ConversationSummary[]>(`/repositories/${repositoryId}/conversations`),
  });

  const { data: activeConvData } = useQuery({
    queryKey: ["repo-conversation", repositoryId, activeConvId],
    queryFn: () =>
      apiFetch<{ conversation: ConversationSummary; messages: ChatMessageDto[] }>(
        `/repositories/${repositoryId}/conversations/${activeConvId}`,
      ),
    enabled: Boolean(activeConvId),
  });

  const messages = activeConvData?.messages ?? [];

  React.useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, pendingTurn?.answer, pendingTurn?.steps.length, streaming]);

  React.useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const stopGeneration = () => {
    abortRef.current?.abort();
    abortRef.current = null;
  };

  const sendQuestion = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || inFlightRef.current) return;

    const requestId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

    inFlightRef.current = true;
    setQuestion("");
    setLastQuestion(trimmed);
    setStreamError(null);
    setStreaming(true);
    setPendingTurn({ requestId, question: trimmed, steps: [], answer: "" });

    const controller = new AbortController();
    abortRef.current = controller;

    // Track the conversation ID locally and only update activeConvId AFTER
    // the stream finishes so React Query does not refetch and duplicate the
    // optimistic user message while streaming.
    let resolvedConvId = activeConvId;

    try {
      await streamSsePost(
        `/repositories/${repositoryId}/chat/stream`,
        {
          question: trimmed,
          requestId,
          ...(activeConvId ? { conversationId: activeConvId } : {}),
          ...(snapshotId ? { snapshotId } : {}),
        },
        (evt) => {
          if (evt.event === "meta") {
            const meta = evt.data as { conversationId?: string };
            if (meta.conversationId) {
              resolvedConvId = meta.conversationId;
            }
          } else if (evt.event === "step") {
            const step = evt.data as InvestigationStepDto;
            setPendingTurn((prev) =>
              prev && prev.requestId === requestId
                ? { ...prev, steps: [...prev.steps, step] }
                : prev,
            );
          } else if (evt.event === "token") {
            const tok = extractAnswerText(evt.data);
            if (tok) {
              setPendingTurn((prev) =>
                prev && prev.requestId === requestId
                  ? { ...prev, answer: prev.answer + tok }
                  : prev,
              );
            }
          } else if (evt.event === "done") {
            const donePayload = evt.data as { conversationId?: string; answer?: string };
            if (donePayload.conversationId) {
              resolvedConvId = donePayload.conversationId;
            }
          } else if (evt.event === "error") {
            const errData = evt.data as { message?: string };
            setStreamError(errData.message ?? "Investigation failed");
          }
        },
        controller.signal,
      );

      await queryClient.invalidateQueries({ queryKey: ["repo-conversations", repositoryId] });
      if (resolvedConvId) {
        setActiveConvId(resolvedConvId);
        await queryClient.refetchQueries({
          queryKey: ["repo-conversation", repositoryId, resolvedConvId],
        });
      }
      setPendingTurn(null);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setStreamError("Generation stopped.");
      } else {
        setStreamError(err instanceof Error ? err.message : "Failed to stream investigation");
      }
      setPendingTurn(null);
    } finally {
      inFlightRef.current = false;
      abortRef.current = null;
      setStreaming(false);
    }
  };

  return (
    <div className="grid min-h-[580px] grid-cols-1 gap-3 lg:grid-cols-12">
      {/* Conversation History */}
      <aside className="flex max-h-[600px] flex-col rounded-md border border-border bg-background lg:col-span-3">
        <div className="flex items-center justify-between border-b border-border p-2.5">
          <span className="text-xs font-medium text-foreground">Conversations</span>
          <button
            type="button"
            disabled={streaming}
            onClick={() => {
              setActiveConvId(null);
              setPendingTurn(null);
              setStreamError(null);
            }}
            className="inline-flex h-6 items-center gap-1 rounded border border-border bg-card px-2 text-[11px] text-foreground hover:bg-accent disabled:opacity-50"
          >
            <Plus className="h-3 w-3" />
            New
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-1.5">
          {conversations.length === 0 ? (
            <p className="p-2 text-[11px] text-muted-foreground">No conversations yet.</p>
          ) : (
            <ul className="space-y-1">
              {conversations.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    disabled={streaming}
                    onClick={() => {
                      setActiveConvId(c.id);
                      setPendingTurn(null);
                      setStreamError(null);
                    }}
                    className={cn(
                      "flex w-full items-center gap-1.5 rounded px-2.5 py-2 text-left text-xs transition-colors",
                      activeConvId === c.id
                        ? "bg-accent text-foreground"
                        : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                    )}
                  >
                    <MessageSquare className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{c.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>

      {/* Main Chat Panel */}
      <div className="flex max-h-[600px] flex-col rounded-md border border-border bg-background lg:col-span-9">
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {messages.length === 0 && !pendingTurn ? (
            <div className="space-y-4 py-8 text-center">
              <p className="text-sm font-medium text-foreground">
                Ask a question grounded in this repository
              </p>
              <p className="mx-auto max-w-md text-xs text-muted-foreground">
                The LangGraph agent dynamically plans retrieval across symbol lookup, lexical search,
                semantic vectors, and dependency graphs, citing exact source lines.
              </p>
              <div className="mx-auto grid max-w-xl grid-cols-1 gap-2 sm:grid-cols-2">
                {SUGGESTED_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void sendQuestion(q)}
                    className="rounded-md border border-border bg-card px-3 py-2 text-left text-xs text-foreground transition-colors hover:bg-accent"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={cn(
                "rounded-lg border p-3.5 text-xs leading-relaxed",
                msg.role === "user"
                  ? "ml-auto max-w-2xl border-primary/30 bg-primary/10 text-foreground"
                  : "border-border bg-card text-foreground",
              )}
            >
              {msg.insufficientEvidence ? (
                <div className="mb-2 inline-flex items-center gap-1.5 rounded border border-warning/40 bg-warning/10 px-2 py-0.5 text-[11px] text-warning">
                  <AlertTriangle className="h-3 w-3" />
                  Insufficient evidence in indexed snapshot
                </div>
              ) : null}

              {msg.role === "assistant" ? (
                <MarkdownAnswer content={extractAnswerText(msg.content)} />
              ) : (
                <p className="whitespace-pre-wrap">{msg.content}</p>
              )}

              {msg.citations && msg.citations.length > 0 ? (
                <div className="mt-3 border-t border-border pt-2.5">
                  <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Verified Citations
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {(msg.citations as CitationDto[]).map((cit, idx) => (
                      <button
                        key={`${cit.filePath}-${cit.startLine}-${idx}`}
                        type="button"
                        onClick={() => onOpenFile(cit.filePath, cit.startLine)}
                        className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 font-mono text-[10px] text-foreground hover:border-primary hover:text-primary"
                      >
                        <Code2 className="h-3 w-3" />
                        {cit.filePath}:{cit.startLine}-{cit.endLine}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {msg.graphNodeIds && msg.graphNodeIds.length > 0 ? (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] text-muted-foreground">Graph:</span>
                  {msg.graphNodeIds.slice(0, 5).map((nid) => (
                    <button
                      key={nid}
                      type="button"
                      onClick={() => onFocusGraphNode(nid)}
                      className="inline-flex items-center gap-1 rounded border border-border/70 bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground hover:text-foreground"
                    >
                      <Network className="h-2.5 w-2.5" />
                      {nid.split(":").slice(-1)[0]}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ))}

          {pendingTurn ? (
            <>
              <div className="ml-auto max-w-2xl rounded-lg border border-primary/30 bg-primary/10 p-3.5 text-xs text-foreground">
                <p className="whitespace-pre-wrap">{pendingTurn.question}</p>
              </div>
              <div className="space-y-2 rounded-lg border border-border bg-card p-3.5 text-xs">
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                  <span>Investigating repository…</span>
                </div>
                {pendingTurn.steps.length > 0 ? (
                  <ul className="space-y-1 border-l border-border pl-3 font-mono text-[11px] text-muted-foreground">
                    {pendingTurn.steps.map((s, i) => (
                      <li key={`${s.step}-${i}`}>
                        <span className="text-foreground">{s.step}</span>: {s.summary}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {pendingTurn.answer ? <MarkdownAnswer content={pendingTurn.answer} /> : null}
              </div>
            </>
          ) : null}

          {streamError ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
              <span>{streamError}</span>
              {lastQuestion ? (
                <button
                  type="button"
                  onClick={() => void sendQuestion(lastQuestion)}
                  className="inline-flex items-center gap-1 rounded border border-danger/40 bg-background px-2 py-0.5 text-[11px] text-foreground hover:bg-accent"
                >
                  <RotateCcw className="h-3 w-3" />
                  Retry
                </button>
              ) : null}
            </div>
          ) : null}

          <div ref={endRef} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendQuestion(question);
          }}
          className="flex items-center gap-2 border-t border-border p-3"
        >
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask how a feature works, where a symbol is defined, or what calls it…"
            disabled={streaming}
            className="h-9 flex-1 rounded-md border border-border bg-card px-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
          {streaming ? (
            <button
              type="button"
              onClick={stopGeneration}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-accent"
            >
              <Square className="h-3.5 w-3.5" />
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!question.trim()}
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              Ask
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
