"""The real app and database with a simulated Gemini network, for UI and load checks without a key.

REWORKS_OWNER=local-dev REWORKS_DB=/tmp/mock.sqlite .venv/bin/python tests/mock_server.py [port] [delay]
Rows containing "malformed" return bad JSON; rows containing "quota" return HTTP 429.
"""

import asyncio
import os
import sys
from pathlib import Path

sys.path[:0] = [str(Path(__file__).parents[1]), str(Path(__file__).parent)]

import httpx
import uvicorn
from conftest import FREE, PAID_KEYS, Provider, gemini_reply, migrate, source_of

from eod.api import create_app
from eod.domain import Extraction
from eod.samples import SAMPLE_ROWS

port, delay = int((sys.argv[1:] or ["8000"])[0]), float((sys.argv[2:] or ["0.2"])[0])
samples = Provider()


async def answer(request):
    await asyncio.sleep(delay)
    raw = source_of(request)
    if "quota" in raw:
        return httpx.Response(429)
    if raw in SAMPLE_ROWS or "malformed" in raw:
        return samples.samples(request)
    made_up = Extraction(
        contractor=raw[:40],
        client=f"Client {len(raw) % 7}",
        hours=8,
        tasks_done=[raw[:300]],
        status="on track",
        blockers=[],
    )
    return gemini_reply(made_up.model_dump_json())


migrate(os.environ["REWORKS_DB"])
app = create_app({**FREE, **PAID_KEYS, **os.environ}, httpx.MockTransport(answer))
uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning")
