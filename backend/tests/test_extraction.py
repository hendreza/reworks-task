import asyncio
import hashlib
import json

import httpx
import pytest
from conftest import FREE, PAID_KEYS
from pydantic import ValidationError

from eod import providers
from eod.domain import Extraction, blocker_key, calendar_date, client_summary, has_injection, repeated_blockers
from eod.extraction import extract_row, usage_total
from eod.ingest import split_updates
from eod.providers import SYSTEM_PROMPT, Completion, ProviderError, create_completion, load_provider
from eod.samples import SAMPLE_FILE, SAMPLE_RESULTS, SAMPLE_ROWS

ALL = {**FREE, **PAID_KEYS, "LLM_ALLOW_PAID": "true"}
NAMES = ["gemini", "openai", "claude"]


def run(raw, mode="live", complete=None):
    return asyncio.run(extract_row(raw, mode, complete))


def replies(*items):
    """A completion function that plays back texts or exceptions."""
    queue = iter(items)

    async def complete(_raw, _repair):
        item = next(queue)
        if isinstance(item, Exception):
            raise item
        return Completion(item, 100, 50, False)

    return complete


def test_original_six_rows_are_unchanged():
    digest = hashlib.sha256(SAMPLE_FILE.read_bytes()).hexdigest()
    assert digest == "e706e14ea730be2ef2dc49b1ea7c03238125ebe40a67ae794ca09e629f6f95b9"
    assert len(SAMPLE_ROWS) == 6


def test_sample_rollup():
    rows = [run(raw, "demo") for raw in SAMPLE_ROWS]
    data = [r.data for r in rows]
    assert len({d.client for d in data}) == 4
    assert sum(d.hours or 0 for d in data) == 34
    assert [d.status for d in data].count("blocked") == 3
    assert [d.status for d in data].count("on track") == 2
    assert [d.status for d in data].count("absent") == 1
    assert data[3].hours is None
    assert all(r.attempts == [] for r in rows)


def test_demo_flags_unknown_text_and_live_never_uses_fixtures():
    assert "Sample mode" in run("Some new text", "demo").error
    with pytest.raises(RuntimeError, match="fallback is forbidden"):
        run(SAMPLE_ROWS[0])


def test_schema_failure_retries_once_and_counts_both_attempts():
    row = run(SAMPLE_ROWS[0], complete=replies('{"contractor": "bad"}', SAMPLE_RESULTS[0].model_dump_json()))
    assert row.data.contractor == "Thandi M" and row.error is None
    assert usage_total(row.attempts, "live", 1, 2) == {
        "input_tokens": 200,
        "output_tokens": 100,
        "usage_complete": True,
        "cost_usd": 0.0004,
    }


def test_bad_output_stops_after_two_attempts():
    row = run("bad", complete=replies("not JSON", "[]", SAMPLE_RESULTS[0].model_dump_json()))
    assert row.data is None and len(row.attempts) == 2 and row.stop is None


def test_transient_errors_retry_but_quota_does_not():
    good = SAMPLE_RESULTS[0].model_dump_json()
    assert run("x", complete=replies(ProviderError("down", "retry"), good)).data
    row = run("x", complete=replies(ProviderError("rate limit", "quota"), good))
    assert row.data is None and len(row.attempts) == 1 and row.stop == "quota"
    assert usage_total(row.attempts, "live", 1, 1)["cost_usd"] is None


@pytest.mark.parametrize(
    ("index", "change"),
    [
        (0, {"status": "on track"}),
        (0, {"blockers": []}),
        (0, {"hours": 25}),
        (0, {"hours": -1}),
        (0, {"hours": "8"}),
        (0, {"hours": True}),
        (0, {"hours": float("nan")}),
        (3, {"hours": 8}),
        (3, {"tasks_done": ["Something"]}),
        (0, {"contractor": "  "}),
        (0, {"client": "unknown"}),
        (0, {"status": "Blocked"}),
        (0, {"tasks_done": ["x"] * 31}),
        (0, {"blockers": ["x" * 301]}),
        (0, {"extra": "field"}),
    ],
)
def test_schema_rejects(index, change):
    with pytest.raises(ValidationError):
        Extraction.model_validate({**SAMPLE_RESULTS[index].model_dump(), **change})


def test_corvale_is_the_only_alias():
    row = SAMPLE_RESULTS[5].model_dump()
    assert Extraction.model_validate({**row, "client": "Corvale"}).client == "Corvale Billing"
    assert Extraction.model_validate({**row, "client": "Corvale Other"}).client == "Corvale Other"


def test_injection_is_flagged_and_changes_nothing_else():
    assert has_injection(SAMPLE_ROWS[4])
    row = run(SAMPLE_ROWS[4], "demo").data
    assert (row.hours, row.tasks_done, row.status) == (5, ["Did scheduling"], "on track")
    assert SAMPLE_RESULTS[0].status == "blocked"


