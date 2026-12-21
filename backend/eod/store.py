"""SQLite persistence. Every query is scoped to an owner; every transaction is short."""

import json
import sqlite3
import sys
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

import sqlalchemy as sa

from .domain import Extraction, blocker_key, has_injection, self_reported_days
from .extraction import RowResult, usage_total

LIVE_BATCHES_PER_DAY = 10
HISTORY_LIMIT = 1000
STALE_AFTER = timedelta(minutes=15)

metadata = sa.MetaData()
# batches and updates keep the original D1 column names so old exports map one to one.
batches = sa.Table(
    "batches",
    metadata,
    sa.Column("id", sa.Text, primary_key=True),
    sa.Column("owner", sa.Text, nullable=False),
    sa.Column("request_key", sa.Text, nullable=False),
    sa.Column("report_date", sa.Text, nullable=False),
    sa.Column("created_at", sa.Text, nullable=False),
    sa.Column("mode", sa.Text, nullable=False),
    sa.Column("provider", sa.Text, nullable=False),
    sa.Column("model", sa.Text, nullable=False),
    sa.Column("state", sa.Text, nullable=False),
    sa.Column("row_count", sa.Integer, nullable=False),
    sa.Column("input_rate", sa.Float),
    sa.Column("output_rate", sa.Float),
    sa.Column("billing", sa.Text, nullable=False),  # demo, free-tier, paid; unknown for imported live batches
    sa.Index("owner_request_key", "owner", "request_key", unique=True),
    sa.Index("owner_created", "owner", "created_at"),
)
updates = sa.Table(
    "updates",
    metadata,
    sa.Column("id", sa.Text, primary_key=True),
    sa.Column("batch_id", sa.Text, sa.ForeignKey("batches.id", ondelete="CASCADE"), nullable=False),
    sa.Column("position", sa.Integer, nullable=False),
    sa.Column("raw", sa.Text, nullable=False),
    sa.Column("data", sa.Text),
    sa.Column("error", sa.Text),
    sa.Column("attempts", sa.Text, nullable=False),
    sa.Column("injection_warning", sa.Integer, nullable=False),
    sa.Column("reported_days", sa.Integer),
    sa.Column("repeated", sa.Text, nullable=False),
    sa.Column("state", sa.Text, nullable=False),
    sa.Index("updates_batch", "batch_id"),
)
# Deliberately has no foreign key: deleting a batch must not refund the daily limit.
live_usage = sa.Table(
    "live_usage",
    metadata,
    sa.Column("batch_id", sa.Text, primary_key=True),
    sa.Column("owner", sa.Text, nullable=False),
    sa.Column("created_at", sa.Text, nullable=False),
    sa.Index("live_usage_owner_created", "owner", "created_at"),
)
# Failures only. No foreign key: an entry outlives its batch. Never holds update text or keys.
# shortcut: never pruned, add a limit if failures ever reach tens of thousands.
logs = sa.Table(
    "logs",
    metadata,
    sa.Column("id", sa.Integer, primary_key=True),
    sa.Column("created_at", sa.Text, nullable=False),
    sa.Column("owner", sa.Text, nullable=False),
    sa.Column("batch_id", sa.Text),
    sa.Column("row_number", sa.Integer),
    sa.Column("message", sa.Text, nullable=False),
)


class LimitReached(Exception):
    pass


def make_engine(path: str | Path) -> sa.Engine:
    # hide_parameters keeps source updates out of tracebacks and logs.
    engine = sa.create_engine(f"sqlite:///{path}", hide_parameters=True)

    @sa.event.listens_for(engine, "connect")
    def _pragmas(connection, _record):
        for pragma in ("busy_timeout = 5000", "foreign_keys = ON", "journal_mode = WAL"):
            connection.execute(f"PRAGMA {pragma}")

    return engine


