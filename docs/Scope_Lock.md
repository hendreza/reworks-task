# EOD Digest — Scope Lock
Version 1.0 · 20 December 2026 · Baseline: attached AI_Developer_Build_Test.md

## Locked definition of complete
“Full application” means all five core requirements and the five named stretch items below, with security controls necessary for this small test. It does not mean a general contractor-management SaaS. Preserve exactly the six supplied sample rows. Complete core work before stretch work. Any new feature requires an explicit change to this baseline; do not silently expand the product.

| ID | Requirement | Acceptance criterion |
| --- | --- | --- |
| C1 | Batch ingest | Paste newline-delimited updates or upload UTF-8 TXT/CSV. All six original rows can be imported unchanged. Invalid file/input errors are actionable. |
| C2 | LLM extraction | Live mode calls the explicitly selected provider (Gemini active default; OpenAI/Claude available) for each update and produces contractor, client, hours, tasks_done, status and blockers. Demo fixtures never count as proof of live extraction. |
| C3 | Validation and resilience | Strict schema and consistency rules. Retry at most once; exhausted failures appear in a review queue. Other rows persist and display. |
| C4 | Persistent storage | SQLite-compatible D1 stores batches, source rows, validated output/failures, report dates and usage. Refreshing the browser retains the selected saved batch. |
| C5 | One-screen digest | Group by canonical client; blocked contractors precede other contractors in each group. Status, tasks, hours, blockers and failed-row count are visible. |
| S1 | Client summary | One click generates a client-ready paragraph from validated records; it is reviewable and copyable, never automatically sent. |
| S2 | Repeat blockers | Flag same normalised blocker for same contractor/client on a distinct earlier report date, within the most recent 1,000 valid updates for the same mode. “Day 3” is labelled source-reported, not invented stored history. |
| S3 | Cost log | Persist provider-reported input/output tokens including retries. Estimate USD using explicitly configured rates; show unknown when usage/rates are unavailable. Demo has zero usage. |
| S4 | Extraction tests | Automated tests cover extraction success/failure, retry and injection-sensitive sample behavior. Integration/browser verification recorded separately. |
| S5 | Deployment | Publish through equivalent managed hosting. Keep the initial audience owner-private; evaluator access requires a later explicit sharing decision. |
| H1 | Hand-in | Source checkout/archive and README plus deployed URL. A public GitHub repository is not silently created; platform source repository access is identified in the handover. |

## Input and interpretation contract
TXT: one non-empty line per row. CSV: header `EOD update`; fields may be quoted and include commas/newlines. Maximum 100 KB request body, 50 rows, 2,000 characters per row. Markdown tables, PDFs, spreadsheets, OCR and arbitrary document extraction are excluded. Report date is explicit, defaults to the Johannesburg date. Six original samples are in data/sample-updates.txt.

`status` is exactly `on track`, `blocked` or `absent`. Hours are finite numbers between zero and 24, or null when unknown. Completed work and pending dependencies can coexist; a stated dependency means blocked. Corvale aliases to Corvale Billing. No other client alias is guessed. `tasks_done` and `blockers` are string arrays. Unknown contractor/client or contradictory records are flagged rather than invented. The word “retry” means at most two extraction attempts per row, not an unbounded queue.

## Boundaries
Included supporting behavior: trusted host authentication, ownership checks, request limits, idempotency, batch history, failed-row review, filtering, source/JSON inspection, copy summary, batch deletion and responsive layout. Excluded: new registration/password system, roles/teams/multi-tenant administration, contractor portal, CRM, email/WhatsApp/Slack ingestion or sending, payroll/invoicing, billing, scheduled jobs, notifications, uploads beyond TXT/CSV, semantic/fuzzy blocker search, analytics beyond the digest, infrastructure SLA and compliance certification.

## Fastest delivery estimate
| Work | Planning estimate |
| --- | --- |
| Security document | 10–15 minutes |
| App brief | 5–10 minutes |
| Scope lock | 5–10 minutes |
| Complete scoped implementation and verification | 2–4 hours |
| Credentials / external access | Depends on availability; does not prevent building the integration |

These are initial estimates, not elapsed-time guarantees. The user's priority is the shortest complete delivery. API credentials, live-provider accuracy and evaluator access remain explicit handover items if unavailable; no feature is claimed verified merely because code exists.
