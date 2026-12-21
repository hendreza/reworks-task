# ReWorks EOD Digest

Paste or upload contractors' end-of-day updates. An LLM turns each one into a checked record, and the app shows one page grouped by client with blocked contractors first. Built from [the supplied brief](docs/Original_Brief.md).

Python (FastAPI) backend, TypeScript (React) frontend, SQLite storage, and a small AWS Lightsail deployment without a domain.

**Status, 21 December 2026:** live on AWS at https://52.0.193.122 behind a password, until 31 December 2026. Live extraction with Gemini's free tier works there. [Verification](docs/Verification.md) lists each requirement with its evidence. [Watch the three-minute recording](docs/demo.mp4) (local run; the LLM in it is simulated).

[App brief](docs/App_Brief.md) · [Scope lock](docs/Scope_Lock.md) · [Security](docs/Security_Document.md) · [Verification](docs/Verification.md) · [Handover](docs/Handover.md) · [Deploy and operate](deploy/README.md)

## Run it locally

You need Python 3.12 or newer and Node.js 22.13 or newer. No key is needed for the sample.

```sh
# Terminal 1: API on http://127.0.0.1:8000
cd backend
python3 -m venv .venv
.venv/bin/pip install --require-hashes -r requirements.lock -r requirements-dev.lock
cp .env.example .env
set -a; . ./.env; set +a
.venv/bin/alembic upgrade head
.venv/bin/uvicorn --factory eod.api:create_app --port 8000

# Terminal 2: page on http://localhost:5173
cd frontend
npm ci
npm run dev
```

Open http://localhost:5173 and choose **Try the six-row sample**. If port 8000 is taken, start the API on another port and run `REWORKS_API=http://127.0.0.1:PORT npm run dev`.

There is no password locally: the development server stands in for the production proxy and sends a fixed owner. Production has no such shortcut.

## The database

Look in [database/](database/README.md): the local database, a copy of the live one that `deploy/get-database.sh` fetches, and what each table holds. The `logs` table lists every failure, and nothing else.

## Sample or live

| | Sample demo | Live |
| --- | --- | --- |
| Accepts | Only the exact six supplied rows; anything else is flagged | Any update |
| Results from | Fixed expected records | The selected LLM, one row per request |
| Key | None | Server key, plus free-tier confirmation for Gemini |
| Tokens and cost | Zero | As reported by the provider; unknown stays "unknown" |

The two never mix. Live extraction never falls back to sample results, another model or another provider.

### Turn on live extraction with Gemini's free tier

1. Create a key in Google AI Studio, in a project without billing.
2. Check there that the project is on the free tier and has quota for the model.
3. In `backend/.env` set `GEMINI_API_KEY`, and set `GEMINI_FREE_TIER_CONFIRMED=true`. Restart the API.

The confirmation is your statement. The app cannot check Google's billing: if billing is later linked to the project, the same model can cost money. Google may use free-tier inputs to improve its products, so read its [terms and pricing](https://ai.google.dev/gemini-api/docs/pricing) before sending real contractor or client information.

Google also limits free requests per minute. On 21 December 2026 a 20-row batch was stopped after 18 rows; the saved rows stayed and the rest were flagged. Import about 15 rows at a time and wait a minute between batches.

### Settings

Templates: [backend/.env.example](backend/.env.example) locally, [deploy/app.env.example](deploy/app.env.example) on the server.

| Name | Meaning |
| --- | --- |
| `REWORKS_OWNER`, `REWORKS_DB` | Owner of all saved data, and the database file. Required |
| `LLM_PROVIDER` | Provider selected at first: `gemini`, `openai` or `claude` |
| `LLM_ALLOW_PAID` | `false` blocks OpenAI and Claude on the server, even with keys present |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Key and default model |
| `GEMINI_FREE_MODELS` | The only Gemini models that may be used. Update it as Google's free tier changes |
| `GEMINI_FREE_TIER_CONFIRMED` | `true` after the check above |
| `OPENAI_API_KEY`, `OPENAI_MODEL` | Optional and paid |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `ANTHROPIC_VERSION` | Optional and paid |
| `OPENAI_…` and `ANTHROPIC_…_USD_PER_MILLION` | Token rates for cost estimates. Blank means the cost is shown as unknown |

## Tests

```sh
cd backend
.venv/bin/python -m pytest            # extraction, providers, API, backup and import
.venv/bin/python -m mypy
.venv/bin/python -m ruff check .
.venv/bin/python tests/load_check.py  # memory with 50-row batches
cd ../frontend && npm run build       # type check and production build
cd .. && deploy/rehearse.sh           # release, rollback and restore, after the build
deploy/test-proxy.sh                  # password and identity rules; needs caddy installed
```

