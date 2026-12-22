export type RepositoryStatus = "demo_preview" | "not_indexed";

export interface DemoFileEntry {
  path: string;
  language: string;
  summary: string;
}

export interface DemoRepository {
  id: string;
  fullName: string;
  description: string;
  primaryLanguage: "C++" | "TypeScript" | "Python" | "JavaScript";
  defaultBranch: string;
  status: RepositoryStatus;
  isDemo: true;
  sampleFiles: DemoFileEntry[];
}

/**
 * Explicitly labelled static preview records for Phase 0 UI layout only.
 * No GitHub repository is connected, cloned, or indexed in Phase 0.
 */
export const DEMO_REPOSITORIES: DemoRepository[] = [
  {
    id: "demo-code-engine",
    fullName: "example/code-engine-preview",
    description:
      "Layout preview demonstrating how a C++20 Tree-sitter engine repository will appear once ingestion is implemented.",
    primaryLanguage: "C++",
    defaultBranch: "main",
    status: "demo_preview",
    isDemo: true,
    sampleFiles: [
      {
        path: "include/code_engine/engine.hpp",
        language: "cpp",
        summary: "Public engine metadata header (preview entry).",
      },
      {
        path: "src/engine.cpp",
        language: "cpp",
        summary: "Core library implementation placeholder (preview entry).",
      },
      {
        path: "CMakeLists.txt",
        language: "cmake",
        summary: "Build target configuration (preview entry).",
      },
    ],
  },
  {
    id: "demo-api-service",
    fullName: "example/platform-api-preview",
    description:
      "Layout preview for a TypeScript backend repository showing planned workspace panels and citation views.",
    primaryLanguage: "TypeScript",
    defaultBranch: "main",
    status: "demo_preview",
    isDemo: true,
    sampleFiles: [
      {
        path: "src/main.ts",
        language: "typescript",
        summary: "Application bootstrap entry point (preview entry).",
      },
      {
        path: "src/health/health.controller.ts",
        language: "typescript",
        summary: "Health endpoint controller (preview entry).",
      },
    ],
  },
];

export function findDemoRepository(id: string): DemoRepository | undefined {
  return DEMO_REPOSITORIES.find((repo) => repo.id === id);
}
