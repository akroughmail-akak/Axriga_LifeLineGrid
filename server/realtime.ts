import type { Response } from "express";
import type { PoolClient } from "pg";
import { pool } from "./db.js";

const clients = new Set<Response>();
let listener: PoolClient | undefined;

export async function startRealtimeListener(): Promise<void> {
  listener = await pool.connect();
  await listener.query("LISTEN lifelink_updates");
  listener.on("notification", notification => {
    if (!notification.payload) return;
    for (const response of clients) response.write(`event: change\ndata: ${notification.payload}\n\n`);
  });
  listener.on("error", error => {
    console.error("PostgreSQL realtime listener error:", error);
  });
}

export function attachRealtimeClient(response: Response): void {
  response.status(200);
  response.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  response.flushHeaders();
  response.write("retry: 3000\n\n");
  response.write('event: change\ndata: {"collection":"initial"}\n\n');
  clients.add(response);

  const keepAlive = setInterval(() => response.write(": keep-alive\n\n"), 20_000);
  response.on("close", () => {
    clearInterval(keepAlive);
    clients.delete(response);
  });
}

export async function publishChange(collection: string): Promise<void> {
  await pool.query("SELECT pg_notify('lifelink_updates', $1)", [changePayload(collection)]);
}

export async function queueChange(client: PoolClient, collection: string): Promise<void> {
  await client.query("SELECT pg_notify('lifelink_updates', $1)", [changePayload(collection)]);
}

function changePayload(collection: string): string {
  return JSON.stringify({ collection, changedAt: new Date().toISOString() });
}

export async function stopRealtimeListener(): Promise<void> {
  if (!listener) return;
  await listener.query("UNLISTEN lifelink_updates");
  listener.release();
  listener = undefined;
}
