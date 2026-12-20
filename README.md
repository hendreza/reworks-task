# ReWorks EOD Digest

A deliberately small full-stack implementation of [the supplied build test](docs/Original_Brief.md). Paste or upload contractor updates, extract one row at a time with an LLM, validate and save them, and review a client-grouped digest with blocked contractors first.

**Provider configuration:** Gemini is the active default. OpenAI and Claude have native adapters and can be selected per batch when their keys are configured. No provider switch happens automatically. **No live provider key is included.** Sample mode uses fixed expected outputs for the exact six original rows; it is labelled throughout and is not evidence of real LLM accuracy.

## Delivered scope

- Paste or upload UTF-8 `.txt` / `.csv` with an `EOD update` column.
- Native Gemini, OpenAI and Claude HTTP APIs with structured JSON output.
- Strict Zod validation and status/hour consistency; at most two attempts; independent failed-row review.
- Durable SQLite storage through Cloudflare D1, versioned schema migrations, batch history and idempotent requests.
- React dashboard grouped by client with blocked contractors first, filters and original-text/JSON inspection.
- One-click factual client summaries and copy, historical repeat blockers, provider-reported tokens and optional estimated cost.
- Authenticated private hosting, ownership checks, same-origin write protection, bounded inputs and daily live-batch limit.

[App brief](docs/App_Brief.md) · [Security document](docs/Security_Document.md) · [Scope lock](docs/Scope_Lock.md) · [Verification](docs/Verification.md)

## Stack and layout

TypeScript, React 19, Vinext/Vite, Cloudflare Workers, D1 (SQLite), Drizzle migrations, Zod. Native HTTP adapters avoid making the app dependent on one LLM SDK. No paid service account is required to exercise sample mode.

| Location | Purpose |
| --- | --- |
| `app/digest.tsx`, `app/globals.css` | Dashboard and batch import |
| `app/api/` | Authenticated API routes |
| `lib/eod/providers.ts` | Fixed prompt and configurable native LLM adapters |
| `lib/eod/domain.ts`, `extract.ts` | Schema, consistency, retries, usage and repeat matching |
| `lib/eod/ingest.ts` | TXT and CSV parsing |
| `db/schema.ts`, `drizzle/` | Persistent schema and migrations |
| `data/sample-updates.txt` | Exact six supplied source rows |
| `tests/`, `scripts/*tests.mjs` | Unit and isolated Worker/D1 integration tests |

## Run locally

Prerequisites: Node.js 22.13 or later (Node 24 was used), npm, and Python only if running the optional source-archive helper. The standalone application does not require a Python runtime.

```sh
npm ci
cp .env.example .dev.vars
npm run build
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_amused_christian_walker.sql
npm run dev
```

Open the URL printed by the dev command. On a normal local portable setup, use `/signin-with-chatgpt?return_to=/` for the starter's loopback-only mock sign-in. Managed development previews additionally use the fixed `local-preview` owner on a local host. Both are development-only. Hosted APIs require trusted gateway identity; there is no production anonymous fallback.

The `.sites-runtime/` execution profile is machine-local and ignored. A fresh checkout defaults to portable execution. To reset a copied managed checkout for standalone use, remove that ignored directory before starting. Development and hosted D1 databases are separate. The migration above runs only against local data; do not replay an applied migration. Add new migrations for later schema changes.

To try without keys: choose **Try the six-row sample**, keep **Sample demo**, and create the digest. To test live extraction, set the appropriate key in `.dev.vars`, restart development and choose **Live LLM extraction**. Never put keys in `NEXT_PUBLIC_*` or the React bundle.

## Provider settings

| Provider | Key | Model setting | Default model |
| --- | --- | --- | --- |
| Gemini | `GEMINI_API_KEY` | `GEMINI_MODEL` | `gemini-3.8-flash` |
| OpenAI | `OPENAI_API_KEY` | `OPENAI_MODEL` | `gpt-4o-mini` |
| Claude | `ANTHROPIC_API_KEY` | `ANTHROPIC_MODEL` | `claude-sonnet-4-5` |

`LLM_PROVIDER` is `gemini` by default; use `openai` or `claude` to change the default selection. Each batch can explicitly choose any configured provider. The model must support the adapter's structured-output API. No external endpoint URL is accepted from the browser.

Gemini uses the supported `generateContent` REST surface, `generationConfig.responseMimeType` and `responseJsonSchema`. No tools or browsing are enabled. OpenAI uses Chat Completions `response_format.json_schema`. Claude uses Messages `output_config.format` and the configurable `ANTHROPIC_VERSION` header.

