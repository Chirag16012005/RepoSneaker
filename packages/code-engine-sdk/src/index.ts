import { execFile } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { promisify } from "util";
import type { EngineIndexResult, EngineParseResult } from "@reposneaker/shared-types";

const execFileAsync = promisify(execFile);

export interface EngineInfo {
  name: string;
  version: string;
  major: number;
  minor: number;
  patch: number;
  banner: string;
  mode: "napi" | "cli";
}

export interface ScanRepositoryOptions {
  exclusions?: string[];
  maxFileBytes?: number;
  maxFiles?: number;
  maxChunkChars?: number;
}

interface NativeBinding {
  getEngineInfo(): Omit<EngineInfo, "mode">;
  parseSource(source: string, filePath: string): EngineParseResult;
  indexRepository(rootPath: string, options?: ScanRepositoryOptions): Promise<EngineIndexResult>;
}

function findRepoRoot(): string {
  let current = __dirname;
  for (let i = 0; i < 8; i += 1) {
    if (fs.existsSync(path.join(current, "pnpm-workspace.yaml"))) {
      return current;
    }
    current = path.dirname(current);
  }
  return process.cwd();
}

function loadNativeBinding(): NativeBinding | null {
  const repoRoot = findRepoRoot();
  const candidates = [
    path.join(repoRoot, "services", "bindings", "node-addon", "build", "Release", "code_engine_napi.node"),
    path.join(repoRoot, "services", "bindings", "node-addon", "build", "Debug", "code_engine_napi.node"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        return require(candidate) as NativeBinding;
      } catch {
        return null;
      }
    }
  }
  return null;
}

function findCliBinary(): string | null {
  const repoRoot = findRepoRoot();
  const candidates =
    process.platform === "win32"
      ? [
          path.join(repoRoot, "services", "code-engine", "build", "vs2026", "Debug", "code_engine_cli.exe"),
          path.join(repoRoot, "services", "code-engine", "build", "vs2026", "Release", "code_engine_cli.exe"),
          path.join(repoRoot, "services", "code-engine", "build", "Debug", "code_engine_cli.exe"),
        ]
      : [
          path.join(repoRoot, "services", "code-engine", "build", "code_engine_cli"),
          path.join(repoRoot, "services", "code-engine", "build", "Release", "code_engine_cli"),
        ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function getCodeEngineStatus(): { available: boolean; mode: "napi" | "cli" | "unavailable"; banner?: string } {
  const native = loadNativeBinding();
  if (native) {
    const info = native.getEngineInfo();
    return { available: true, mode: "napi", banner: info.banner };
  }
  const cli = findCliBinary();
  if (cli) {
    return { available: true, mode: "cli", banner: "RepoSneaker Code Engine (CLI fallback)" };
  }
  return { available: false, mode: "unavailable" };
}

export async function indexRepositoryWithEngine(
  rootPath: string,
  options: ScanRepositoryOptions = {},
): Promise<{ result: EngineIndexResult; mode: "napi" | "cli" }> {
  const native = loadNativeBinding();
  if (native) {
    const result = await native.indexRepository(rootPath, options);
    return { result, mode: "napi" };
  }

  const cli = findCliBinary();
  if (!cli) {
    throw new Error(
      "Neither the C++ N-API addon (code_engine_napi.node) nor code_engine_cli is built.",
    );
  }

  const args = ["index", rootPath];
  for (const pattern of options.exclusions ?? []) {
    args.push("--exclude", pattern);
  }
  const { stdout } = await execFileAsync(cli, args, {
    maxBuffer: 128 * 1024 * 1024,
  });
  return {
    result: JSON.parse(stdout) as EngineIndexResult,
    mode: "cli",
  };
}
if (options.maxFiles !== undefined) {
  args.push("--max-files", String(options.maxFiles));
}

if (options.maxFileBytes !== undefined) {
  args.push("--max-file-bytes", String(options.maxFileBytes));
}

if (options.maxChunkChars !== undefined) {
  args.push("--max-chunk-chars", String(options.maxChunkChars));
}

export function parseSourceWithEngine(source: string, filePath: string): EngineParseResult {
  const native = loadNativeBinding();
  if (!native) {
    throw new Error("Native N-API addon code_engine_napi.node is required for in-memory parseSource");
  }
  return native.parseSource(source, filePath);
}
