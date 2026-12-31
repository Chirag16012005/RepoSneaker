import { execFile } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

export interface ParsedGithubRepo {
  owner: string;
  repo: string;
  fullName: string;
  cloneUrl: string;
}

export function parseGithubUrl(rawUrl: string): ParsedGithubRepo {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Invalid repository URL");
  }
  if (parsed.protocol !== "https:" || parsed.hostname.toLowerCase() !== "github.com") {
    throw new Error("Only HTTPS github.com repository URLs are permitted");
  }
  const parts = parsed.pathname.replace(/\.git$/i, "").split("/").filter(Boolean);
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error("Repository URL must be in the form https://github.com/<owner>/<repo>");
  }
  const owner = parts[0];
  const repo = parts[1];
  if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) {
    throw new Error("Invalid GitHub owner or repository name");
  }
  return {
    owner,
    repo,
    fullName: `${owner}/${repo}`,
    cloneUrl: `https://github.com/${owner}/${repo}.git`,
  };
}

export function resolveSafeWorkspaceDir(workspaceRoot: string, repoId: string): string {
  if (!/^[0-9a-fA-F-]{8,64}$/.test(repoId)) {
    throw new Error("Invalid repository identifier for workspace path");
  }
  const absRoot = path.resolve(workspaceRoot);
  fs.mkdirSync(absRoot, { recursive: true });
  const target = path.resolve(absRoot, repoId);
  const rel = path.relative(absRoot, target);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error("Resolved workspace path escapes configured workspace root");
  }
  return target;
}

function buildGitAuthArgs(githubToken?: string): string[] {
  const baseArgs = [
    "-c",
    "core.hooksPath=/dev/null",
    "-c",
    "protocol.file.allow=never",
    "-c",
    "submodule.recurse=false",
  ];
  if (githubToken && githubToken.trim().length > 0) {
    const basic = Buffer.from(`x-access-token:${githubToken.trim()}`, "utf8").toString("base64");
    baseArgs.push("-c", `http.https://github.com/.extraheader=AUTHORIZATION: basic ${basic}`);
  }
  return baseArgs;
}

export async function runGit(
  cwd: string,
  args: string[],
  timeoutMs = 120_000,
  githubToken?: string,
): Promise<string> {
  const fullArgs = [...buildGitAuthArgs(githubToken), ...args];
  try {
    const { stdout } = await execFileAsync("git", fullArgs, {
      cwd,
      timeout: timeoutMs,
      maxBuffer: 32 * 1024 * 1024,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: "0",
      },
    });
    return stdout.trim();
  } catch (err: unknown) {
    // Redact any token header if an error includes command args
    const msg = err instanceof Error ? err.message : String(err);
    const sanitized = msg.replace(/AUTHORIZATION:\s*basic\s+[A-Za-z0-9+/=]+/gi, "AUTHORIZATION: [REDACTED]");
    throw new Error(`Git operation failed: ${sanitized}`);
  }
}

export interface CheckoutResult {
  workspaceDir: string;
  commitSha: string;
  branch: string;
}

export async function cloneOrFetchAndCheckout(params: {
  workspaceRoot: string;
  repositoryId: string;
  cloneUrl: string;
  branch?: string;
  commitSha?: string;
  githubToken?: string;
  timeoutMs?: number;
}): Promise<CheckoutResult> {
  const workspaceDir = resolveSafeWorkspaceDir(params.workspaceRoot, params.repositoryId);
  const gitDir = path.join(workspaceDir, ".git");
  const timeoutMs = params.timeoutMs ?? 120_000;

  if (!fs.existsSync(gitDir)) {
    fs.mkdirSync(workspaceDir, { recursive: true });
    await runGit(
      path.dirname(workspaceDir),
      ["clone", "--no-checkout", params.cloneUrl, workspaceDir],
      timeoutMs,
      params.githubToken,
    );
  } else {
    await runGit(workspaceDir, ["fetch", "--all", "--prune", "--tags"], timeoutMs, params.githubToken);
  }

  let resolvedBranch = params.branch;
  if (!resolvedBranch) {
    try {
      const symRef = await runGit(workspaceDir, ["symbolic-ref", "refs/remotes/origin/HEAD"], timeoutMs);
      resolvedBranch = symRef.replace(/^refs\/remotes\/origin\//, "");
    } catch {
      resolvedBranch = "main";
    }
  }

  const targetRef = params.commitSha ? params.commitSha : `origin/${resolvedBranch}`;
  try {
    await runGit(workspaceDir, ["checkout", "--force", "--detach", targetRef], timeoutMs);
  } catch {
    // Fallback if default branch was master instead of main
    if (!params.branch && !params.commitSha && resolvedBranch === "main") {
      resolvedBranch = "master";
      await runGit(workspaceDir, ["checkout", "--force", "--detach", "origin/master"], timeoutMs);
    } else {
      throw new Error(`Could not checkout target ref '${targetRef}'`);
    }
  }

  const actualSha = await runGit(workspaceDir, ["rev-parse", "HEAD"], timeoutMs);
  return {
    workspaceDir,
    commitSha: actualSha,
    branch: resolvedBranch,
  };
}

export interface DiffFileChange {
  path: string;
  status: "added" | "modified" | "deleted" | "renamed";
  additions: number;
  deletions: number;
  changedLineRanges: Array<{ start: number; end: number }>;
}

export async function computeGitDiffSummary(
  workspaceDir: string,
  baseRef: string,
  headRef: string,
): Promise<{
  baseCommitSha: string;
  headCommitSha: string;
  changedFiles: DiffFileChange[];
}> {
  if (!/^[A-Za-z0-9_./~^-]{1,120}$/.test(baseRef) || !/^[A-Za-z0-9_./~^-]{1,120}$/.test(headRef)) {
    throw new Error("Invalid Git ref format");
  }

  const resolveRef = async (ref: string): Promise<string> => {
    try {
      return await runGit(workspaceDir, ["rev-parse", ref]);
    } catch {
      return await runGit(workspaceDir, ["rev-parse", `origin/${ref}`]);
    }
  };

  const baseCommitSha = await resolveRef(baseRef);
  const headCommitSha = await resolveRef(headRef);
  const rawDiff = await runGit(workspaceDir, ["diff", "--unified=0", "--no-color", baseCommitSha, headCommitSha]);

  const changedFiles: DiffFileChange[] = [];
  let current: DiffFileChange | null = null;

  for (const line of rawDiff.split(/\r?\n/)) {
    if (line.startsWith("diff --git ")) {
      if (current) changedFiles.push(current);
      const match = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
      current = {
        path: match?.[2] ?? "",
        status: "modified",
        additions: 0,
        deletions: 0,
        changedLineRanges: [],
      };
      continue;
    }
    if (!current) continue;

    if (line.startsWith("new file mode")) {
      current.status = "added";
    } else if (line.startsWith("deleted file mode")) {
      current.status = "deleted";
    } else if (line.startsWith("rename from ")) {
      current.status = "renamed";
    } else if (line.startsWith("@@ ")) {
      const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (hunk) {
        const oldCount = Number(hunk[2] ?? "1");
        const newStart = Number(hunk[3] ?? "1");
        const newCount = Number(hunk[4] ?? "1");
        current.deletions += oldCount;
        current.additions += newCount;
        const start = Math.max(1, newStart);
        const end = Math.max(start, newStart + Math.max(1, newCount) - 1);
        current.changedLineRanges.push({ start, end });
      }
    }
  }
  if (current) changedFiles.push(current);

  return { baseCommitSha, headCommitSha, changedFiles };
}