The tests replace the provider's network with canned replies. They need no key and prove nothing about a real model's accuracy.

To try live mode without a key, run `REWORKS_OWNER=local-dev REWORKS_DB=/tmp/mock.sqlite .venv/bin/python tests/mock_server.py` in `backend` instead of the API. It is the real app with a simulated Gemini.

## How it is built

| Path | Purpose |
| --- | --- |
| `backend/eod/providers.py` | Fixed prompt, the Gemini, OpenAI and Claude adapters, and the free/paid gate |
| `backend/eod/extraction.py`, `domain.py` | Record schema, retry, client names, repeat blockers, summaries |
| `backend/eod/ingest.py`, `samples.py` | TXT and CSV parsing; the six sample rows and their expected results |
| `backend/eod/store.py`, `backend/migrations/` | SQLite access and Alembic migrations |
| `backend/eod/security.py`, `api.py` | Owner check, request limits, routes |
| `backend/eod/maintenance.py` | Backup, restore, counts and import of old data |
| `frontend/src/` | Dashboard |
| `database/` | Local database and live copy; both ignored by Git |
| `deploy/` | Terraform, Caddy, systemd, release and recovery scripts |
| `data/sample-updates.txt` | The six supplied rows, unchanged |

### API

Every route except health needs the owner identity that Caddy adds after the password check.

| Method and path | Purpose |
| --- | --- |
| `GET /api/health` | `{"status": "ok"}`, nothing else |
| `GET /api/config` | Provider names, models and status. Never keys |
| `GET /api/batches`, `POST /api/batches` | Newest 50 batches; create one |
| `GET /api/batches/{id}`, `DELETE /api/batches/{id}` | One batch; delete it with its rows |
| `POST /api/batches/{id}/summary` | Draft paragraph for `{"client": "Bright ABA"}` |

Create a batch with `text`, `format` (`text` or `csv`), `report_date` (`YYYY-MM-DD`), `mode` (`demo` or `live`), `provider`, optional `model`, and `request_key` (a UUID; repeating it returns the first batch instead of processing again).

Changed from the original API: identity comes from Caddy instead of the ChatGPT sign-in, `model` and `/api/health` are new, and batches carry a `billing` label.

### Dependency locks

`package-lock.json` locks the frontend. The Python locks include hashes. To update them, with `pip-tools` installed, run in `backend`:

```sh
export CUSTOM_COMPILE_COMMAND="see README: Dependency locks"
pip-compile --upgrade --strip-extras --generate-hashes --no-emit-index-url -o requirements.lock pyproject.toml
printf -- '-c requirements.lock\nmypy>=1.14\npytest>=8.3\nruff>=0.9\n' |
  pip-compile --upgrade --strip-extras --generate-hashes --no-emit-index-url -o requirements-dev.lock -
```

## Decisions about the sample

- "Corvale" means Corvale Billing. No other client name is guessed.
- Waiting for access or a payer reply counts as blocked, even when other work was done. Zanele is therefore blocked.
- Jason is absent and his hours are unknown, not zero.
- Lerato's row contains an instruction to change every record. It is kept as source text, flagged, and has no effect on other rows.
- "Day 3" in Naledi's update is shown as reported in the source. A repeat blocker needs the same blocker on an earlier stored report date. A day count at its end is ignored, so "(day 4)" matches "(day 3)".

Expected result: 6 contractors, 4 clients, 3 blocked, 2 on track, 1 absent, 34 known hours.

## Limits

- 100 KB per request, 50 rows per batch, 2,000 characters per row, 3 rows at a time, 2 attempts per row, 20 seconds per attempt, and 10 live batches in 24 hours. Deleting a batch does not reset the last one.
- Processing happens inside the request. Finished rows are saved as they complete, but an interrupted batch does not resume. Import its unfinished rows again.
- Schema checks catch malformed records, not wrong facts. Review a summary before sending it.
- One owner, one server. Releases and failures mean downtime.
- The latest 1,000 valid updates are searched for repeat blockers.

## Deployment

One 1 GB Lightsail server in us-east-1, at about **$8–10 a month** before tax (checked 21 December 2026): $7 for the server plus snapshots. HTTPS uses a free Let's Encrypt certificate for the server's IP address. [deploy/README.md](deploy/README.md) covers cost, first deployment, releases, rollback, certificates, backups and recovery.
