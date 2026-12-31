import * as fs from "fs";
import * as path from "path";

function findMonorepoRoot(startDir: string): string {
  let current = path.resolve(startDir);
  for (let i = 0; i < 8; i += 1) {
    if (fs.existsSync(path.join(current, "pnpm-workspace.yaml"))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return path.resolve(startDir);
}

/**
 * Zero-dependency loader for the root monorepo `.env` file.
 * Existing process.env values always take precedence over file entries.
 */
export function loadRootEnv(): string | null {
  const rootDir = findMonorepoRoot(__dirname);
  const candidates = [
    path.join(rootDir, ".env.local"),
    path.join(rootDir, ".env"),
  ];

  let loadedFrom: string | null = null;
  for (const filePath of candidates) {
    if (!fs.existsSync(filePath)) continue;
    const raw = fs.readFileSync(filePath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let value = trimmed.slice(eqIdx + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
    if (!loadedFrom) loadedFrom = filePath;
  }
  return loadedFrom;
}

export function getMonorepoRoot(): string {
  return findMonorepoRoot(__dirname);
}
