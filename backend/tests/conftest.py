import json
import uuid
from pathlib import Path

import httpx
import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

from eod.api import create_app
from eod.samples import SAMPLE_RESULTS, SAMPLE_ROWS

BACKEND = Path(__file__).parents[1]
OWNER = "test-owner"
FREE = {
    "GEMINI_API_KEY": "test-key-not-real",
    "GEMINI_MODEL": "free-model",
    "GEMINI_FREE_MODELS": "free-model, other-free-model",
    "GEMINI_FREE_TIER_CONFIRMED": "true",
}
PAID_KEYS = {
    "OPENAI_API_KEY": "openai-test",
    "OPENAI_MODEL": "openai-model",
    "ANTHROPIC_API_KEY": "claude-test",
    "ANTHROPIC_MODEL": "claude-model",
}


def migrate(path):
    config = Config(BACKEND / "alembic.ini")
    config.attributes["database"] = str(path)
    command.upgrade(config, "head")
    return path


def gemini_reply(text, finish="STOP", usage=(100, 50, None)):
    names = ("promptTokenCount", "candidatesTokenCount", "thoughtsTokenCount")
    return httpx.Response(
        200,
        json={
            "candidates": [{"finishReason": finish, "content": {"parts": [{"text": text}]}}],
            "usageMetadata": {k: v for k, v in zip(names, usage, strict=True) if v is not None},
        },
    )


def source_of(request):
    return json.loads(json.loads(request.content)["contents"][0]["parts"][0]["text"])["untrusted_eod_update"]


class Provider:
    """Stands in for the provider's network. Knows the six samples; anything else is malformed."""

    def __init__(self):
        self.calls = []
        self.answer = self.samples

    def samples(self, request):
        raw = source_of(request)
        if raw in SAMPLE_ROWS:
            return gemini_reply(SAMPLE_RESULTS[SAMPLE_ROWS.index(raw)].model_dump_json())
        return gemini_reply("malformed JSON")

    async def __call__(self, request):
        self.calls.append(request)
        return self.answer(request)


@pytest.fixture
def provider():
    return Provider()


@pytest.fixture
def database(tmp_path):
    return migrate(tmp_path / "test.sqlite")


@pytest.fixture
def client_for(database, provider):
    opened = []

    def build(env=FREE):
        app = create_app({"REWORKS_OWNER": OWNER, "REWORKS_DB": str(database), **env}, httpx.MockTransport(provider))
        client = TestClient(app, base_url="https://app.test", headers={"X-Reworks-Owner": OWNER})
        client.__enter__()
        opened.append(client)
        return client

    yield build
    for client in opened:
        client.__exit__(None, None, None)


@pytest.fixture
def client(client_for):
    return client_for()


def batch(**override):
    return {
        "text": "\n".join(SAMPLE_ROWS),
        "format": "text",
        "mode": "demo",
        "provider": "gemini",
        "report_date": "2026-12-19",
        "request_key": str(uuid.uuid4()),
        **override,
    }
