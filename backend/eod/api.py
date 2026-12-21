"""HTTP routes. Run with: uvicorn --factory eod.api:create_app"""

import asyncio
import os
from collections.abc import Mapping
from contextlib import asynccontextmanager
from typing import Annotated, Literal
from uuid import UUID

import httpx
import sqlalchemy as sa
from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from pydantic import AfterValidator, BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import store
from .domain import Extraction, calendar_date, client_summary, repeated_blockers
from .extraction import RowResult, extract_row
from .ingest import MAX_CHARACTERS, MAX_ROWS, split_updates
from .providers import LABELS, Complete, Provider, create_completion, load_provider
from .security import OWNER_HEADER, current_owner, guard_write, read_json

CONCURRENT_ROWS = 3
Owner = Annotated[str, Depends(current_owner)]


class Reply(JSONResponse):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.headers["Cache-Control"] = "private, no-store"
        self.headers["X-Content-Type-Options"] = "nosniff"


class NewBatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str = Field(min_length=1)
    format: Literal["text", "csv"]
    report_date: Annotated[str, AfterValidator(calendar_date)]
    mode: Literal["demo", "live"]
    provider: Literal["gemini", "openai", "claude"]
    model: str | None = None
    request_key: UUID


class SummaryRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    client: str = Field(min_length=1, max_length=300)


def require_live(p: Provider, model: str) -> None:
    if p.status != "ready":
        raise HTTPException(403 if p.status == "paid_disabled" else 503, p.note)
    if model not in p.models:
        raise HTTPException(422, "That model is not allowed on this server")


