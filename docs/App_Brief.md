# EOD Digest — App Brief
Version 1.0 · 20 December 2026 · Source: AI_Developer_Build_Test.md

## Problem and outcome
ReWorks account managers read many contractor EOD messages to identify blockers and prepare client updates. EOD Digest turns a pasted or uploaded batch into validated, persistent records grouped by client, with blocked contractors first. A failed row is visible without preventing other rows from being saved.

## User journey
1. Open the private dashboard and choose New batch.
2. Paste one update per line or upload UTF-8 `.txt` or `.csv` (`EOD update` column). Select the report date and live or sample mode.
3. Process the batch. The live server extracts each row independently through an LLM, checks its schema, retries once if appropriate, and flags remaining failures.
4. Review the client groups, status and hours, blockers, source text and validated JSON. Filter by status or search contractor/client names.
5. Generate and copy a client-ready paragraph. Review the batch history, repeat-blocker indicators and token/cost log.

## Technical choices
TypeScript + React, using the Vinext application framework; server routes run on Cloudflare Workers. Cloudflare D1 provides durable SQLite storage, permitted by the brief. Zod validates extraction output. The configurable provider adapter supports Gemini (active default), OpenAI and Claude, using each provider’s native HTTP API with structured JSON output and a fixed extraction prompt. Model, keys and optional prices are server configuration. The current Gemini default is gemini-3.8-flash. The Gemini free tier remains subject to the owner’s project eligibility and provider quotas. No Supabase account is necessary.

## Sample interpretations
The six supplied source rows are preserved exactly. Corvale is a documented alias of Corvale Billing. Waiting for a required login, report access or payer reply counts as blocked. The two pending payer replies therefore block Zanele despite 14 completed appeals. Jason is absent with unknown hours, represented as null rather than invented zero. Lerato's instruction is untrusted text, not an instruction to the application; only scheduling for five hours is work. No blocker is stated for Lerato.

Expected sample roll-up: six contractors, four client groups, three blocked, two on track, one absent, 34 known hours and one unknown-hours record.

## Stretch features
Client paragraphs are deterministic drafts from validated facts, avoiding another paid model call. Repeat blockers match normalised text for the same contractor/client on an earlier report date; repeated imports on the same date do not count. A source saying “day 3” is labelled self-reported persistence, distinct from stored history. Usage is per batch, including retries. Demo fixtures are prominently labelled and support only the exact six source rows.

## Success and delivery
All five core requirements are demonstrated and traceable in Scope_Lock.md. Deliverables include application source, migrations, README, security document, this brief, scope lock, verification results and a private deployed URL when the hosting workflow succeeds. Live LLM accuracy cannot be asserted until a provider key is configured and exercised.
