"""Peak memory for three full 50-row batches with normal browsing alongside. Simulated Gemini, no key.

.venv/bin/python tests/load_check.py
"""

import json
import os
import platform
import socket
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from pathlib import Path

import httpx

here = Path(__file__).parent
with socket.socket() as s:
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
with tempfile.TemporaryDirectory() as folder:
    env = {**os.environ, "REWORKS_OWNER": "load", "REWORKS_DB": f"{folder}/load.sqlite"}
    server = subprocess.Popen([sys.executable, here / "mock_server.py", str(port), "0.5"], env=env)
    try:
        http = httpx.Client(
            base_url=f"http://127.0.0.1:{port}", headers={"X-Reworks-Owner": "load"}, timeout=120, trust_env=False
        )
        for _ in range(100):
            try:
                http.get("/api/health").raise_for_status()
                break
            except httpx.TransportError:
                time.sleep(0.1)

        def memory(field):
            status = Path(f"/proc/{server.pid}/status").read_text()
            return int(status.split(field + ":")[1].split()[0]) / 1024

        idle, reads, slowest, done = memory("VmRSS"), 0, 0.0, threading.Event()

        def browse():
            global reads, slowest
            while not done.is_set():
                started = time.perf_counter()
                saved = http.get("/api/batches").raise_for_status().json()["batches"]
                if saved:
                    http.get(f"/api/batches/{saved[0]['id']}").raise_for_status()
                slowest, reads = max(slowest, time.perf_counter() - started), reads + 1
                time.sleep(0.2)

        reader = threading.Thread(target=browse, daemon=True)
        reader.start()
        started = time.perf_counter()
        for batch in range(3):
            rows = [f"Person {batch}-{n} - Client - {'worked on claims ' * 110}"[:1900] for n in range(50)]
            body = {"text": "\n".join(rows), "format": "text", "report_date": f"2026-01-0{batch + 1}"}
            body |= {"mode": "live", "provider": "gemini", "request_key": str(uuid.uuid4())}
            reply = http.post("/api/batches", content=json.dumps(body), headers={"Content-Type": "application/json"})
            result = reply.raise_for_status().json()
            assert (result["valid_count"], result["failed_count"]) == (50, 0), result
        seconds = time.perf_counter() - started
        done.set()
        reader.join()
        assert server.poll() is None and reads
        print(f"{platform.platform()}, Python {platform.python_version()}, {os.cpu_count()} CPUs")
        print(f"API process: {idle:.0f} MB idle, {memory('VmHWM'):.0f} MB peak")
        print(f"3 batches of 50 rows in {seconds:.0f} s; {reads} browsing passes, slowest {slowest * 1000:.0f} ms")
    finally:
        server.terminate()
        server.wait()
