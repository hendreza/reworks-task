import { env } from "cloudflare:workers";
import { z } from "zod";
import { getProviderConfig, type ProviderName } from "./providers";
import { usageTotal } from "./extract";
import type { Batch, StoredRow } from "./types";
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function db() {
  if (!env.DB) throw new HttpError(503, "Database is not configured");
  return env.DB;
}
export function runtime() {
  return env as unknown as Record<string, string | undefined>;
}
export function owner(req: Request) {
  const id = req.headers.get("oai-authenticated-user-id");
  if (
    !id &&
    import.meta.env.DEV &&
    ["terminal.local", "localhost", "127.0.0.1"].includes(
      new URL(req.url).hostname,
    )
  )
    return "local-preview";
  if (!id)
    throw new HttpError(
      401,
      "Sign in with ChatGPT to access your saved digests",
    );
  return id;
}
export function guardWrite(req: Request) {
  if (req.headers.get("sec-fetch-site") === "cross-site")
    throw new HttpError(403, "Cross-site requests are not allowed");
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin)
    throw new HttpError(403, "Origin does not match this application");
  if (
    !req.headers
      .get("content-type")
      ?.toLowerCase()
      .startsWith("application/json")
  )
    throw new HttpError(415, "Send application/json");
}
export async function readJSON(req: Request) {
  const reader = req.body?.getReader();
  if (!reader) throw new HttpError(400, "Request body is missing");
  let size = 0;
  const parts: Uint8Array[] = [];
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 100_000) {
      await reader.cancel();
      throw new HttpError(413, "Batch request exceeds 100 KB");
    }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let offset = 0;
  for (const p of parts) {
    all.set(p, offset);
    offset += p.length;
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(all));
  } catch {
    throw new HttpError(400, "Request must contain valid UTF-8 JSON");
  }
}
export function reply(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
export function failure(e: unknown) {
  if (e instanceof HttpError) return reply({ error: e.message }, e.status);
  if (e instanceof z.ZodError)
    return reply({ error: "Request fields are invalid" }, 422);
  return reply(
    { error: "The operation could not be completed. Refresh and try again." },
    500,
  );
}
export function config() {
  const e = runtime();
  const active = getProviderConfig(e);
  return {
    active_provider: active.provider,
    providers: (["gemini", "openai", "claude"] as ProviderName[]).map((id) => {
      const p = getProviderConfig(e, id);
      return {
        id,
        label: { gemini: "Gemini", openai: "OpenAI", claude: "Claude" }[id],
        model: p.model,
        configured: Boolean(p.key),
      };
    }),
    limits: { rows: 50, characters: 2000 },
  };
}
function rowFromDB(r: any): StoredRow {
  return {
    id: r.id,
    position: r.position,
    raw: r.raw,
    data: r.data ? JSON.parse(r.data) : null,
    error: r.error,
    attempts: JSON.parse(r.attempts),
    injection_warning: Boolean(r.injection_warning),
    reported_days: r.reported_days,
    repeated: JSON.parse(r.repeated),
    state: r.state,
  };
}
export async function readBatch(id: string, user: string): Promise<Batch> {
  const b: any = await db()
    .prepare("SELECT * FROM batches WHERE id = ? AND owner = ?")
    .bind(id, user)
    .first();
  if (!b) throw new HttpError(404, "Batch not found");
  const result = await db()
    .prepare("SELECT * FROM updates WHERE batch_id = ? ORDER BY position")
    .bind(id)
    .all();
  const rows = result.results.map(rowFromDB);
  const state =
    b.state === "processing" &&
    Date.now() - Date.parse(b.created_at) > 15 * 60_000
      ? "interrupted"
      : b.state;
  return {
    id: b.id,
    report_date: b.report_date,
    created_at: b.created_at,
    mode: b.mode,
    provider: b.provider,
    model: b.model,
    state,
    row_count: b.row_count,
    valid_count: rows.filter((r) => r.state === "validated").length,
    failed_count: rows.filter((r) => r.state === "failed").length,
    ...usageTotal(
      rows.flatMap((r) => r.attempts),
      b.mode,
      b.input_rate,
      b.output_rate,
    ),
    rows,
  };
}
