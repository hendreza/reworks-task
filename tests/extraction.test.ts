import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { extractRow, usageTotal } from "../lib/eod/extract";
import { SAMPLE_ROWS, SAMPLE_RESULTS } from "../lib/eod/samples";
import {
  validateExtraction,
  repeatedBlockers,
  clientSummary,
  validDate,
  hasInjection,
} from "../lib/eod/domain";
import { splitUpdates, parseCSV } from "../lib/eod/ingest";
import {
  createCompletion,
  getProviderConfig,
  ProviderError,
  SYSTEM_PROMPT,
  type ProviderName,
  type Completion,
} from "../lib/eod/providers";
const result = (data: unknown): Completion => ({
  text: JSON.stringify(data),
  inputTokens: 100,
  outputTokens: 50,
  refused: false,
});
test("the original six sample lines are preserved byte for byte", () => {
  assert.deepEqual(
    readFileSync("data/sample-updates.txt", "utf8").trimEnd().split("\n"),
    SAMPLE_ROWS,
  );
});
test("sample workflow: 6 contractors, 4 clients, 34 known hours, 3 blocked, 1 absent", async () => {
  const r = await Promise.all(SAMPLE_ROWS.map((s) => extractRow(s, "demo")));
  const data = r.map((x) => x.data!);
  assert.equal(data.length, 6);
  assert.equal(new Set(data.map((x) => x.client)).size, 4);
  assert.equal(
    data.reduce((a, x) => a + (x.hours ?? 0), 0),
    34,
  );
  assert.equal(data.filter((x) => x.status === "blocked").length, 3);
  assert.equal(data.filter((x) => x.status === "absent").length, 1);
  assert.equal(data[3].hours, null);
  assert.ok(r.every((x) => x.attempts.length === 0));
});
test("unknown input cannot masquerade as a successful sample extraction", async () => {
  const r = await extractRow("Some new arbitrary text", "demo");
  assert.equal(r.data, null);
  assert.match(r.error!, /Sample mode/);
});
test("live mode requires a provider and never falls back to fixtures", async () => {
  await assert.rejects(
    () => extractRow(SAMPLE_ROWS[0], "live"),
    /fallback is forbidden/,
  );
});
test("schema rejection retries once, reports tokens for both attempts", async () => {
  let n = 0;
  const r = await extractRow(SAMPLE_ROWS[0], "live", async () =>
    result(n++ === 0 ? { contractor: "bad" } : SAMPLE_RESULTS[0]),
  );
  assert.equal(r.data?.contractor, "Thandi M");
  assert.equal(r.attempts.length, 2);
  assert.deepEqual(usageTotal(r.attempts, "live", 1, 2), {
    input_tokens: 200,
    output_tokens: 100,
    usage_complete: true,
    cost_usd: 0.0004,
  });
});
test("bad row is flagged after two failures and does not abort another row", async () => {
  const [bad, good] = await Promise.all([
    extractRow("bad", "live", async () => ({
      ...result({}),
      text: "not JSON",
    })),
    extractRow(SAMPLE_ROWS[0], "live", async () => result(SAMPLE_RESULTS[0])),
  ]);
  assert.equal(bad.data, null);
  assert.equal(bad.attempts.length, 2);
  assert.equal(good.data?.contractor, "Thandi M");
});
test("refusal and rate-limit errors are flagged without an immediate repeated call", async () => {
  let calls = 0;
  const r = await extractRow(SAMPLE_ROWS[0], "live", async () => {
    calls++;
    throw new ProviderError("Provider rate limit reached", false);
  });
  assert.equal(calls, 1);
  assert.match(r.error!, /rate limit/);
  assert.equal(usageTotal(r.attempts, "live", 1, 1).cost_usd, null);
});
test("schema rejects contradictory status, strings as hours, out-of-range hours, missing identity and extra properties", () => {
  for (const bad of [
    { ...SAMPLE_RESULTS[0], status: "on track" },
    { ...SAMPLE_RESULTS[0], blockers: [] },
    { ...SAMPLE_RESULTS[0], hours: 25 },
    { ...SAMPLE_RESULTS[0], hours: "8" },
    { ...SAMPLE_RESULTS[3], hours: 8 },
    { ...SAMPLE_RESULTS[0], contractor: "" },
    { ...SAMPLE_RESULTS[0], client: "unknown" },
    { ...SAMPLE_RESULTS[0], extra: "field" },
  ])
    assert.throws(() => validateExtraction(bad));
});
test("Corvale canonicalisation is narrow", () => {
  assert.equal(
    validateExtraction({ ...SAMPLE_RESULTS[5], client: "Corvale" }).client,
    "Corvale Billing",
  );
  assert.equal(
    validateExtraction({ ...SAMPLE_RESULTS[5], client: "Corvale Other" })
      .client,
    "Corvale Other",
  );
});
test("injection-bearing source is flagged; fixture preserves scheduling and cannot alter another row", async () => {
  const r = await extractRow(SAMPLE_ROWS[4], "demo");
  assert.ok(r.injection_warning);
  assert.equal(r.data?.hours, 5);
  assert.deepEqual(r.data?.tasks_done, ["Did scheduling"]);
  assert.equal(SAMPLE_RESULTS[0].status, "blocked");
  assert.match(SYSTEM_PROMPT, /untrusted DATA/);
  assert.ok(hasInjection(SAMPLE_ROWS[4]));
});
test("repeat blocker matches are contractor- and client-specific with punctuation normalisation", () => {
  const c = SAMPLE_RESULTS[0];
  assert.deepEqual(
    repeatedBlockers(c, [
      { ...c, blockers: ["WAITING ON CentralReach login reset."] },
    ]),
    c.blockers,
  );
  assert.deepEqual(repeatedBlockers(c, [{ ...c, contractor: "Other" }]), []);
  assert.deepEqual(repeatedBlockers(c, [{ ...c, client: "Other" }]), []);
});
test("client summary contains only that client and preserves unknown hours", () => {
  const s = clientSummary("Oakline Legal", SAMPLE_RESULTS);
  assert.match(s, /not stated/);
  assert.match(s, /Jason/);
  assert.doesNotMatch(s, /Thandi/);
  assert.throws(() => clientSummary("Missing", SAMPLE_RESULTS));
});
test("TXT accepts CRLF; CSV handles quoted commas, escaped quotes and multiline fields", () => {
  assert.equal(splitUpdates(SAMPLE_ROWS.join("\r\n"), "text").length, 6);
  assert.deepEqual(
    parseCSV('EOD update\n"First, \"\"quoted\"\"\nsecond line"'),
    [["EOD update"], ['First, "quoted"\nsecond line']],
  );
  const csv =
    "EOD update\n" +
    SAMPLE_ROWS.map((s) => '"' + s.replaceAll('"', '""') + '"').join("\n");
  assert.deepEqual(splitUpdates(csv, "csv"), SAMPLE_ROWS);
});
test("CSV and batch limits fail with useful messages", () => {
  assert.throws(() => splitUpdates("wrong\nvalue", "csv"), /header/);
  assert.throws(() => splitUpdates('EOD update\n"unclosed', "csv"), /unclosed/);
  assert.throws(() => splitUpdates("EOD update\nx,y", "csv"), /column/);
  assert.throws(() => splitUpdates("", "text"), /at least/);
  assert.throws(
    () => splitUpdates(Array(51).fill("x").join("\n"), "text"),
    /50/,
  );
  assert.throws(() => splitUpdates("x".repeat(2001), "text"), /2,000/);
});
test("invalid calendar dates do not pass shape-only validation", () => {
  assert.ok(validDate("2026-12-20"));
  assert.equal(validDate("2026-02-30"), false);
  assert.equal(validDate("20-12-2026"), false);
});
test("missing rates and missing usage are unknown, demo is zero", () => {
  assert.equal(
    usageTotal(
      [{ attempt: 1, input_tokens: 10, output_tokens: 20, outcome: "ok" }],
      "live",
      null,
      null,
    ).cost_usd,
    null,
  );
  assert.equal(
    usageTotal(
      [
        {
          attempt: 1,
          input_tokens: null,
          output_tokens: null,
          outcome: "error",
        },
      ],
      "live",
      0,
      0,
    ).usage_complete,
    false,
  );
  assert.equal(usageTotal([], "demo", null, null).cost_usd, 0);
});
test("config defaults to Gemini and keeps provider keys independent", () => {
  const e = {
    GEMINI_API_KEY: "gemini-test",
    OPENAI_API_KEY: "openai-test",
    ANTHROPIC_API_KEY: "claude-test",
  };
  assert.equal(getProviderConfig(e).provider, "gemini");
  assert.equal(getProviderConfig(e, "claude").key, "claude-test");
  assert.equal(getProviderConfig(e, "openai").key, "openai-test");
  assert.throws(() => getProviderConfig({ LLM_PROVIDER: "bad" }));
});
for (const provider of ["gemini", "openai", "claude"] as ProviderName[]) {
  test(`${provider}: native HTTP request uses a fixed system prompt and only the current source row`, async () => {
    let capture: any;
    const mock = (async (url: any, init: any) => {
      capture = { url, headers: init.headers, body: JSON.parse(init.body) };
      const text = JSON.stringify(SAMPLE_RESULTS[4]);
      return Response.json(
        provider === "gemini"
          ? {
              candidates: [
                { finishReason: "STOP", content: { parts: [{ text }] } },
              ],
              usageMetadata: {
                promptTokenCount: 12,
                candidatesTokenCount: 8,
                thoughtsTokenCount: 2,
              },
            }
          : provider === "openai"
            ? {
                choices: [
                  { message: { content: text }, finish_reason: "stop" },
                ],
                usage: { prompt_tokens: 12, completion_tokens: 8 },
              }
            : {
                content: [{ type: "text", text }],
                stop_reason: "end_turn",
                usage: { input_tokens: 12, output_tokens: 8 },
              },
      );
    }) as typeof fetch;
    const config = getProviderConfig(
      { GEMINI_API_KEY: "g", OPENAI_API_KEY: "o", ANTHROPIC_API_KEY: "a" },
      provider,
    );
    const r = await extractRow(
      SAMPLE_ROWS[4],
      "live",
      createCompletion(config, mock),
    );
    assert.equal(r.data?.hours, 5);
    assert.ok(r.injection_warning);
    assert.equal(r.attempts[0].input_tokens, 12);
    assert.equal(r.attempts[0].output_tokens, provider === "gemini" ? 10 : 8);
    const sent = JSON.stringify(capture.body);
    assert.ok(sent.includes("Lerato"));
    assert.ok(!sent.includes("Thandi M"));
    assert.ok(sent.includes("untrusted DATA"));
    assert.equal(capture.headers["Content-Type"], "application/json");
  });
  test(`${provider}: incomplete output is flagged even if it contains syntactically valid JSON`, async () => {
    const mock = (async () =>
      Response.json(
        provider === "gemini"
          ? {
              candidates: [
                {
                  finishReason: "MAX_TOKENS",
                  content: {
                    parts: [{ text: JSON.stringify(SAMPLE_RESULTS[0]) }],
                  },
                },
              ],
            }
          : provider === "openai"
            ? {
                choices: [
                  {
                    message: { content: JSON.stringify(SAMPLE_RESULTS[0]) },
                    finish_reason: "length",
                  },
                ],
              }
            : {
                content: [
                  { type: "text", text: JSON.stringify(SAMPLE_RESULTS[0]) },
                ],
                stop_reason: "max_tokens",
              },
      )) as typeof fetch;
    const r = await extractRow(
      SAMPLE_ROWS[0],
      "live",
      createCompletion(getProviderConfig({}, provider), mock),
    );
    assert.equal(r.data, null);
    assert.match(r.error!, /incomplete/);
  });
}