def timestamp(when: datetime | None = None) -> str:
    return (when or datetime.now(UTC)).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def add_log(engine: sa.Engine, owner: str, message: str) -> None:
    """Record a failure. Never raises, so a logging problem cannot replace the real error."""
    try:
        with engine.begin() as c:
            c.execute(logs.insert().values(created_at=timestamp(), owner=owner, message=message))
    except (sa.exc.SQLAlchemyError, sqlite3.Error) as error:
        print(f"Could not write to the logs table: {type(error).__name__}", file=sys.stderr)


def find_request(engine: sa.Engine, owner: str, request_key: str) -> str | None:
    with engine.connect() as c:
        return c.scalar(sa.select(batches.c.id).where(batches.c.owner == owner, batches.c.request_key == request_key))


def create_batch(engine: sa.Engine, owner: str, source: list[str], **fields) -> tuple[str, bool]:
    """Return (batch id, created). A repeated request key returns the original batch."""
    batch_id, now = str(uuid.uuid4()), datetime.now(UTC)
    with engine.begin() as c:
        c.exec_driver_sql("BEGIN IMMEDIATE")  # Serialise the duplicate and limit checks with the insert.
        existing = c.scalar(
            sa.select(batches.c.id).where(batches.c.owner == owner, batches.c.request_key == fields["request_key"])
        )
        if existing:
            return existing, False
        if fields["mode"] == "live":
            recent = sa.select(sa.func.count()).where(
                live_usage.c.owner == owner, live_usage.c.created_at > timestamp(now - timedelta(days=1))
            )
            if (c.scalar(recent) or 0) >= LIVE_BATCHES_PER_DAY:
                raise LimitReached
            c.execute(live_usage.insert().values(batch_id=batch_id, owner=owner, created_at=timestamp(now)))
        c.execute(
            batches.insert().values(
                id=batch_id, owner=owner, created_at=timestamp(now), state="processing", row_count=len(source), **fields
            )
        )
        c.execute(
            updates.insert(),
            [
                {
                    "id": str(uuid.uuid4()),
                    "batch_id": batch_id,
                    "position": position,
                    "raw": raw,
                    "attempts": "[]",
                    "injection_warning": int(has_injection(raw)),
                    "reported_days": self_reported_days(raw),
                    "repeated": "[]",
                    "state": "pending",
                }
                for position, raw in enumerate(source)
            ],
        )
    return batch_id, True


def pending_rows(engine: sa.Engine, batch_id: str) -> list[tuple[str, str]]:
    query = sa.select(updates.c.id, updates.c.raw).where(updates.c.batch_id == batch_id).order_by(updates.c.position)
    with engine.connect() as c:
        return [(row.id, row.raw) for row in c.execute(query)]


def blocker_history(engine: sa.Engine, owner: str, mode: str, before: str) -> set[tuple[str, str, str]]:
    query = (
        sa.select(updates.c.data)
        .join(batches)
        .where(
            batches.c.owner == owner,
            batches.c.mode == mode,
            batches.c.report_date < before,
            updates.c.data.is_not(None),
        )
        .order_by(batches.c.report_date.desc(), batches.c.created_at.desc())
        .limit(HISTORY_LIMIT)
    )
    with engine.connect() as c:
        records = [Extraction.model_validate_json(data) for data in c.scalars(query)]
    return {blocker_key(r, b) for r in records for b in r.blockers}


def save_row(engine: sa.Engine, row_id: str, result: RowResult, repeated: list[str]) -> None:
    values = {
        "data": result.data.model_dump_json() if result.data else None,
        "error": result.error,
        "attempts": json.dumps(result.attempts),
        "repeated": json.dumps(repeated, ensure_ascii=False),
        "state": "validated" if result.data else "failed",
    }
    ending = " (the retry worked)" if result.data else ""
    failures = [
        f"Attempt {a['attempt']}: {a['outcome']}{ending}" for a in result.attempts if a["outcome"] != "validated"
    ]
    if result.error and not failures:
        failures = [result.error]
    with engine.begin() as c:
        c.execute(updates.update().where(updates.c.id == row_id).values(values))
        for message in failures:
            # Selecting from the row writes nothing if its batch was deleted meanwhile.
            entry = (
                sa.select(
                    sa.literal(timestamp()), batches.c.owner, batches.c.id, updates.c.position + 1, sa.literal(message)
                )
                .join_from(updates, batches)
                .where(updates.c.id == row_id)
            )
            c.execute(logs.insert().from_select(["created_at", "owner", "batch_id", "row_number", "message"], entry))


