import { z } from "zod";
import {
  owner,
  guardWrite,
  readJSON,
  reply,
  failure,
  db,
  runtime,
  readBatch,
  HttpError,
} from "@/lib/eod/server";
import { splitUpdates } from "@/lib/eod/ingest";
import { validDate, repeatedBlockers } from "@/lib/eod/domain";
import { extractRow } from "@/lib/eod/extract";
import { getProviderConfig, createCompletion } from "@/lib/eod/providers";
const input = z
  .object({
    text: z.string().min(1),
    format: z.enum(["text", "csv"]),
    report_date: z.string().refine(validDate),
    mode: z.enum(["demo", "live"]),
    provider: z.enum(["gemini", "openai", "claude"]),
    request_key: z.string().uuid(),
  })
  .strict();
export async function GET(req: Request) {
  try {
    const user = owner(req);
    const r = await db()
      .prepare(
        "SELECT id FROM batches WHERE owner = ? ORDER BY created_at DESC LIMIT 50",
      )
      .bind(user)
      .all<{ id: string }>();
    const batches = await Promise.all(
      r.results.map(async (b) => {
        const v = await readBatch(b.id, user);
        const { rows, ...summary } = v;
        return summary;
      }),
    );
    return reply({ batches });
  } catch (e) {
    return failure(e);
  }
}
export async function POST(req: Request) {
  try {
    const user = owner(req);
    guardWrite(req);
    const v = input.parse(await readJSON(req));
    let source: string[];
    try {
      source = splitUpdates(v.text, v.format);
    } catch (e) {
      throw new HttpError(422, (e as Error).message);
    }
    const prior = await db()
      .prepare("SELECT id FROM batches WHERE owner = ? AND request_key = ?")
      .bind(user, v.request_key)
      .first<{ id: string }>();
    if (prior) return reply(await readBatch(prior.id, user));
    const c = getProviderConfig(runtime(), v.provider);
    if (v.mode === "live" && !c.key)
      throw new HttpError(
        503,
        `${v.provider} is not configured. Set its server API key or choose Sample demo.`,
      );
    const id = crypto.randomUUID(),
      now = new Date().toISOString();
    const inserted = await db()
      .prepare(
        "INSERT OR IGNORE INTO batches (id,owner,request_key,report_date,created_at,mode,provider,model,state,row_count,input_rate,output_rate) SELECT ?,?,?,?,?,?,?,?,'processing',?,?,? WHERE ? = 'demo' OR (SELECT COUNT(*) FROM batches WHERE owner = ? AND mode = 'live' AND created_at > ?) < 10",
      )
      .bind(
        id,
        user,
        v.request_key,
        v.report_date,
        now,
        v.mode,
        v.mode === "demo" ? "fixture" : c.provider,
        v.mode === "demo" ? "six original samples" : c.model,
        source.length,
        c.inputRate,
        c.outputRate,
        v.mode,
        user,
        new Date(Date.now() - 86400000).toISOString(),
      )
      .run();
    if (!inserted.meta.changes) {
      const existing = await db()
        .prepare("SELECT id FROM batches WHERE owner = ? AND request_key = ?")
        .bind(user, v.request_key)
        .first<{ id: string }>();
      if (existing) return reply(await readBatch(existing.id, user));
      throw new HttpError(
        429,
        "Daily limit of ten live batches reached. Try again later.",
      );
    }
    const items = source.map((raw, position) => ({
      id: crypto.randomUUID(),
      raw,
      position,
    }));
    await db().batch(
      items.map((row) =>
        db()
          .prepare(
            "INSERT INTO updates (id,batch_id,position,raw,attempts,injection_warning,repeated,state) VALUES (?,?,?,?,'[]',0,'[]','pending')",
          )
          .bind(row.id, id, row.position, row.raw),
      ),
    );
    const history = await db()
      .prepare(
        "SELECT u.data FROM updates u JOIN batches b ON b.id = u.batch_id WHERE b.owner = ? AND b.mode = ? AND b.report_date < ? AND u.data IS NOT NULL ORDER BY b.report_date DESC LIMIT 1000",
      )
      .bind(user, v.mode, v.report_date)
      .all<{ data: string }>();
    const previous = history.results.map((r) => JSON.parse(r.data));
    const complete = v.mode === "live" ? createCompletion(c) : undefined;
    let next = 0;
    async function work() {
      while (next < items.length) {
        const item = items[next++];
        const r = await extractRow(item.raw, v.mode, complete);
        const repeated = r.data ? repeatedBlockers(r.data, previous) : [];
        await db()
          .prepare(
            "UPDATE updates SET data = ?,error = ?,attempts = ?,injection_warning = ?,reported_days = ?,repeated = ?,state = ? WHERE id = ? AND batch_id = ?",
          )
          .bind(
            r.data ? JSON.stringify(r.data) : null,
            r.error,
            JSON.stringify(r.attempts),
            r.injection_warning ? 1 : 0,
            r.reported_days,
            JSON.stringify(repeated),
            r.data ? "validated" : "failed",
            item.id,
            id,
          )
          .run();
      }
    }
    await Promise.all(
      Array.from({ length: Math.min(3, items.length) }, () => work()),
    );
    const counts: any = await db()
      .prepare(
        "SELECT SUM(CASE WHEN state = 'failed' THEN 1 ELSE 0 END) AS failed FROM updates WHERE batch_id = ?",
      )
      .bind(id)
      .first();
    await db()
      .prepare("UPDATE batches SET state = ? WHERE id = ? AND owner = ?")
      .bind(
        counts.failed === items.length
          ? "failed"
          : counts.failed
            ? "partial"
            : "completed",
        id,
        user,
      )
      .run();
    return reply(await readBatch(id, user), 201);
  } catch (e) {
    return failure(e);
  }
}
