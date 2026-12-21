import json
import sqlite3
import threading
from concurrent.futures import ThreadPoolExecutor

import httpx
import pytest
import sqlalchemy as sa
from conftest import FREE, OWNER, PAID_KEYS, batch, gemini_reply, source_of
from pydantic import ValidationError

from eod import store
from eod.api import create_app
from eod.domain import Extraction
from eod.samples import SAMPLE_RESULTS, SAMPLE_ROWS


def post(client, **override):
    return client.post("/api/batches", json=batch(**override))


def repeats(response):
    return sum(bool(r["repeated"]) for r in response.json()["rows"])


@pytest.mark.parametrize(
    "headers",
    [
        {},
        {"X-Reworks-Owner": "someone-else"},
        {"oai-authenticated-user-id": OWNER},
        [("X-Reworks-Owner", OWNER), ("X-Reworks-Owner", "someone-else")],
    ],
)
def test_requests_without_the_proxy_identity_are_rejected(client, headers):
    for method, path in [
        ("GET", "/api/config"),
        ("GET", "/api/batches"),
        ("POST", "/api/batches"),
        ("GET", "/api/batches/x"),
    ]:
        request = httpx.Request(method, f"https://app.test{path}", headers=headers)
        assert client.send(request).status_code == 401


def test_app_refuses_to_start_without_an_owner():
    with pytest.raises(RuntimeError, match="REWORKS_OWNER"):
        create_app({"REWORKS_DB": "unused.sqlite"})


def test_health_is_open_and_says_nothing_else(client):
    response = client.get("/api/health", headers={"X-Reworks-Owner": ""})
    assert (response.status_code, response.json()) == (200, {"status": "ok"})
    assert client.get("/openapi.json").status_code == 404


def test_config_describes_providers_without_secrets(client_for):
    response = client_for({**FREE, **PAID_KEYS}).get("/api/config")
    body = response.json()
    assert body["active_provider"] == "gemini"
    assert [(p["id"], p["status"], p["paid"]) for p in body["providers"]] == [
        ("gemini", "ready", False),
        ("openai", "paid_disabled", True),
        ("claude", "paid_disabled", True),
    ]
    assert body["providers"][0]["models"] == ["free-model", "other-free-model"]
    assert not any(key in response.text for key in ("test-key-not-real", "openai-test", "claude-test"))
    assert response.headers["cache-control"] == "private, no-store"


def test_sample_batch_is_stored_and_survives_a_restart(client_for, provider):
    first = post(client_for())
    body = first.json()
    assert first.status_code == 201
    assert (body["state"], body["valid_count"], body["cost_usd"], body["billing"]) == ("completed", 6, 0, "demo")
    assert [r["raw"] for r in body["rows"]] == SAMPLE_ROWS
    assert body["rows"][4]["injection_warning"] and body["rows"][2]["reported_days"] == 3
    restarted = client_for()
    assert restarted.get(f"/api/batches/{body['id']}").json() == body
    assert provider.calls == []


def test_csv_upload(client):
    text = "EOD update\n" + "\n".join(f'"{r}"' for r in SAMPLE_ROWS)
    assert post(client, text=text, format="csv").json()["valid_count"] == 6
    wrong = post(client, format="csv")
    assert (wrong.status_code, wrong.json()["error"]) == (422, "CSV needs a header named EOD update")


def test_repeated_request_key_returns_the_original(client, provider):
    body = batch(mode="live")
    first, again = (client.post("/api/batches", json=body) for _ in range(2))
    assert (first.status_code, again.status_code) == (201, 200)
    assert first.json()["id"] == again.json()["id"]
    assert len(client.get("/api/batches").json()["batches"]) == 1
    assert len(provider.calls) == 6


def test_every_query_is_scoped_to_the_owner(client, database):
    batch_id = post(client).json()["id"]
    engine = store.make_engine(database)
    assert store.read_batch(engine, batch_id, "other") is None
    assert store.list_batches(engine, "other") == []
    assert store.delete_batch(engine, batch_id, "other") is False
    assert store.blocker_history(engine, "other", "demo", "2027-01-01") == set()
    assert store.read_batch(engine, batch_id, OWNER)
    with engine.begin() as c:
        c.execute(store.batches.update().values(owner="other"))
    engine.dispose()
    assert client.get(f"/api/batches/{batch_id}").status_code == 404
    assert client.delete(f"/api/batches/{batch_id}", headers={"Content-Type": "application/json"}).status_code == 404
    assert client.get("/api/batches").json()["batches"] == []


