"""Turn pasted text or an uploaded CSV into individual updates."""

import csv
import io
import re

MAX_ROWS = 50
MAX_CHARACTERS = 2000


def _csv_updates(text: str) -> list[str]:
    try:
        rows = list(csv.reader(io.StringIO(text, newline=""), strict=True, skipinitialspace=True))
    except csv.Error as error:
        if "end of data" in str(error):
            raise ValueError("CSV has an unclosed quote") from None
        raise ValueError("Invalid CSV quoting; put each update in double quotes") from None
    rows = [r for r in rows if any(cell.strip() for cell in r)]
    header = [cell.strip().lower() for cell in rows[0]] if rows else []
    if "eod update" not in header:
        raise ValueError("CSV needs a header named EOD update")
    if any(len(r) != len(header) for r in rows):
        raise ValueError("CSV column counts differ; quote updates containing commas")
    column = header.index("eod update")
    return [r[column] for r in rows[1:]]


def split_updates(text: str, format: str) -> list[str]:
    text = text.removeprefix("\ufeff")
    rows = _csv_updates(text) if format == "csv" else re.split(r"\r?\n", text)
    rows = [r.strip() for r in rows if r.strip()]
    if not rows:
        raise ValueError("Add at least one EOD update")
    if len(rows) > MAX_ROWS:
        raise ValueError(f"A batch can contain at most {MAX_ROWS} updates")
    if any(len(r) > MAX_CHARACTERS for r in rows):
        raise ValueError(f"Each update must be {MAX_CHARACTERS:,} characters or fewer")
    return rows
