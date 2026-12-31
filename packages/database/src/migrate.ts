import * as fs from "fs";
import * as path from "path";
import type { Pool } from "pg";
import { createPool } from "./client";

export async function runMigrations(pool: Pool): Promise<string[]> {
  const migrationsDir = path.resolve(__dirname, "..", "migrations");
  if (!fs.existsSync(migrationsDir)) {
    return [];
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const client = await pool.connect();
  const applied: string[] = [];
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const existingRes = await client.query<{ name: string }>("SELECT name FROM schema_migrations");
    const existing = new Set(existingRes.rows.map((r) => r.name));

    for (const file of files) {
      if (existing.has(file)) {
        continue;
      }
      const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
        await client.query("COMMIT");
        applied.push(file);
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      }
    }
  } finally {
    client.release();
  }

  return applied;
}

if (require.main === module) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is required to run migrations");
    process.exit(1);
  }
  const pool = createPool(url);
  runMigrations(pool)
    .then((applied) => {
      console.log(applied.length ? `Applied migrations: ${applied.join(", ")}` : "No pending migrations");
      return pool.end();
    })
    .catch((err) => {
      console.error("Migration failed:", err);
      void pool.end().finally(() => process.exit(1));
    });
}
