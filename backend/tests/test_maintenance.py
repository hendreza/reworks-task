import sqlite3
from pathlib import Path

import pytest
from conftest import OWNER, batch, migrate

from eod import maintenance, store
from eod.samples import SAMPLE_RESULTS, SAMPLE_ROWS


def test_backup_of_a_live_wal_database_restores_elsewhere(client, database, tmp_path):
    batch_id = client.post("/api/batches", json=batch()).json()["id"]
    assert Path(f"{database}-wal").stat().st_size > 0  # The app still has it open; data sits in the WAL.
    copy = maintenance.backup(database, tmp_path / "backups", keep=2)
    client.delete(f"/api/batches/{batch_id}", headers={"Content-Type": "application/json"})

    target = tmp_path / "restored.sqlite"
    assert maintenance.restore(copy, target) is None
    assert maintenance.counts(target) == [(OWNER, 1, 6)]
    engine = store.make_engine(target)
    assert [r["raw"] for r in store.read_batch(engine, batch_id, OWNER)["rows"]] == SAMPLE_ROWS
    engine.dispose()


def test_restore_keeps_the_replaced_database(client, database, tmp_path):
    empty = maintenance.backup(database, tmp_path / "backups", keep=2)
    client.post("/api/batches", json=batch())
    client.__exit__(None, None, None)
    previous = maintenance.restore(empty, database)
    client.__enter__()
    assert maintenance.counts(database) == []
    assert maintenance.counts(previous) == [(OWNER, 1, 6)]


def test_a_failed_backup_is_logged_in_the_database(database, tmp_path, monkeypatch):
    monkeypatch.setenv("REWORKS_DB", str(database))
    monkeypatch.setenv("REWORKS_OWNER", OWNER)
    monkeypatch.setattr("sys.argv", ["maintenance", "backup", "--dir", str(tmp_path / "x"), "--keep", "0"])
    with pytest.raises(SystemExit):
        maintenance.main()
    with sqlite3.connect(database) as c:
        assert c.execute("SELECT owner, message FROM logs").fetchall() == [
            (OWNER, "backup failed: --keep must be at least 1")
        ]
    damaged = tmp_path / "damaged.sqlite"
    damaged.write_bytes(b"not a database" * 100)
    monkeypatch.setenv("REWORKS_DB", str(damaged))
    with pytest.raises(SystemExit, match="backup failed"):
        maintenance.main()


def test_backup_history_is_bounded_and_failures_leave_nothing_behind(database, tmp_path):
    folder = tmp_path / "backups"
    made = [maintenance.backup(database, folder, keep=3) for _ in range(5)]
    assert sorted(folder.iterdir()) == made[-3:]
    damaged = tmp_path / "damaged.sqlite"
    damaged.write_bytes(b"not a database" * 100)
    with pytest.raises((sqlite3.Error, ValueError)):
        maintenance.backup(damaged, folder, keep=3)
    with pytest.raises((sqlite3.Error, ValueError)):
        maintenance.restore(damaged, database)
    assert sorted(folder.iterdir()) == made[-3:]


@pytest.fixture
def legacy(tmp_path):
    """A D1-shaped database built from the original migration, with two owners."""
    path = tmp_path / "d1.sqlite"
    c = sqlite3.connect(path)
    c.executescript((Path(__file__).parent / "legacy_d1_schema.sql").read_text())
    for number, (owner, mode) in enumerate([("chatgpt-1", "live"), ("chatgpt-1", "demo"), ("chatgpt-2", "demo")]):
        c.execute(
            "INSERT INTO batches VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                f"b{number}",
                owner,
                f"k{number}",
                "2026-12-18",
                "2026-12-18T10:00:00.000Z",
                mode,
                "gemini",
                "m",
                "partial",
                7,
                None,
                None,
            ),
        )
        for position, raw in enumerate([*SAMPLE_ROWS, 'bad; row\'s "text"']):
            data = SAMPLE_RESULTS[position].model_dump_json() if position < 6 else None
            c.execute(
                "INSERT INTO updates VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                (
                    f"b{number}u{position}",
                    f"b{number}",
                    position,
                    raw,
                    data,
                    None if data else "failed",
                    "[]",
                    0,
                    None,
                    "[]",
                    "validated" if data else "failed",
                ),
            )
    c.commit()
    yield c, path
    c.close()


@pytest.mark.parametrize("kind", ["sqlite", "sql"])
def test_import_maps_one_owner_and_reports_the_rest(legacy, database, tmp_path, kind):
    source, path = legacy
    if kind == "sql":
        path = tmp_path / "export.sql"
        path.write_text("PRAGMA defer_foreign_keys=TRUE;\n" + "\n".join(source.iterdump()), "utf-8")
    result = maintenance.import_d1(path, database, "chatgpt-1", OWNER)
    assert result == {"batches": 2, "updates": 14, "skipped_batches_by_owner": {"chatgpt-2": 1}}
    assert maintenance.counts(database) == [(OWNER, 2, 14)]
    engine = store.make_engine(database)
    live = store.read_batch(engine, "b0", OWNER)
    assert [r["raw"] for r in live["rows"]][:6] == SAMPLE_ROWS
    assert (live["billing"], store.read_batch(engine, "b1", OWNER)["billing"]) == ("unknown", "demo")
    engine.dispose()
    with pytest.raises(store.sa.exc.IntegrityError):
        maintenance.import_d1(path, database, "chatgpt-1", OWNER)
    assert maintenance.counts(database) == [(OWNER, 2, 14)]


@pytest.mark.parametrize(
    "damage",
    [
        "DELETE FROM updates WHERE id = 'b0u3'",
        "DELETE FROM batches WHERE id = 'b2'",
        "UPDATE updates SET raw = '' WHERE id = 'b0u1'",
        "UPDATE updates SET data = '{}' WHERE id = 'b0u1'",
        "UPDATE updates SET data = NULL WHERE id = 'b0u1'",
    ],
)
def test_import_of_a_damaged_export_changes_nothing(legacy, database, damage):
    source, path = legacy
    source.execute(damage)
    source.commit()
    with pytest.raises(ValueError):
        maintenance.import_d1(path, database, "chatgpt-1", OWNER)
    assert maintenance.counts(database) == []


def test_import_requires_a_known_owner_and_cannot_attach_files(legacy, database, tmp_path):
    with pytest.raises(ValueError, match="chatgpt-1"):
        maintenance.import_d1(legacy[1], database, "nobody", OWNER)
    hostile = tmp_path / "hostile.sql"
    hostile.write_text(f"ATTACH DATABASE '{tmp_path / 'created.sqlite'}' AS x;")
    with pytest.raises(sqlite3.DatabaseError):
        maintenance.import_d1(hostile, database, "chatgpt-1", OWNER)
    assert not (tmp_path / "created.sqlite").exists()


def test_command_line_reports_failure_without_quoting_source_text(legacy, tmp_path, monkeypatch, capsys):
    source, path = legacy
    source.execute("UPDATE updates SET data = json_object('contractor', 'Private Person') WHERE id = 'b0u1'")
    source.commit()
    monkeypatch.setenv("REWORKS_DB", str(migrate(tmp_path / "cli.sqlite")))
    monkeypatch.setattr(
        "sys.argv", ["maintenance", "import-d1", str(path), "--from-owner", "chatgpt-1", "--to-owner", OWNER]
    )
    with pytest.raises(SystemExit) as stopped:
        maintenance.main()
    assert "import-d1 failed" in str(stopped.value) and "Private Person" not in str(stopped.value)