def create_app(env: Mapping[str, str] = os.environ, transport: httpx.AsyncBaseTransport | None = None) -> FastAPI:
    owner, database = env.get("REWORKS_OWNER", "").strip(), env.get("REWORKS_DB", "").strip()
    if not owner or not database:
        raise RuntimeError("Set REWORKS_OWNER and REWORKS_DB; the app does not run without an owner.")
    default = env.get("LLM_PROVIDER", "").strip() or "gemini"
    providers = {name: load_provider(env, name) for name in LABELS}
    if default not in providers:
        raise RuntimeError("LLM_PROVIDER must be gemini, openai or claude")
    engine = store.make_engine(database)
    rate_limited: set[str] = set()  # Cleared by the next successful call, or a restart.

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        async with httpx.AsyncClient(transport=transport) as app.state.http:
            yield
        engine.dispose()

    app = FastAPI(lifespan=lifespan, default_response_class=Reply, openapi_url=None, docs_url=None, redoc_url=None)
    app.state.owner = owner

    @app.exception_handler(StarletteHTTPException)
    async def http_error(request: Request, error: StarletteHTTPException):
        # Only the signed-in owner's failures, so nobody else can fill the table.
        if request.headers.getlist(OWNER_HEADER) == [owner]:
            what = f"{request.method} {request.url.path[:100]} ({error.status_code}): {error.detail}"
            await run_in_threadpool(store.add_log, engine, owner, what)
        return Reply({"error": error.detail}, error.status_code)

    @app.exception_handler(Exception)
    async def unexpected(request: Request, error: Exception):
        # The type only: an exception's text can quote its input.
        what = f"{request.method} {request.url.path[:100]} (500): Unexpected {type(error).__name__}"
        await run_in_threadpool(store.add_log, engine, owner, what)
        return Reply({"error": "The operation could not be completed. Refresh and try again."}, 500)

    def owned_batch(batch_id: str, user: str) -> dict:
        batch = store.read_batch(engine, batch_id, user)
        if batch is None:
            raise HTTPException(404, "Batch not found")
        return batch

    async def process(batch_id: str, user: str, body: NewBatch, complete: Complete | None) -> None:
        rows = await run_in_threadpool(store.pending_rows, engine, batch_id)
        history = await run_in_threadpool(store.blocker_history, engine, user, body.mode, body.report_date)
        queue, stopped, failed = iter(rows), "", 0

        async def worker() -> None:
            nonlocal stopped, failed
            for row_id, raw in queue:
                if stopped:
                    result = RowResult(error=f"Not sent to the provider. {stopped}")
                else:
                    result = await extract_row(raw, body.mode, complete)
                    if result.stop:
                        stopped = result.error or ""
                    if result.stop == "quota":
                        rate_limited.add(body.provider)
                    elif result.data:
                        rate_limited.discard(body.provider)
                failed += result.data is None
                repeated = repeated_blockers(result.data, history) if result.data else []
                await run_in_threadpool(store.save_row, engine, row_id, result, repeated)

        await asyncio.gather(*(worker() for _ in range(CONCURRENT_ROWS)))
        await run_in_threadpool(store.finish_batch, engine, batch_id, failed, len(rows))

    @app.get("/api/health")
    def health():
        with engine.connect() as c:
            c.execute(sa.select(store.batches.c.id).limit(1))
        return {"status": "ok"}

    @app.get("/api/config")
    def config(_user: Owner):
        def describe(p: Provider) -> dict:
            limited = p.status == "ready" and p.name in rate_limited
            return {
                "id": p.name,
                "label": LABELS[p.name],
                "model": p.model,
                "models": p.models,
                "paid": p.paid,
                "configured": p.status == "ready",
                "status": "rate_limited" if limited else p.status,
                "note": "The last request reached a rate limit or quota. Free quotas reset over time; try again later."
                if limited
                else p.note,
            }

        return {
            "active_provider": default,
            "providers": [describe(p) for p in providers.values()],
            "limits": {"rows": MAX_ROWS, "characters": MAX_CHARACTERS},
        }

    @app.get("/api/batches")
    def list_batches(user: Owner):
        return {"batches": store.list_batches(engine, user)}

    @app.post("/api/batches", status_code=201)
    async def create_batch(request: Request, response: Response, user: Owner):
        guard_write(request)
        body = await read_json(request, NewBatch)
        try:
            source = split_updates(body.text, body.format)
        except ValueError as error:
            raise HTTPException(422, str(error)) from None
        key = str(body.request_key)
        batch_id = await run_in_threadpool(store.find_request, engine, user, key)
        created = False
        if batch_id is None:
            p, complete = providers[body.provider], None
            model = body.model or p.model
            if body.mode == "live":
                require_live(p, model)
                complete = create_completion(p, model, app.state.http)
                details = {
                    "provider": p.name, "model": model, "billing": "paid" if p.paid else "free-tier",
                    "input_rate": p.input_rate, "output_rate": p.output_rate,
                }  # fmt: skip
            else:
                details = {"provider": "fixture", "model": "six original samples", "billing": "demo"}
            try:
                batch_id, created = await run_in_threadpool(
                    store.create_batch, engine, user, source,
                    request_key=key, report_date=body.report_date, mode=body.mode, **details,
                )  # fmt: skip
            except store.LimitReached:
                raise HTTPException(429, "Daily limit of ten live batches reached. Try again later.") from None
            if created:
                await process(batch_id, user, body, complete)
        if not created:
            response.status_code = 200
        return await run_in_threadpool(owned_batch, batch_id, user)

    @app.get("/api/batches/{batch_id}")
    def get_batch(batch_id: str, user: Owner):
        return owned_batch(batch_id, user)

    @app.delete("/api/batches/{batch_id}")
    def delete_batch(request: Request, batch_id: str, user: Owner):
        guard_write(request)
        if not store.delete_batch(engine, batch_id, user):
            raise HTTPException(404, "Batch not found")
        return {"deleted": True}

    @app.post("/api/batches/{batch_id}/summary")
    async def summary(request: Request, batch_id: str, user: Owner):
        guard_write(request)
        body = await read_json(request, SummaryRequest)
        batch = await run_in_threadpool(owned_batch, batch_id, user)
        records = [Extraction.model_validate(r["data"]) for r in batch["rows"] if r["data"]]
        try:
            text = client_summary(body.client, records)
        except ValueError:
            raise HTTPException(404, "Client not found in this batch") from None
        return {"summary": text, "method": "validated-record template", "needs_review": True}

    return app