def test_cross_site_writes_are_rejected(client):
    for headers in (
        {"Origin": "https://elsewhere.test"},
        {"Origin": "http://app.test"},
        {"Sec-Fetch-Site": "cross-site"},
    ):
        assert client.post("/api/batches", json=batch(), headers=headers).status_code == 403
    assert client.post("/api/batches", content="{}", headers={"Content-Type": "text/plain"}).status_code == 415
    assert client.post("/api/batches", json=batch(), headers={"Origin": "https://app.test"}).status_code == 201


@pytest.mark.parametrize(
    ("content", "status"),
    [
        ("x" * 100_001, 413),
        ("not json", 400),
        (b'{"text": "\xff"}', 400),
        (json.dumps(batch(report_date="2026-02-30")), 422),
        (json.dumps(batch(request_key="not-a-uuid")), 422),
        (json.dumps(batch(unexpected=1)), 422),
        (json.dumps(batch(text=" \n ")), 422),
        (json.dumps(batch(text="x\n" * 51)), 422),
    ],
)
def test_bad_requests(client, content, status):
    response = client.post("/api/batches", content=content, headers={"Content-Type": "application/json"})
    assert response.status_code == status and response.json()["error"]


def test_one_bad_row_does_not_lose_the_others(client, provider):
    demo = post(client, text=SAMPLE_ROWS[0] + "\nunknown text").json()
    assert (demo["state"], demo["valid_count"], demo["failed_count"]) == ("partial", 1, 1)
    live = post(client, mode="live", text="malformed\n" + SAMPLE_ROWS[0]).json()
    assert (live["state"], live["valid_count"], live["failed_count"]) == ("partial", 1, 1)
    assert len(live["rows"][0]["attempts"]) == 2 and live["input_tokens"] == 300
    assert post(client, text="unknown text").json()["state"] == "failed"


def test_live_batch_uses_the_provider_and_is_labelled_free_tier(client, provider):
    body = post(client, mode="live").json()
    assert (body["valid_count"], body["input_tokens"], body["output_tokens"]) == (6, 600, 300)
    assert (body["billing"], body["cost_usd"], body["provider"], body["model"]) == (
        "free-tier",
        0,
        "gemini",
        "free-model",
    )
    assert sorted(source_of(r) for r in provider.calls) == sorted(SAMPLE_ROWS)
    chosen = post(client, mode="live", model="other-free-model").json()
    assert chosen["model"] == "other-free-model" and "/other-free-model:" in str(provider.calls[-1].url)


def test_free_only_mode_never_calls_a_paid_provider_or_unlisted_model(client_for, provider):
    client = client_for({**FREE, **PAID_KEYS})
    for name in ("openai", "claude"):
        response = post(client, mode="live", provider=name)
        assert response.status_code == 403 and "LLM_ALLOW_PAID" in response.json()["error"]
    assert post(client, mode="live", model="gemini-expensive").status_code == 422
    unconfirmed = post(client_for({**FREE, "GEMINI_FREE_TIER_CONFIRMED": "false"}), mode="live")
    assert unconfirmed.status_code == 503 and "GEMINI_FREE_TIER_CONFIRMED" in unconfirmed.json()["error"]
    no_key = client_for({})
    assert post(no_key, mode="live").status_code == 503
    assert post(no_key).status_code == 201
    assert provider.calls == []


def test_paid_provider_needs_the_server_switch_and_an_explicit_choice(client_for, provider):
    client = client_for(
        {
            **FREE,
            **PAID_KEYS,
            "LLM_ALLOW_PAID": "true",
            "OPENAI_INPUT_USD_PER_MILLION": "1",
            "OPENAI_OUTPUT_USD_PER_MILLION": "2",
        }
    )
    provider.answer = lambda _: httpx.Response(
        200,
        json={
            "choices": [{"message": {"content": SAMPLE_RESULTS[0].model_dump_json()}, "finish_reason": "stop"}],
            "usage": {"prompt_tokens": 1000, "completion_tokens": 500},
        },
    )
    body = post(client, mode="live", provider="openai", text=SAMPLE_ROWS[0]).json()
    assert (body["billing"], body["model"], body["cost_usd"]) == ("paid", "openai-model", 0.002)


