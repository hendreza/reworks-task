# EOD Digest — Security Document
Version 1.0 · 20 December 2026 · Scope: AI_Developer_Build_Test.md

## Security boundary
This is a small, single-account evaluation tool. The hosted application stays owner-private behind ChatGPT sign-in. It does not introduce a separate user-management system. Production API operations require a platform-injected user ID; every stored query is constrained to that ID. Managed development previews use a fixed local owner only in development builds; no such fallback exists in production. The hosting gateway must strip spoofed identity headers. Do not expose the origin directly or deploy this code without an equivalent trusted authentication gateway.

## Data flow
A signed-in account manager pastes text or selects a UTF-8 text/CSV file. The browser sends text to the same-origin API. The server splits rows, calls the configured LLM once per row, validates the result, and persists source text, validated data or a safe failure reason, usage and processing state in D1 (SQLite). The dashboard reads only the signed-in user's batches. Client summaries are assembled from validated records; they are never sent automatically.

## Controls
| Risk | Implemented control | Remaining limit |
| --- | --- | --- |
| Embedded instructions | Fixed system prompt; one isolated row per request; untrusted text encoded as JSON in a user message; no tools, browsing or side effects; suspicious instruction warning | A model can still extract a wrong fact. Schema validation cannot prove truth. Account managers review results before sharing. |
| Malformed or contradictory extraction | Strict Zod schema; finite 0–24 hours or null; three allowed statuses; blocker/status and absence consistency; at most two attempts; flag failed rows independently | Valid but inaccurate output needs human review. |
| Script / SQL injection | React text rendering; no raw HTML rendering; parameterised D1 statements; no executable uploads | Browser extensions and a compromised hosting account are outside this application's boundary. |
| Unauthorised access | Trusted platform identity required by APIs; ownership checked in every database operation; private site audience | A public deployment requires an equivalent authenticated gateway. Client names are not an access boundary. |
| Cross-site writes | JSON content type; reject cross-site requests and mismatched Origin on mutations; no permissive CORS | Same-origin script compromise remains a risk. |
| Credential leakage | LLM secret only in server environment; no browser key entry; no keys or runtime data in Git; safe error messages | Hosting administrators can manage runtime secrets. |
| Excessive usage | 100 KB request cap, 50 rows/batch, 2,000 characters/row, two attempts/row, 20-second provider timeout, three-row concurrency, ten live batches/user/day | A request can consume paid usage even if a provider or network fails. Provider-side budget limits remain recommended. |
| Duplicate requests | Client-generated idempotency key and database uniqueness; retries return the original batch | A new deliberate import is a new batch. |
| Sensitive raw content | Raw updates stored server-side for review; no raw data in ordinary logs; no analytics/tracking added | The explicitly selected LLM receives each live row. Gemini is the active default; OpenAI and Claude are available when configured. Gemini free-tier inputs may be used to improve provider products; review current terms before entering real contractor/client information. |

## Storage and operations
D1 migrations are schema-only and versioned. Browser storage is not used for business records. Hosted TLS and storage protections are platform responsibilities; the application does not claim its own encryption-at-rest implementation. The owner can delete a batch, cascading its row data. There is no automatic retention job, backup UI, or recovery guarantee in this test scope. Choose a retention policy before operational use.

The cost log records provider-reported tokens across attempts. USD cost is an estimate only when explicit per-million-token rates are configured; it is not an invoice. Demo fixtures perform no LLM calls and report zero tokens and cost. Live extraction never silently falls back to fixtures. Refusals, malformed output, timeouts and provider errors become row failures without exposing provider error bodies.

## Verification and handover
Automated extraction tests cover schema failure/retry, row isolation, injection handling, usage and demo separation. Integration and browser checks are recorded separately in docs/Verification.md. No penetration test, compliance certification, legal opinion, guaranteed prompt-injection immunity or live-provider accuracy claim is made. Real LLM verification requires a configured key and is identified explicitly in the handover.

## Provider references

Checked 20 December 2026: [Gemini pricing and data use](https://ai.google.dev/gemini-api/docs/pricing), [Gemini REST API](https://ai.google.dev/api/generate-content), [OpenAI structured output](https://developers.openai.com/api/docs/guides/structured-outputs), [Claude structured output](https://platform.claude.com/docs/en/build-with-claude/structured-outputs). These references do not constitute an application security audit.
