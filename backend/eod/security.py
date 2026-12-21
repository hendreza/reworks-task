"""Trust boundary: identity from the loopback proxy, same-origin writes, bounded JSON bodies."""

from fastapi import HTTPException, Request
from pydantic import BaseModel, ValidationError

MAX_BODY_BYTES = 100_000
OWNER_HEADER = "x-reworks-owner"


def current_owner(request: Request) -> str:
    """Caddy authenticates the person, then overwrites this header with the configured owner.

    The app listens on loopback only, so the header is evidence that a request came through Caddy.
    """
    owner = request.app.state.owner
    if request.headers.getlist(OWNER_HEADER) != [owner]:
        raise HTTPException(401, "Sign in to access your saved digests")
    return owner


def guard_write(request: Request) -> None:
    if request.headers.get("sec-fetch-site") == "cross-site":
        raise HTTPException(403, "Cross-site requests are not allowed")
    origin = request.headers.get("origin")
    if origin and origin != f"{request.url.scheme}://{request.headers.get('host')}":
        raise HTTPException(403, "Origin does not match this application")
    if request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
        raise HTTPException(415, "Send application/json")


async def read_json[Model: BaseModel](request: Request, model: type[Model]) -> Model:
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > MAX_BODY_BYTES:
            raise HTTPException(413, "Batch request exceeds 100 KB")
    try:
        return model.model_validate_json(bytes(body))
    except ValidationError as error:
        if error.errors()[0]["type"] == "json_invalid":
            raise HTTPException(400, "Request must contain valid UTF-8 JSON") from None
        raise HTTPException(422, "Request fields are invalid") from None
