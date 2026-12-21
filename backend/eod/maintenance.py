"""Operator commands: python -m eod.maintenance {check-config,backup,restore,counts,import-d1}"""

import argparse
import json
import os
import sqlite3
import sys
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path

from . import store
from .domain import Extraction
from .providers import LABELS, load_provider


def _check(path: Path) -> None:
    with closing(sqlite3.connect(path)) as c:
        if (
            c.execute("PRAGMA integrity_check").fetchone()[0] != "ok"
            or c.execute("PRAGMA foreign_key_check").fetchone()
        ):
            raise ValueError(f"{path} failed its integrity check")
        c.execute("SELECT version_num FROM alembic_version").fetchone()


def _copy(source: Path, target: Path) -> None:
    """Consistent, verified, atomic copy. Safe while the app is writing to a WAL database."""
    if not source.is_file():
        raise ValueError(f"{source} does not exist")
    partial = target.with_name(target.name + ".partial")
    partial.unlink(missing_ok=True)
    try:
        with closing(sqlite3.connect(source)) as a, closing(sqlite3.connect(partial)) as b:
            a.backup(b)
            b.execute("PRAGMA journal_mode = DELETE")  # One self-contained file.
        _check(partial)
        with partial.open("rb") as f:
            os.fsync(f.fileno())
        os.replace(partial, target)
    finally:
        partial.unlink(missing_ok=True)


def backup(database: Path, directory: Path, keep: int) -> Path:
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    target = directory / f"reworks-{datetime.now(UTC):%Y%m%dT%H%M%S%fZ}.sqlite"
    _copy(database, target)
    for old in sorted(directory.glob("reworks-*.sqlite"))[:-keep]:
        old.unlink()
    return target


def restore(source: Path, database: Path) -> Path | None:
    """Replace the database with a backup. Stop the app first. Returns a copy of what was replaced."""
    _check(source)
    previous = None
    if database.exists():
        previous = database.with_name(f"{database.name}.before-restore-{datetime.now(UTC):%Y%m%dT%H%M%SZ}")
        _copy(database, previous)
    for suffix in ("-wal", "-shm"):
        database.with_name(database.name + suffix).unlink(missing_ok=True)
    _copy(source, database)
    return previous


def counts(database: Path) -> list[tuple]:
    with closing(sqlite3.connect(database)) as c:
        return c.execute(
            "SELECT b.owner, COUNT(DISTINCT b.id), COUNT(u.id) FROM batches b"
            " LEFT JOIN updates u ON u.batch_id = b.id GROUP BY b.owner ORDER BY b.owner"
        ).fetchall()


