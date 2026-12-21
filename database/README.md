# Database

| File in this folder | What it is |
| --- | --- |
| `local.sqlite` | The app on this computer. Created by the first `alembic upgrade head` |
| `live.sqlite` | A copy of the live database, as it was when you fetched it |

Both contain contractors' updates, so Git ignores them. The live database itself is on the server, at `/var/lib/reworks/reworks.sqlite`.

Fetch or refresh the live copy, from the project folder. Nothing on the server changes:

```sh
deploy/get-database.sh -i ~/.ssh/YOUR_KEY ubuntu@SERVER_IP
```

## Tables

| Table | One row for each |
| --- | --- |
| `batches` | Import: report date, mode, provider, model and state |
| `updates` | Contractor update: `raw` is the source, `data` the checked record, `error` why it failed |
| `logs` | Failure. Successes are never recorded |
| `live_usage` | Live batch, for the limit of ten in 24 hours |
| `alembic_version` | The version of the table layout |

## What went wrong?

```sh
sqlite3 -readonly -box database/live.sqlite \
  "SELECT datetime(created_at, '+2 hours') AS johannesburg, substr(batch_id, 1, 8) AS batch, row_number AS row, message FROM logs ORDER BY id DESC LIMIT 50"
```

`logs` holds failed LLM attempts (also when the retry worked), updates that could not be processed, refused imports and requests, interrupted batches, unexpected errors, and failed backups. Entries stay when their batch is deleted. They never contain update text or keys.

Not in `logs`: wrong passwords, which Caddy stops before they reach the app, and problems that stop the app or the database itself. For those, read the [server's journal](../deploy/README.md#where-things-are).