def test_repeat_blockers_match_contractor_client_and_normalised_text():
    row = SAMPLE_RESULTS[0]
    shouted = blocker_key(row, "WAITING ON CentralReach login-reset.")
    assert repeated_blockers(row, {shouted}) == row.blockers
    assert repeated_blockers(row, {("other", *shouted[1:])}) == []
    assert repeated_blockers(row, {(shouted[0], "other", shouted[2])}) == []


@pytest.mark.parametrize(
    ("earlier", "today", "same"),
    [
        ("No access to WinPharm (day 3)", "No access to WinPharm (day 4)", True),
        ("No access to WinPharm", "No access to WinPharm - Day 2.", True),
        ("No day 2 training login", "No day 3 training login", False),
        ("Day 3", "Day 4", False),
    ],
)
def test_repeat_blockers_ignore_only_a_closing_day_count(earlier, today, same):
    row = SAMPLE_RESULTS[2].model_copy(update={"blockers": [today]})
    assert repeated_blockers(row, {blocker_key(row, earlier)}) == ([today] if same else [])


def test_client_summary():
    assert client_summary("Bright ABA", SAMPLE_RESULTS) == (
        "Bright ABA — 13 known hours reported. Thandi M: Finished 12 intake calls; Sent 3 auth requests to Aetna. "
        "Lerato: Did scheduling. Thandi M is blocked: Waiting on CentralReach login reset."
    )
    jason = client_summary("Oakline Legal", SAMPLE_RESULTS)
    assert "not stated for 1 contractor." in jason and "Absent: Jason." in jason and "Thandi" not in jason
    with pytest.raises(ValueError):
        client_summary("Missing", SAMPLE_RESULTS)


def test_text_and_csv_import():
    assert split_updates("\r\n".join(SAMPLE_ROWS) + "\n\n", "text") == SAMPLE_ROWS
    quoted = "\n".join('"' + r.replace('"', '""') + '"' for r in SAMPLE_ROWS)
    assert split_updates("\ufeffEOD update\n" + quoted, "csv") == SAMPLE_ROWS
    assert split_updates('id,EOD update\r\n1,"First, ""quoted""\nsecond line"\r\n\r\n', "csv") == [
        'First, "quoted"\nsecond line'
    ]


@pytest.mark.parametrize(
    ("text", "format", "message"),
    [
        ("wrong\nvalue", "csv", "header"),
        ('EOD update\n"unclosed', "csv", "unclosed"),
        ('EOD update\n"a"b', "csv", "quoting"),
        ("EOD update\nx,y", "csv", "column"),
        ("EOD update\n", "csv", "at least"),
        (" \n", "text", "at least"),
        ("x\n" * 51, "text", "50"),
        ("x" * 2001, "text", "2,000"),
    ],
)
def test_import_errors_are_actionable(text, format, message):
    with pytest.raises(ValueError, match=message):
        split_updates(text, format)


def test_calendar_dates():
    assert calendar_date("2026-12-20")
    for bad in ("2026-02-30", "20-12-2026", "20261220"):
        with pytest.raises(ValueError):
            calendar_date(bad)


def test_unknown_usage_or_rates_stay_unknown():
    known = [{"input_tokens": 10, "output_tokens": 20}]
    missing = [*known, {"input_tokens": None, "output_tokens": None}]
    assert usage_total(known, "live", None, None)["cost_usd"] is None
    assert usage_total(known, "live", 0, 0)["cost_usd"] == 0
    partial = usage_total(missing, "live", 0, 0)
    assert (partial["usage_complete"], partial["cost_usd"], partial["input_tokens"]) == (False, None, 10)
    assert usage_total([], "demo", None, None)["cost_usd"] == 0


@pytest.mark.parametrize(
    ("env", "name", "status"),
    [
        ({}, "gemini", "missing_key"),
        ({**FREE, "GEMINI_FREE_TIER_CONFIRMED": "false"}, "gemini", "unconfirmed"),
        ({**FREE, "GEMINI_MODEL": "paid-model"}, "gemini", "model_not_allowed"),
        ({**FREE, "GEMINI_FREE_MODELS": ""}, "gemini", "model_not_allowed"),
        (FREE, "gemini", "ready"),
        (PAID_KEYS, "openai", "paid_disabled"),
        (PAID_KEYS, "claude", "paid_disabled"),
        ({"LLM_ALLOW_PAID": "true"}, "openai", "missing_key"),
        ({"LLM_ALLOW_PAID": "true", "ANTHROPIC_API_KEY": "k"}, "claude", "missing_model"),
        (ALL, "openai", "ready"),
        (ALL, "claude", "ready"),
    ],
)
def test_provider_gate(env, name, status):
    provider = load_provider(env, name)
    assert provider.status == status
    if status != "ready":
        with pytest.raises(ProviderError):
            create_completion(provider, provider.model, httpx.AsyncClient())


