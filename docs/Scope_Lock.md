# EOD Digest: scope lock

Version 2.0 · 21 December 2026 · Baseline: [Original_Brief.md](Original_Brief.md)

## What "complete" means

All five core requirements, all five stretch items and the one addition below, plus the security and recovery a small private tool needs. It does not mean a contractor-management product. The six supplied rows stay exactly as given. Any new feature needs an explicit change to this document.

Version 2 changes the technology, sign-in and hosting, and adds A1. The stretch items were called S1–S5 in version 1.

| ID | Requirement | Accepted when |
| --- | --- | --- |
| C1 | Batch import | Updates can be pasted one per line or uploaded as UTF-8 TXT or CSV. All six original rows import unchanged. Errors say what to fix. |
| C2 | LLM extraction | Live mode calls the selected provider for each update and returns contractor, client, hours, tasks done, status and blockers. Sample results never count as proof of live extraction. |
| C3 | Validation | Strict schema and consistency rules, at most one retry, failures listed for review, other rows saved. |
| C4 | Storage | SQLite keeps batches, source rows, results or failures, report dates and usage through a refresh, restart and new release. |
| C5 | One-screen digest | Grouped by client, blocked contractors first in each group. |
| N1 | Client summary | One click drafts a paragraph from that client's validated records. It can be reviewed and copied, and is never sent. |
| N2 | Repeat blockers | Same normalised blocker, contractor and client on an earlier report date, ignoring a closing "day N", within the latest 1,000 valid updates of the same mode. |
| N3 | Tokens and cost | Provider-reported tokens including retries. Cost only from configured rates; otherwise unknown. Sample batches show zero. |
| N4 | Extraction test | Automated tests cover success, failure, retry and the embedded instruction. |
| N5 | Deployment | Live on AWS over trusted HTTPS, with a password, on a fixed IP address. |
| A1 | Failure log | Added on 21 December 2026 at the owner's request. A `logs` table in the database lists failures only, without update text or keys. It is read in the database; there is no page for it. |
| H1 | Hand-in | Repository link, README, and a live URL or three-minute recording. |

## Input and record rules

- **TXT:** one non-empty line per update. **CSV:** an `EOD update` column; quoted commas, quotes and line breaks are allowed.
- **Limits:** 100 KB per request, 50 rows, 2,000 characters per row, 2 attempts per row, 20 seconds per attempt, 3 rows at once, 10 live batches in 24 hours.
- **Report date:** always explicit; starts as today's date in Johannesburg.
- **Status:** exactly `on track`, `blocked` or `absent`. Blocked needs a stated blocker. Absent cannot have work or hours above zero.
- **Hours:** a number from 0 to 24, or null when not stated.
- **Client names:** "Corvale" becomes Corvale Billing. Nothing else is guessed.
- Records with a missing name or contradictions are flagged, never filled in.

## Technology boundary

| Included | Not included |
| --- | --- |
| FastAPI, React static files, SQLite, Caddy, systemd | Containers, queues, Redis, a managed database, a CDN, serverless |
| Gemini free tier; OpenAI and Claude when explicitly allowed | Other providers, local models, automatic fallback |
| One owner and one password | Accounts, roles, registration |
| One Lightsail server, daily backups and snapshots, email cost alerts | Spot, staging, high availability, paid monitoring, a domain |
| One-owner import from an old D1 export | Automatic copying from the old hosted app |

Batches run inside the request. Rows are saved as they finish; an interrupted batch is labelled, not resumed.

## Product exclusions

CRM, payroll, invoicing, email or chat integrations, scheduled jobs for users, notifications, teams, a contractor portal, PDF, spreadsheet or image import, semantic or fuzzy blocker matching, analytics beyond the digest, uptime guarantees and compliance certification.
