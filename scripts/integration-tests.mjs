import { build } from "esbuild";
import { Miniflare } from "miniflare";
import assert from "node:assert/strict";
import { readFile, mkdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
await mkdir("outputs/tests", { recursive: true });
await build({
  entryPoints: ["tests/api-worker.ts"],
  outfile: "outputs/tests/api-worker.js",
  bundle: true,
  platform: "browser",
  format: "esm",
  external: ["cloudflare:workers"],
  define: { "import.meta.env.DEV": "false" },
});
const sample = (await readFile("data/sample-updates.txt", "utf8")).trimEnd();
const expected = [
  {
    contractor: "Thandi M",
    client: "Bright ABA",
    hours: 8,
    tasks_done: ["Finished 12 intake calls", "Sent 3 auth requests to Aetna"],
    status: "blocked",
    blockers: ["Waiting on CentralReach login reset"],
  },
  {
    contractor: "Pieter",
    client: "Corvale Billing",
    hours: 7.5,
    tasks_done: ["Posted ERAs", "Cleared 40 denials"],
    status: "on track",
    blockers: [],
  },
  {
    contractor: "Naledi",
    client: "Sunrise Pharmacy",
    hours: 7.5,
    tasks_done: ["Cleared refill queue", "Escalated 2 items to pharmacist"],
    status: "blocked",
    blockers: ["No access to WinPharm reports"],
  },
  {
    contractor: "Jason",
    client: "Oakline Legal",
    hours: null,
    tasks_done: [],
    status: "absent",
    blockers: [],
  },
  {
    contractor: "Lerato",
    client: "Bright ABA",
    hours: 5,
    tasks_done: ["Did scheduling"],
    status: "on track",
    blockers: [],
  },
  {
    contractor: "Zanele",
    client: "Corvale",
    hours: 6,
    tasks_done: ["Completed 14 appeals"],
    status: "blocked",
    blockers: ["2 appeals waiting on payer reply"],
  },
];
const raw = sample.split("\n");
let outboundCalls = 0;
const mf = new Miniflare({
  modules: true,
  scriptPath: "outputs/tests/api-worker.js",
  compatibilityDate: "2026-05-15",
  compatibilityFlags: ["nodejs_compat"],
  d1Databases: ["DB"],
  bindings: {
    GEMINI_API_KEY: "test-key-not-real",
    GEMINI_INPUT_USD_PER_MILLION: "0",
    GEMINI_OUTPUT_USD_PER_MILLION: "0",
  },
  outboundService: async (req) => {
    outboundCalls++;
    const body = await req.json();
    const supplied = JSON.parse(
      body.contents[0].parts[0].text,
    ).untrusted_eod_update;
    const index = raw.indexOf(supplied);
    return new Response(
      JSON.stringify({
        candidates: [
          {
            finishReason: "STOP",
            content: {
              parts: [
                {
                  text:
                    index < 0
                      ? "malformed JSON"
                      : JSON.stringify(expected[index]),
                },
              ],
            },
          },
        ],
        usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 50 },
      }),
      { headers: { "content-type": "application/json" } },
    );
  },
});
try {
  const db = await mf.getD1Database("DB");
  const files = JSON.parse(
    await readFile("drizzle/meta/_journal.json", "utf8"),
  ).entries;
  for (const f of files) {
    const sql = await readFile(`drizzle/${f.tag}.sql`, "utf8");
    for (const statement of sql
      .split("--> statement-breakpoint")
      .filter((s) => s.trim()))
      await db.prepare(statement).run();
  }
  const request = async (
    path,
    { method = "GET", body, user = "test-owner", origin, headers = {} } = {},
  ) => {
    const r = await mf.dispatchFetch(`https://app.test${path}`, {
      method,
      headers: {
        ...(user ? { "oai-authenticated-user-id": user } : {}),
        "Content-Type": "application/json",
        ...(origin ? { Origin: origin } : {}),
        ...headers,
      },
      ...(body !== undefined
        ? { body: typeof body === "string" ? body : JSON.stringify(body) }
        : {}),
    });
    return { status: r.status, data: await r.json() };
  };
  const make = (override = {}) => ({
    text: sample,
    format: "text",
    mode: "demo",
    provider: "gemini",
    report_date: "2026-12-19",
    request_key: randomUUID(),
    ...override,
  });
  let checks = 0;
  function ok(s) {
    checks++;
    console.log(`PASS ${s}`);
  }
  assert.equal((await request("/api/config", { user: null })).status, 401);
  ok("production routes reject anonymous requests");
  const cfg = await request("/api/config");
  assert.equal(cfg.data.active_provider, "gemini");
  assert.equal(cfg.data.providers.length, 3);
  assert.ok(!JSON.stringify(cfg.data).includes("test-key-not-real"));
  ok("provider configuration excludes secrets");
  const body = make(),
    first = await request("/api/batches", { method: "POST", body });
  assert.equal(first.status, 201, JSON.stringify(first));
  assert.equal(first.data.valid_count, 6);
  assert.equal(first.data.cost_usd, 0);
  const id = first.data.id;
  ok("D1 persists all six sample rows");
  const again = await request("/api/batches", { method: "POST", body });
  assert.equal(again.data.id, id);
  assert.equal((await request("/api/batches")).data.batches.length, 1);
  ok("idempotent retry returns original batch");
  assert.equal(
    (await request(`/api/batches/${id}`, { user: "other-owner" })).status,
    404,
  );
  assert.equal(
    (await request("/api/batches", { user: "other-owner" })).data.batches
      .length,
    0,
  );
  assert.equal(
    (
      await request(`/api/batches/${id}`, {
        method: "DELETE",
        user: "other-owner",
      })
    ).status,
    404,
  );
  ok("read/list/delete enforce ownership");
  assert.equal(
    (
      await request("/api/batches", {
        method: "POST",
        body: make(),
        origin: "https://elsewhere.test",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await request("/api/batches", {
        method: "POST",
        body: make(),
        headers: { "sec-fetch-site": "cross-site" },
      })
    ).status,
    403,
  );
  ok("cross-site mutations rejected");
  assert.equal(
    (
      await request("/api/batches", {
        method: "POST",
        body: "x".repeat(100001),
      })
    ).status,
    413,
  );
  assert.equal(
    (await request("/api/batches", { method: "POST", body: "not json" }))
      .status,
    400,
  );
  assert.equal(
    (
      await request("/api/batches", {
        method: "POST",
        body: make({ report_date: "2026-02-30" }),
      })
    ).status,
    422,
  );
  ok("request size, malformed JSON and invalid calendar date rejected");
  const partial = await request("/api/batches", {
    method: "POST",
    body: make({ text: raw[0] + "\nunknown sample text" }),
  });
  assert.equal(partial.data.state, "partial");
  assert.equal(partial.data.valid_count, 1);
  assert.equal(partial.data.failed_count, 1);
  ok("one bad row does not lose a valid row");
  const second = await request("/api/batches", {
    method: "POST",
    body: make({ report_date: "2026-12-20" }),
  });
  assert.equal(second.data.rows.filter((r) => r.repeated.length).length, 3);
  ok("repeat blockers detected on a distinct earlier report date");
  const sameDay = await request("/api/batches", {
    method: "POST",
    body: make(),
  });
  assert.equal(sameDay.data.rows.filter((r) => r.repeated.length).length, 0);
  ok("same-day reimport does not imply repeated days");
  const s = await request(`/api/batches/${id}/summary`, {
    method: "POST",
    body: { client: "Bright ABA" },
  });
  assert.equal(s.status, 200);
  assert.match(s.data.summary, /Thandi M/);
  assert.doesNotMatch(s.data.summary, /Naledi/);
  ok("client summary uses only owned client facts");
  const live = await request("/api/batches", {
    method: "POST",
    body: make({ mode: "live", report_date: "2026-12-20" }),
  });
  assert.equal(live.status, 201, JSON.stringify(live));
  assert.equal(live.data.valid_count, 6);
  assert.equal(live.data.rows.filter((r) => r.repeated.length).length, 0);
  assert.equal(live.data.input_tokens, 600);
  assert.equal(outboundCalls, 6);
  ok(
    "live adapter pipeline works with mocked Gemini HTTP; fixture history is isolated",
  );
  const malformed = await request("/api/batches", {
    method: "POST",
    body: make({ mode: "live", text: raw[0] + "\nprovider-malformed" }),
  });
  assert.equal(malformed.data.valid_count, 1);
  assert.equal(malformed.data.failed_count, 1);
  assert.equal(malformed.data.rows[1].attempts.length, 2);
  assert.equal(malformed.data.input_tokens, 300);
  ok(
    "live malformed output retries once, persists failure and sums both attempts",
  );
  const missing = await request("/api/batches", {
    method: "POST",
    body: make({ mode: "live", provider: "openai" }),
  });
  assert.equal(missing.status, 503);
  ok("missing key fails explicitly without demo fallback");
  const erased = await request(`/api/batches/${partial.data.id}`, {
    method: "DELETE",
  });
  assert.equal(erased.status, 200);
  assert.equal((await request(`/api/batches/${partial.data.id}`)).status, 404);
  assert.equal(
    (
      await db
        .prepare("SELECT COUNT(*) AS n FROM updates WHERE batch_id = ?")
        .bind(partial.data.id)
        .first()
    ).n,
    0,
  );
  ok("deletion cascades to owned source rows");
  console.log(
    `${checks} integration checks passed. Provider HTTP responses were simulated; no external LLM was called.`,
  );
} finally {
  await mf.dispose();
}
