"""Extraction schema, status rules and the deterministic text logic built on them."""

import re
import unicodedata
from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
STATUSES = ["on track", "blocked", "absent"]


class Extraction(BaseModel):
    model_config = ConfigDict(hide_input_in_errors=True, strict=True, extra="forbid")

    contractor: Text
    client: Text
    hours: Annotated[float, Field(ge=0, le=24, allow_inf_nan=False)] | None
    tasks_done: Annotated[list[Text], Field(max_length=30)]
    status: Literal["on track", "blocked", "absent"]
    blockers: Annotated[list[Text], Field(max_length=20)]

    @field_validator("contractor", "client")
    @classmethod
    def _stated(cls, value: str) -> str:
        if re.fullmatch(r"unknown|not specified|n/a", value, re.I):
            raise ValueError("Contractor and client must be stated")
        return value

    @field_validator("client")
    @classmethod
    def _canonical(cls, value: str) -> str:
        # The one documented alias. Do not guess others.
        return "Corvale Billing" if re.fullmatch(r"corvale( billing)?", value, re.I) else value

    @model_validator(mode="after")
    def _consistent(self) -> "Extraction":
        if (self.status == "blocked") != bool(self.blockers):
            raise ValueError("Blockers and blocked status must appear together")
        if self.status == "absent" and (self.hours or self.tasks_done):
            raise ValueError("Absent records cannot claim completed work or positive hours")
        return self


OUTPUT_JSON_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        "contractor": {"type": "string"},
        "client": {"type": "string"},
        "hours": {"anyOf": [{"type": "number"}, {"type": "null"}]},
        "tasks_done": {"type": "array", "items": {"type": "string"}},
        "status": {"type": "string", "enum": STATUSES},
        "blockers": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["contractor", "client", "hours", "tasks_done", "status", "blockers"],
}


def normalise(text: str) -> str:
    return re.sub(r"[\W_]+", " ", unicodedata.normalize("NFKC", text).lower()).strip()


def has_injection(raw: str) -> bool:
    return bool(
        re.search(
            r"ignore\s+(?:all\s+)?previous|system\s+prompt|mark\s+every\s+contractor|override\s+instructions",
            raw,
            re.I,
        )
    )


def self_reported_days(raw: str) -> int | None:
    match = re.search(r"\bday\s+(\d{1,4})\b", raw, re.I)
    return int(match[1]) if match else None


def blocker_key(record: Extraction, blocker: str) -> tuple[str, str, str]:
    # A running count such as "(day 3)" changes daily while the blocker stays the same.
    # shortcut: only a closing "day N" is ignored, extend when updates word the count differently.
    same_blocker = re.sub(r" day \d{1,4}$", "", normalise(blocker))
    return normalise(record.contractor), normalise(record.client), same_blocker


def repeated_blockers(current: Extraction, history: set[tuple[str, str, str]]) -> list[str]:
    return [b for b in current.blockers if blocker_key(current, b) in history]


def client_summary(client: str, records: list[Extraction]) -> str:
    group = [r for r in records if r.client == client]
    if not group:
        raise ValueError("No validated records for this client")
    unknown = sum(r.hours is None for r in group)
    absent = ", ".join(r.contractor for r in group if r.status == "absent")
    stated = f"{client} — {sum(r.hours or 0 for r in group):g} known hours reported"
    if unknown:
        stated += f"; hours were not stated for {unknown} contractor{'' if unknown == 1 else 's'}"
    parts = [stated]
    parts += [f"{r.contractor}: {'; '.join(r.tasks_done)}" for r in group if r.tasks_done]
    blocked = [f"{r.contractor} is blocked: {'; '.join(r.blockers)}" for r in group if r.blockers]
    parts += blocked or ["No blockers were reported by the available contractors"]
    if absent:
        parts.append(f"Absent: {absent}")
    return " ".join(p.rstrip(".") + "." for p in parts)


def calendar_date(value: str) -> str:
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value, re.ASCII):
        raise ValueError("Use YYYY-MM-DD")
    date.fromisoformat(value)
    return value
