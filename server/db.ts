import "dotenv/config";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { Pool } from "pg";

const localDatabaseUrl = "postgresql://lifelink:lifelink-local-dev@127.0.0.1:5432/lifelink_grid";

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL ?? localDatabaseUrl,
});

pool.on("error", error => {
  console.error("Unexpected PostgreSQL pool error:", error);
});

const migrationDirectory = path.resolve(process.cwd(), "server", "migrations");

export async function runMigrations(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  const files = (await readdir(migrationDirectory))
    .filter(file => file.endsWith(".sql"))
    .sort();

  for (const file of files) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [file]);
      const applied = await client.query("SELECT 1 FROM schema_migrations WHERE name = $1", [file]);
      if (applied.rowCount) {
        await client.query("COMMIT");
        continue;
      }

      const migration = await readFile(path.join(migrationDirectory, file), "utf8");
      await client.query(migration);
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw new Error(`Database migration ${file} failed.`, { cause: error });
    } finally {
      client.release();
    }
  }
}