def finish_batch(engine: sa.Engine, batch_id: str, failed: int, total: int) -> None:
    state = "failed" if failed == total else "partial" if failed else "completed"
    with engine.begin() as c:
        c.execute(batches.update().where(batches.c.id == batch_id).values(state=state))


def _present(batch: sa.Row, rows: list[sa.Row]) -> dict:
    attempts = [a for r in rows for a in json.loads(r.attempts)]
    stale = batch.state == "processing" and batch.created_at < timestamp(datetime.now(UTC) - STALE_AFTER)
    public = ("id", "report_date", "created_at", "mode", "provider", "model", "billing", "row_count")
    return {
        **{name: getattr(batch, name) for name in public},
        "state": "interrupted" if stale else batch.state,
        "valid_count": sum(r.state == "validated" for r in rows),
        "failed_count": sum(r.state == "failed" for r in rows),
        **usage_total(attempts, batch.mode, batch.input_rate, batch.output_rate),
    }


def read_batch(engine: sa.Engine, batch_id: str, owner: str) -> dict | None:
    with engine.connect() as c:
        batch = c.execute(batches.select().where(batches.c.id == batch_id, batches.c.owner == owner)).first()
        if batch is None:
            return None
        rows = list(c.execute(updates.select().where(updates.c.batch_id == batch_id).order_by(updates.c.position)))
    return {
        **_present(batch, rows),
        "rows": [
            {
                "id": r.id,
                "position": r.position,
                "raw": r.raw,
                "data": json.loads(r.data) if r.data else None,
                "error": r.error,
                "attempts": json.loads(r.attempts),
                "injection_warning": bool(r.injection_warning),
                "reported_days": r.reported_days,
                "repeated": json.loads(r.repeated),
                "state": r.state,
            }
            for r in rows
        ],
    }


def list_batches(engine: sa.Engine, owner: str, limit: int = 50) -> list[dict]:
    newest = batches.select().where(batches.c.owner == owner).order_by(batches.c.created_at.desc()).limit(limit)
    with engine.connect() as c:
        found = list(c.execute(newest))
        rows: dict[str, list] = {b.id: [] for b in found}
        columns = sa.select(updates.c.batch_id, updates.c.state, updates.c.attempts)
        for r in c.execute(columns.where(updates.c.batch_id.in_(rows))):
            rows[r.batch_id].append(r)
    shown = [_present(b, rows[b.id]) for b in found]
    for batch, view in zip(found, shown, strict=True):
        if batch.state == "processing" and view["state"] == "interrupted":
            _record_interruption(engine, batch)
    return shown


def _record_interruption(engine: sa.Engine, batch: sa.Row) -> None:
    unfinished = batches.c.id == batch.id, batches.c.state == "processing"
    with engine.begin() as c:
        if c.execute(batches.update().where(*unfinished).values(state="interrupted")).rowcount:
            message = "Batch was interrupted before it finished. Import its unfinished rows again"
            c.execute(
                logs.insert().values(created_at=timestamp(), owner=batch.owner, batch_id=batch.id, message=message)
            )


def delete_batch(engine: sa.Engine, batch_id: str, owner: str) -> bool:
    with engine.begin() as c:
        return c.execute(batches.delete().where(batches.c.id == batch_id, batches.c.owner == owner)).rowcount > 0