def import_d1(source: Path, database: Path, from_owner: str, to_owner: str) -> dict:
    """Copy one owner's batches from a D1 export (.sql dump or SQLite file). All or nothing."""
    if source.suffix == ".sql":
        old = sqlite3.connect(":memory:")
        old.set_authorizer(
            lambda action, *_: sqlite3.SQLITE_DENY if action == sqlite3.SQLITE_ATTACH else sqlite3.SQLITE_OK
        )
        old.executescript(source.read_text("utf-8"))
    else:
        old = sqlite3.connect(f"{source.resolve().as_uri()}?mode=ro", uri=True)
    engine = store.make_engine(database)
    try:
        with closing(old):
            old.row_factory = sqlite3.Row
            owners = {r["owner"]: r["n"] for r in old.execute("SELECT owner, COUNT(*) n FROM batches GROUP BY owner")}
            if from_owner not in owners:
                raise ValueError(f"No batches for that owner. Owners in this export: {sorted(owners)}")
            if old.execute("SELECT 1 FROM updates WHERE batch_id NOT IN (SELECT id FROM batches)").fetchone():
                raise ValueError("The export has updates without a batch")
            batches = [dict(r) for r in old.execute("SELECT * FROM batches WHERE owner = ?", (from_owner,))]
            updates = [
                dict(r)
                for r in old.execute(
                    "SELECT u.* FROM updates u JOIN batches b ON b.id = u.batch_id WHERE b.owner = ?", (from_owner,)
                )
            ]
        sizes = {b["id"]: 0 for b in batches}
        for row in updates:
            sizes[row["batch_id"]] += 1
            if not row["raw"] or row["state"] not in ("pending", "validated", "failed"):
                raise ValueError(f"Update {row['id']} has no source text or an unknown state")
            if (row["state"] == "validated") != (row["data"] is not None):
                raise ValueError(f"Update {row['id']} state does not match its data")
            if row["data"]:
                Extraction.model_validate_json(row["data"])
            json.loads(row["attempts"]), json.loads(row["repeated"])
        for batch in batches:
            if sizes[batch["id"]] != batch["row_count"]:
                raise ValueError(
                    f"Batch {batch['id']} should have {batch['row_count']} rows, found {sizes[batch['id']]}"
                )
            batch["owner"] = to_owner
            batch["billing"] = "demo" if batch["mode"] == "demo" else "unknown"
        live = [
            {"batch_id": b["id"], "owner": to_owner, "created_at": b["created_at"]}
            for b in batches
            if b["mode"] == "live"
        ]
        with engine.begin() as c:  # An id or request key that already exists aborts the whole import.
            c.execute(store.batches.insert(), batches)
            c.execute(store.updates.insert(), updates)
            if live:
                c.execute(store.live_usage.insert(), live)
            saved = {r.id: r.raw for r in c.execute(store.sa.select(store.updates.c.id, store.updates.c.raw))}
            if any(saved.get(row["id"]) != row["raw"] for row in updates):
                raise ValueError("Imported source text does not match the export")
    finally:
        engine.dispose()
    skipped = {o: n for o, n in owners.items() if o != from_owner}
    return {"batches": len(batches), "updates": len(updates), "skipped_batches_by_owner": skipped}


def main() -> None:
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("check-config")
    commands.add_parser("counts")
    p = commands.add_parser("backup")
    p.add_argument("--dir", type=Path, required=True)
    p.add_argument("--keep", type=int, default=7)
    p = commands.add_parser("restore")
    p.add_argument("backup", type=Path)
    p = commands.add_parser("import-d1")
    p.add_argument("export", type=Path)
    p.add_argument("--from-owner", required=True)
    p.add_argument("--to-owner", required=True)
    args = parser.parse_args()
    try:
        database = Path(os.environ["REWORKS_DB"])
        if args.command == "check-config":
            from .api import create_app

            create_app()
            for name in LABELS:
                p_ = load_provider(os.environ, name)
                print(f"{name}: {p_.status} — {p_.note}")
        elif args.command == "counts":
            for owner, batches, updates in counts(database):
                print(f"{owner}: {batches} batches, {updates} updates")
        elif args.command == "backup":
            if args.keep < 1:
                raise ValueError("--keep must be at least 1")
            print(backup(database, args.dir, args.keep))
        elif args.command == "restore":
            print(f"Restored {args.backup}. Replaced database kept at: {restore(args.backup, database)}")
        else:
            print(json.dumps(import_d1(args.export, database, args.from_owner, args.to_owner)))
    except KeyError as error:
        sys.exit(f"Missing setting: {error}")
    except (RuntimeError, ValueError, OSError, sqlite3.Error, store.sa.exc.SQLAlchemyError) as error:
        # Validation errors quote their input; report the kind only, never source text.
        message = (
            f"{args.command} failed: {error if type(error) in (ValueError, RuntimeError) else type(error).__name__}"
        )
        if args.command == "backup" and database.is_file():  # Runs unattended, so leave a trace.
            store.add_log(store.make_engine(database), os.environ.get("REWORKS_OWNER", ""), message)
        sys.exit(message)


if __name__ == "__main__":
    main()
