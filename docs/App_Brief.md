# EOD Digest: app brief

Version 2.0 · 21 December 2026 · Source: [Original_Brief.md](Original_Brief.md)

Version 2 moves the app to Python, TypeScript and AWS. The product is the same as in version 1.

## Problem and outcome

ReWorks account managers read many contractor end-of-day messages to find who is blocked and what to tell each client. EOD Digest turns a pasted or uploaded batch into checked, saved records grouped by client, with blocked contractors first. A row that fails is shown for review and does not stop the others.

## User journey

1. Open the dashboard, enter the password and choose **New batch**.
2. Paste one update per line, or upload a UTF-8 `.txt` or `.csv` file (column `EOD update`). Pick the report date, sample or live mode and, for live, the provider and model.
3. Create the digest. In live mode the server sends each row to the LLM separately, checks the answer, retries once if that can help, and flags what still fails.
4. Review the clients: status, hours, blockers, source text and validated JSON. Filter by status or search.
5. Draft and copy a paragraph for a client. Check repeat blockers, batch history, tokens and cost.

## Technical choices

| Part | Choice | Why |
| --- | --- | --- |
| Backend | Python, FastAPI, Pydantic, SQLAlchemy, Alembic | Strict checks on every record; versioned database changes |
| Frontend | React, TypeScript, Vite | Keeps the existing dashboard; builds to static files |
| Storage | SQLite file on the server's disk | Allowed by the brief; no database service to pay for |
| LLM | Gemini free tier by default; OpenAI and Claude optional | Paid providers stay off until the server allows them and the user picks one |
| Hosting | One AWS Lightsail server with Caddy | About $8–10 a month, no domain needed |
| Sign-in | One password, checked by Caddy over HTTPS | Replaces the ChatGPT sign-in, which does not exist on AWS |

## Sample interpretations

The six supplied rows are kept exactly. "Corvale" is the one accepted alias, for Corvale Billing. Waiting for a login, access or a payer reply counts as blocked, so Zanele is blocked despite 14 completed appeals. Jason is absent with unknown hours, stored as null. Lerato's embedded instruction is untrusted text; only five hours of scheduling is work.

Expected result: six contractors, four clients, three blocked, two on track, one absent, 34 known hours and one record without hours.

## Additional features

- **Client paragraph:** assembled from validated records, with no second LLM call, and never sent automatically.
- **Repeat blockers:** the same blocker text for the same contractor and client on an earlier report date, ignoring a day count at its end such as "(day 3)". Importing twice for one date does not count. "Day 3" in an update is labelled as reported in the source.
- **Tokens and cost:** per batch, including retries. Unknown values stay unknown.
- **Failure log:** a `logs` table in the database lists what failed and when, never successes or update text.
- **Tests:** extraction, providers, API, backup and import.
- **Deployment:** scripts for a password-protected HTTPS site on a fixed IP address.

## What success means

Every core requirement works and can be traced in [Verification.md](Verification.md), including extraction by a real model. [Handover.md](Handover.md) lists what is still open.
