import Link from "next/link";
import {
  ArrowRight,
  Cpu,
  GitCompareArrows,
  Layers,
  ShieldCheck,
  TerminalSquare,
} from "lucide-react";
import { ApiHealthIndicator } from "@/components/api-health-indicator";
import { ThemeToggle } from "@/components/theme-toggle";

const PILLARS = [
  {
    icon: Cpu,
    title: "C++20 Tree-sitter Engine",
    description:
      "Platform-independent static library for AST-based chunking, symbol extraction, and cross-file reference analysis.",
  },
  {
    icon: Layers,
    title: "Hybrid Retrieval Pipeline",
    description:
      "Planned combination of vector similarity, PostgreSQL Full Text Search, symbol lookup, graph expansion, and RRF reranking.",
  },
  {
    icon: GitCompareArrows,
    title: "Commit-Scoped Change Impact",
    description:
      "Trace Git diffs through resolved, ambiguous, and unresolved dependency edges to assess blast radius accurately.",
  },
  {
    icon: ShieldCheck,
    title: "Verifiable Citations",
    description:
      "Every repository query will be scoped to an authorized repository and commit SHA with exact source locations.",
  },
];

export default function LandingPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <span className="flex h-7 w-7 items-center justify-center rounded-md border border-border bg-muted text-primary">
              <TerminalSquare className="h-4 w-4" />
            </span>
            <span>RepoSneaker</span>
          </Link>

          <nav className="hidden items-center gap-5 text-sm text-muted-foreground sm:flex">
            <Link href="/dashboard" className="hover:text-foreground">
              Dashboard
            </Link>
            <Link href="/repositories" className="hover:text-foreground">
              Repositories
            </Link>
            <Link href="/settings" className="hover:text-foreground">
              Settings
            </Link>
          </nav>

          <div className="flex items-center gap-2">
            <ApiHealthIndicator compact />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-14 sm:px-6 lg:py-20">
        <section className="max-w-3xl">
          <p className="inline-flex items-center rounded-md border border-border bg-card px-2.5 py-1 font-mono text-xs text-muted-foreground">
            Phase 0 · Architecture Foundation
          </p>
          <h1 className="mt-5 text-3xl font-semibold tracking-tight text-foreground sm:text-5xl">
            Understand unfamiliar codebases with structural precision.
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground">
            RepoSneaker is a codebase intelligence and change-impact analysis platform powered by a
            custom C++20 Tree-sitter engine, PostgreSQL hybrid search, and multi-step investigation
            workflows. Not a generic repository chatbot.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href="/dashboard"
              className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
            >
              Open Dashboard
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/repositories"
              className="inline-flex h-10 items-center gap-2 rounded-md border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:bg-accent"
            >
              Explore Workspace Layout
            </Link>
          </div>
        </section>

        <section className="mt-16 border-t border-border pt-12">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            Core Architecture Direction
          </h2>
          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {PILLARS.map(({ icon: Icon, title, description }) => (
              <div key={title} className="rounded-lg border border-border bg-card p-5">
                <div className="flex h-9 w-9 items-center justify-center rounded-md border border-border bg-muted text-foreground">
                  <Icon className="h-4 w-4" />
                </div>
                <h3 className="mt-4 text-sm font-semibold text-foreground">{title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                  {description}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-12">
          <ApiHealthIndicator />
        </section>
      </main>

      <footer className="border-t border-border py-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 text-xs text-muted-foreground sm:px-6">
          <span>RepoSneaker — Phase 0 Monorepo Foundation</span>
          <span className="font-mono">Next.js · NestJS · C++20 · FastAPI · PostgreSQL</span>
        </div>
      </footer>
    </div>
  );
}
