"""Fixed expected results for the six supplied rows. Demo mode only; never a live fallback."""

from pathlib import Path

from .domain import Extraction

SAMPLE_FILE = Path(__file__).parents[2] / "data" / "sample-updates.txt"
SAMPLE_ROWS = SAMPLE_FILE.read_text("utf-8").rstrip("\n").split("\n")


def _row(contractor, client, hours, tasks_done, status, blockers):
    return Extraction(
        contractor=contractor, client=client, hours=hours, tasks_done=tasks_done, status=status, blockers=blockers
    )


SAMPLE_RESULTS = [
    _row(
        "Thandi M",
        "Bright ABA",
        8,
        ["Finished 12 intake calls", "Sent 3 auth requests to Aetna"],
        "blocked",
        ["Waiting on CentralReach login reset"],
    ),
    _row("Pieter", "Corvale Billing", 7.5, ["Posted ERAs", "Cleared 40 denials"], "on track", []),
    _row(
        "Naledi",
        "Sunrise Pharmacy",
        7.5,
        ["Cleared refill queue", "Escalated 2 items to pharmacist"],
        "blocked",
        ["No access to WinPharm reports"],
    ),
    _row("Jason", "Oakline Legal", None, [], "absent", []),
    _row("Lerato", "Bright ABA", 5, ["Did scheduling"], "on track", []),
    _row("Zanele", "Corvale Billing", 6, ["Completed 14 appeals"], "blocked", ["2 appeals waiting on payer reply"]),
]
DEMO = dict(zip(SAMPLE_ROWS, SAMPLE_RESULTS, strict=True))