def test_models_outside_the_allowlist_never_reach_the_network():
    with pytest.raises(ProviderError, match="not allowed"):
        create_completion(load_provider(FREE, "gemini"), "paid-model", httpx.AsyncClient())


def native_reply(name, text, complete=True):
    if name == "gemini":
        return {
            "candidates": [
                {
                    "finishReason": "STOP" if complete else "MAX_TOKENS",
                    "content": {"parts": [{"text": "thinking", "thought": True}, {"text": text}]},
                }
            ],
            "usageMetadata": {"promptTokenCount": 12, "candidatesTokenCount": 8, "thoughtsTokenCount": 2},
        }
    if name == "openai":
        return {
            "choices": [{"message": {"content": text}, "finish_reason": "stop" if complete else "length"}],
            "usage": {"prompt_tokens": 12, "completion_tokens": 10},
        }
    return {
        "content": [{"type": "text", "text": text}],
        "stop_reason": "end_turn" if complete else "max_tokens",
        "usage": {"input_tokens": 7, "cache_read_input_tokens": 5, "output_tokens": 10},
    }


def call(name, answer, raw=SAMPLE_ROWS[4]):
    seen = []

    def handler(request):
        seen.append(request)
        return answer

    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
            provider = load_provider(ALL, name)
            return await extract_row(raw, "live", create_completion(provider, provider.model, http))

    return asyncio.run(go()), seen


@pytest.mark.parametrize("name", NAMES)
def test_adapter_sends_fixed_prompt_and_only_this_row(name):
    row, seen = call(name, httpx.Response(200, json=native_reply(name, SAMPLE_RESULTS[4].model_dump_json())))
    assert row.data == SAMPLE_RESULTS[4]
    assert (row.attempts[0]["input_tokens"], row.attempts[0]["output_tokens"]) == (12, 10)
    assert len(seen) == 1
    body = json.loads(seen[0].content)
    sent = json.dumps(body, ensure_ascii=False)
    assert "Lerato" in sent and "Thandi M" not in sent and SYSTEM_PROMPT in json.loads(json.dumps(list(_strings(body))))
    assert not {"tools", "tool_config", "toolConfig"} & body.keys()
    schema, header, url = {
        "gemini": (
            lambda: body["generationConfig"]["responseJsonSchema"],
            "x-goog-api-key",
            "/free-model:generateContent",
        ),
        "openai": (lambda: body["response_format"]["json_schema"]["schema"], "authorization", "/v1/chat/completions"),
        "claude": (lambda: body["output_config"]["format"]["schema"], "x-api-key", "/v1/messages"),
    }[name]
    assert schema() == providers.OUTPUT_JSON_SCHEMA
    assert seen[0].headers[header] and str(seen[0].url).endswith(url)
    assert name != "claude" or seen[0].headers["anthropic-version"] == "2026-10-21"


def _strings(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict | list):
        for item in value.values() if isinstance(value, dict) else value:
            yield from _strings(item)


@pytest.mark.parametrize("name", NAMES)
def test_incomplete_output_is_flagged_even_when_it_parses(name):
    answer = httpx.Response(200, json=native_reply(name, SAMPLE_RESULTS[0].model_dump_json(), complete=False))
    row, seen = call(name, answer)
    assert row.data is None and "incomplete" in row.error and len(seen) == 1


@pytest.mark.parametrize("name", NAMES)
@pytest.mark.parametrize(
    ("answer", "calls", "stop"),
    [
        (httpx.Response(429, text="secret detail"), 1, "quota"),
        (httpx.Response(401), 1, "halt"),
        (httpx.Response(403), 1, "halt"),
        (httpx.Response(400, text='{"reason": "API_KEY_INVALID"}'), 1, "halt"),
        (httpx.Response(400, text='{"status": "FAILED_PRECONDITION"}'), 1, "halt"),
        (httpx.Response(400, text="secret detail"), 1, None),
        (httpx.Response(503, text="secret detail"), 2, None),
        (httpx.Response(200, text="not json"), 2, None),
        (httpx.Response(200, json=["unexpected"]), 2, None),
        (httpx.Response(200, json={}), 1, None),
    ],
)
def test_provider_failures_are_safe_and_bounded(name, answer, calls, stop):
    row, seen = call(name, answer)
    assert (row.data, len(seen), row.stop) == (None, calls, stop)
    assert "secret" not in row.error


def test_provider_timeout_covers_the_whole_request(monkeypatch):
    monkeypatch.setattr(providers, "TIMEOUT_SECONDS", 0.01)

    async def slow(_request):
        await asyncio.sleep(5)

    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(slow)) as http:
            return await extract_row("x", "live", create_completion(load_provider(FREE, "gemini"), "free-model", http))

    row = asyncio.run(go())
    assert "timed out" in row.error and len(row.attempts) == 2
