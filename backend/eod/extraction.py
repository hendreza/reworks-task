"""Extract one row: at most two attempts, never an exception for bad model output."""

from dataclasses import dataclass, field

from pydantic import ValidationError

from .domain import Extraction
from .providers import Complete, ProviderError
from .samples import DEMO

MAX_ATTEMPTS = 2


@dataclass
class RowResult:
    data: Extraction | None = None
    error: str | None = None
    attempts: list[dict] = field(default_factory=list)
    stop: str | None = None  # "halt" or "quota": do not send the rest of the batch


async def extract_row(raw: str, mode: str, complete: Complete | None = None) -> RowResult:
    if mode == "demo":
        if raw in DEMO:
            return RowResult(DEMO[raw])
        return RowResult(
            error="Sample mode supports only the exact six supplied updates. Choose a configured LLM for other text."
        )
    if complete is None:
        raise RuntimeError("Live extraction requires a provider; demo fallback is forbidden")
    result = RowResult()
    for number in range(1, MAX_ATTEMPTS + 1):
        attempt: dict = {"attempt": number, "input_tokens": None, "output_tokens": None}
        result.attempts.append(attempt)
        kind = "retry"
        try:
            reply = await complete(raw, number > 1)
            attempt.update(input_tokens=reply.input_tokens, output_tokens=reply.output_tokens)
            if reply.refused:
                raise ProviderError("Provider refused or returned an incomplete response")
            result.data = Extraction.model_validate_json(reply.text)
        except ProviderError as error:
            result.error, kind = str(error), error.kind
        except ValidationError:
            result.error = "Output failed JSON/schema validation"
        else:
            result.error = None
            attempt["outcome"] = "validated"
            break
        attempt["outcome"] = result.error
        if kind in ("halt", "quota"):
            result.stop = kind
        if kind != "retry":
            break
    return result


def usage_total(attempts: list[dict], mode: str, input_rate: float | None, output_rate: float | None) -> dict:
    tokens_in = sum(a["input_tokens"] or 0 for a in attempts)
    tokens_out = sum(a["output_tokens"] or 0 for a in attempts)
    known = mode == "demo" or all(a["input_tokens"] is not None and a["output_tokens"] is not None for a in attempts)
    cost = None
    if mode == "demo":
        cost = 0.0
    elif known and input_rate is not None and output_rate is not None:
        cost = (tokens_in * input_rate + tokens_out * output_rate) / 1_000_000
    return {"input_tokens": tokens_in, "output_tokens": tokens_out, "usage_complete": known, "cost_usd": cost}