The requested Gemini free tier is a provider project setting, not something this application can force. Check eligibility and the model's current quota in Google AI Studio. No billing upgrade or paid failover is performed. Provider 429 responses are flagged immediately rather than retried in a tight loop. Google free-tier data handling differs from the paid tier; use the supplied sample for the evaluation and review the terms before sending real contractor information.

Optional `{GEMINI|OPENAI|ANTHROPIC}_INPUT_USD_PER_MILLION` and `_OUTPUT_USD_PER_MILLION` determine the displayed cost estimate. Blank rates mean unknown. If the Gemini project is confirmed free, explicitly set both Gemini rates to `0`. The application sums all reported tokens, including retry attempts and Gemini thinking output. Cached-input pricing is not modelled separately, so configured input rates produce an approximation. Missing provider usage makes the total cost unknown even when a partial token count is available.

## Sample decisions

Exactly six original rows are used. Corvale aliases to Corvale Billing; no other client alias is guessed. Waiting on access or payer replies counts as blocked. Jason has unknown hours (`null`), not an invented zero. Lerato's embedded instruction is retained as source data, flagged and never treated as system instructions. One row cannot mutate another row's record.

The deterministic expected sample total is **6 contractors, 4 clients, 3 blocked, 2 on track, 1 absent and 34 known hours**. This is a documented interpretation, not a claim that an untested provider will always produce identical wording.

Historical repeat matching is normalised case/punctuation text equality for the same contractor/client, on an earlier report date, within the most recent 1,000 stored valid updates for the same mode. Same-day duplicates do not imply repeat days. A source saying “day 3” is shown separately as self-reported persistence. Sample history cannot create a live repeat-blocker warning.

## Tests

```sh
npm test
npm run test:integration
npm run typecheck
npm run build
```

Unit tests exercise each native HTTP adapter using synthetic responses. Integration tests run the API in an isolated Miniflare Worker with a real local D1 database and a mocked outbound Gemini service. These tests do not call an external LLM or incur token charges. Browser QA is recorded in the verification document. A live-model smoke test remains required after configuring an actual key.

## API

All routes require the trusted `oai-authenticated-user-id` gateway header in production. A direct-origin deployment without a gateway that strips spoofed identity headers is not safe.

| Method | Route | Behavior |
| --- | --- | --- |
| GET | `/api/config` | Safe configured-provider metadata, never secrets |
| GET / POST | `/api/batches` | List the newest 50 owned batches / create a batch |
| GET / DELETE | `/api/batches/:id` | Owned batch detail / cascade deletion |
| POST | `/api/batches/:id/summary` | Draft a paragraph for `{ "client": "Bright ABA" }` |

Batch POST fields: `text`, `format` (`text` or `csv`), `report_date` (`YYYY-MM-DD`), `mode` (`live` or `demo`), `provider` (`gemini`, `openai`, `claude`), and `request_key` (UUID). Mutations use JSON and reject cross-site origins. Limits are 100 KB request body, 50 rows, 2,000 characters/row, two attempts/row, three concurrent rows, a 20-second provider timeout and ten live batches/user in 24 hours.

Processing runs inside the request and saves rows incrementally. A disconnected or interrupted process is not a durable background queue. The UI preserves saved progress and labels stale pending batches after 15 minutes. Reimport pending rows rather than assuming a cancelled request completed. Zero validated rows, partial success and provider-key failures are all explicit states.

## Deployment and hand-in

The project includes `.openai/hosting.json` for private Sites deployment. Production D1 migrations are applied by that workflow. Production secrets are configured through the host's server environment and take effect on the next deployment. The initial audience stays owner-private; do not submit the URL as publicly accessible without first arranging evaluator access. The connected source repository is hosted by the application platform, not a newly created public GitHub repository.

`docs/Handover.md` records the actual deployment URL, repository reference and remaining verification steps when available. For another host, retain an equivalent trusted authentication boundary and persistent SQLite/D1 adapter. A static-only Netlify frontend cannot run this backend by itself.

## Deliberate exclusions

No registration/password system, team administration, CRM, payroll, invoicing, email/WhatsApp/Slack sending, background schedules, semantic blocker search, OCR/PDF import, production SLA or compliance certification. Client summaries are deterministic drafts from validated data, not another paid LLM request. Schema checks and injection warnings reduce risk; they cannot guarantee factual correctness.

## Primary technical references

Checked 20 December 2026:

- [Gemini REST generation](https://ai.google.dev/api/generate-content), [model](https://ai.google.dev/gemini-api/docs/models/gemini-3.8-flash), [pricing and data handling](https://ai.google.dev/gemini-api/docs/pricing).
- [OpenAI structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs).
- [Claude structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs).