def test_quota_failure_stops_the_batch_without_any_fallback(client_for, provider):
    client = client_for({**FREE, **PAID_KEYS, "LLM_ALLOW_PAID": "true"})
    done = threading.Event()

    def answer(request):
        if source_of(request) == SAMPLE_ROWS[0]:
            done.set()
            return provider.samples(request)
        return httpx.Response(429)

    provider.answer = answer
    body = post(client, mode="live", text="\n".join(SAMPLE_ROWS + [f"later {n}" for n in range(44)])).json()
    assert (body["state"], body["row_count"], body["valid_count"], body["failed_count"]) == ("partial", 50, 1, 49)
    assert done.is_set() and len(provider.calls) <= 4
    assert {r.url.host for r in provider.calls} == {"generativelanguage.googleapis.com"}
    assert {str(r.url).split("/")[-1] for r in provider.calls} == {"free-model:generateContent"}
    errors = [r["error"] for r in body["rows"][1:]]
    assert all("quota" in e for e in errors) and sum(e.startswith("Not sent") for e in errors) >= 46
    assert client.get("/api/config").json()["providers"][0]["status"] == "rate_limited"
    provider.answer = provider.samples
    assert post(client, mode="live").json()["state"] == "completed"
    assert client.get("/api/config").json()["providers"][0]["status"] == "ready"


def test_extractions_are_independent_and_at_most_three_at_once(client_for, provider, monkeypatch):
    import asyncio

    running, peak = 0, 0

    async def slow(_transport, request):
        nonlocal running, peak
        running += 1
        peak = max(peak, running)
        await asyncio.sleep(0.01)
        running -= 1
        return gemini_reply(SAMPLE_RESULTS[0].model_dump_json())

    monkeypatch.setattr(httpx.MockTransport, "handle_async_request", slow)
    assert post(client_for(), mode="live", text="row\n" * 20).json()["valid_count"] == 20
    assert peak == 3


def test_daily_limit_survives_deletion(client):
    ids = [post(client, mode="live", text=SAMPLE_ROWS[0]).json()["id"] for _ in range(10)]
    for batch_id in ids:
        assert client.delete(f"/api/batches/{batch_id}", headers={"Content-Type": "application/json"}).json() == {
            "deleted": True
        }
    assert client.get("/api/batches").json()["batches"] == []
    limited = post(client, mode="live")
    assert limited.status_code == 429 and "Daily limit" in limited.json()["error"]
    assert post(client).status_code == 201


def test_daily_limit_and_request_keys_hold_under_concurrency(database):
    engine = store.make_engine(database)
    fields = {"report_date": "2026-12-19", "mode": "live", "provider": "gemini", "model": "m", "billing": "free-tier"}

    def create(key):
        try:
            return store.create_batch(engine, OWNER, ["row"], request_key=key, **fields)
        except store.LimitReached:
            return None

    with ThreadPoolExecutor(12) as pool:
        same = list(pool.map(create, ["same"] * 12))
        assert len({r[0] for r in same}) == 1 and sum(r[1] for r in same) == 1
        made = [r for r in pool.map(create, [f"key {n}" for n in range(30)]) if r]
    assert len(made) == 9
    engine.dispose()


def test_repeat_blockers_need_an_earlier_report_date_and_the_same_mode(client):
    assert repeats(post(client, report_date="2026-12-19")) == 0
    assert repeats(post(client, report_date="2026-12-19")) == 0
    assert repeats(post(client, report_date="2026-12-20")) == 3
    assert repeats(post(client, report_date="2026-12-20", mode="live")) == 0
    assert repeats(post(client, report_date="2026-12-18")) == 0


def test_client_summary_uses_only_that_client(client):
    batch_id = post(client).json()["id"]
    body = client.post(f"/api/batches/{batch_id}/summary", json={"client": "Bright ABA"}).json()
    assert "Thandi M" in body["summary"] and "Lerato" in body["summary"] and "Naledi" not in body["summary"]
    assert body["needs_review"] is True
    assert client.post(f"/api/batches/{batch_id}/summary", json={"client": "Nobody"}).status_code == 404


def test_delete_cascades(client, database):
    batch_id = post(client).json()["id"]
    assert client.delete(f"/api/batches/{batch_id}", headers={"Content-Type": "application/json"}).status_code == 200
    assert client.get(f"/api/batches/{batch_id}").status_code == 404
    with sqlite3.connect(database) as c:
        assert c.execute("SELECT COUNT(*) FROM updates").fetchone()[0] == 0


