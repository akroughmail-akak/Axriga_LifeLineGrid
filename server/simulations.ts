import { pool } from "./db.js";
import { publishChange } from "./realtime.js";

export async function startCorridorSimulation(reset: boolean): Promise<number> {
  const client = await pool.connect();
  let startedAt: Date;
  try {
    await client.query("BEGIN");
    const current = await client.query<{ started_at: Date | null }>(
      "SELECT started_at FROM corridor_simulation WHERE singleton_id = 1 FOR UPDATE",
    );
    startedAt = !reset && current.rows[0]?.started_at
      ? current.rows[0].started_at
      : new Date();
    await client.query(
      `INSERT INTO corridor_simulation (singleton_id, started_at) VALUES (1, $1)
       ON CONFLICT (singleton_id) DO UPDATE SET started_at = EXCLUDED.started_at`,
      [startedAt],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  await publishChange("corridorSimulation");
  return startedAt.getTime();
}

export async function stopCorridorSimulation(): Promise<void> {
  await pool.query(
    `INSERT INTO corridor_simulation (singleton_id, started_at) VALUES (1, NULL)
     ON CONFLICT (singleton_id) DO UPDATE SET started_at = NULL`,
  );
  await publishChange("corridorSimulation");
}