def test_stale_processing_batches_are_reported_as_interrupted(database):
    engine = store.make_engine(database)
    fields = {"report_date": "2026-12-19", "mode": "demo", "provider": "fixture", "model": "m", "billing": "demo"}
    batch_id, _ = store.create_batch(engine, OWNER, ["row"], request_key="k", **fields)
    assert store.read_batch(engine, batch_id, OWNER)["state"] == "processing"
    with engine.begin() as c:
        c.execute(sa.update(store.batches).values(created_at="2026-12-19T00:00:00.000Z"))
    assert store.read_batch(engine, batch_id, OWNER)["state"] == "interrupted"
    engine.dispose()


def test_unexpected_errors_are_generic(client_for, database, monkeypatch):
    client = client_for()
    monkeypatch.setattr(store, "list_batches", lambda *_: 1 / 0)
    client._transport.raise_server_exceptions = False
    response = client.get("/api/batches")
    assert response.status_code == 500 and "division" not in response.text
    assert [m for *_, m in logged(database)] == ["GET /api/batches (500): Unexpected ZeroDivisionError"]


def test_errors_that_reach_the_log_do_not_quote_updates(database):
    engine = store.make_engine(database)
    with pytest.raises(sa.exc.OperationalError) as sql, engine.begin() as c:
        c.execute(sa.text("INSERT INTO missing VALUES (:raw)"), {"raw": "private update"})
    with pytest.raises(ValidationError) as schema:
        Extraction.model_validate({"contractor": ["private update"]})
    assert "private update" not in f"{sql.value}{schema.value}"
    engine.dispose()


def logged(database):
    with sqlite3.connect(database) as c:
        return c.execute("SELECT owner, batch_id, row_number, message FROM logs ORDER BY id").fetchall()


def test_successes_are_not_logged(client, database):
    batch_id = post(client).json()["id"]
    assert post(client, mode="live").json()["state"] == "completed"
    client.get("/api/batches"), client.get(f"/api/batches/{batch_id}")
    assert logged(database) == []


def test_failed_updates_are_logged_without_their_text_and_outlive_the_batch(client, database, provider):
    replies = iter([httpx.Response(503), gemini_reply(SAMPLE_RESULTS[0].model_dump_json())])
    provider.answer = lambda r: gemini_reply("bad") if "private" in source_of(r) else next(replies)
    live = post(client, mode="live", text=SAMPLE_ROWS[0] + "\nprivate words").json()["id"]
    demo = post(client, text="private words").json()["id"]
    client.delete(f"/api/batches/{live}", headers={"Content-Type": "application/json"})
    bad = "Output failed JSON/schema validation"
    assert sorted(logged(database)[:3]) == [
        (OWNER, live, 1, "Attempt 1: Provider request failed (HTTP 503) (the retry worked)"),
        (OWNER, live, 2, f"Attempt 1: {bad}"),
        (OWNER, live, 2, f"Attempt 2: {bad}"),
    ]
    assert logged(database)[3][:3] == (OWNER, demo, 1) and len(logged(database)) == 4
    assert "private" not in str(logged(database))


def test_refused_requests_are_logged_for_the_owner_only(client, database):
    post(client, format="csv", text="wrong\nprivate words")
    client.get("/api/batches", headers={"X-Reworks-Owner": "someone-else"})
    client.get("/api/unknown", headers={"X-Reworks-Owner": "someone-else"})
    message = "POST /api/batches (422): CSV needs a header named EOD update"
    assert logged(database) == [(OWNER, None, None, message)]


def test_an_interrupted_batch_is_logged_once(client, database):
    batch_id = post(client).json()["id"]
    with sqlite3.connect(database) as c:
        c.execute("UPDATE batches SET state = 'processing', created_at = '2026-12-19T00:00:00.000Z'")
    states = [client.get("/api/batches").json()["batches"][0]["state"] for _ in range(2)]
    assert states == ["interrupted", "interrupted"]
    assert [(b, "interrupted" in m) for _, b, _, m in logged(database)] == [(batch_id, True)]


def test_a_logging_problem_does_not_replace_the_real_answer(client, database):
    with sqlite3.connect(database) as c:
        c.execute("DROP TABLE logs")
    assert post(client, format="csv", text="wrong").json()["error"] == "CSV needs a header named EOD update"
