"""Supervise the two loopback servers independently. Run from the repo root."""
import json
import logging
from logging.handlers import RotatingFileHandler
import os
from pathlib import Path
import re
import shutil
import signal
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request

from dotenv import dotenv_values


def mobile_origin():
    host = os.getenv("TAILSCALE_HOST")
    if host is None:
        host = dotenv_values(Path(__file__).resolve().parents[1] / ".env").get("TAILSCALE_HOST")
    if not host:
        return ""
    if not re.fullmatch(r"[a-zA-Z0-9-]+[.][a-zA-Z0-9-]+[.]ts[.]net", host):
        raise ValueError("TAILSCALE_HOST must be a MagicDNS hostname without scheme or port")
    return f"https://{host}:8443"


stop = threading.Event()
log = logging.getLogger("mj")
mobile = mobile_origin()
local = "http://127.0.0.1:3000"
api = "http://127.0.0.1:8000"
probe = "/api/v1/games/health-probe"


def check(url):
    start = time.monotonic()
    try:
        try:
            response = urllib.request.urlopen(url, timeout=4)
        except urllib.error.HTTPError as exc:
            response = exc
        with response:
            data = response.read(4096)
            if url.endswith(probe):
                ok = response.code == 404 and json.loads(data) == {"detail": "game not found"}
            elif url.endswith("/healthz"):
                ok = response.code == 200 and json.loads(data) == {"status": "ok"}
            else:
                ok = response.code == 200 and b"<html" in data
            return ok, f"{response.code}/{round((time.monotonic()-start)*1000)}ms"
    except Exception as exc:
        return False, type(getattr(exc, "reason", exc)).__name__


def terminate(proc):
    if proc.poll() is None:
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()


def capture(pipe, name):
    with pipe:
        read_output(pipe, name)


def read_output(pipe, name):
    # Keep exception names and connection counts without URLs, tokens or hands.
    for line in pipe:
        if "connection open" in line or "connection closed" in line:
            log.info("%s websocket=%s", name, "open" if "connection open" in line else "closed")
        elif "ERROR" in line or "Error:" in line or "Exception:" in line:
            kind = line.split(":", 1)[0].strip()
            log.error("%s %s", name, kind if kind.isidentifier() and kind.endswith(("Error", "Exception")) else "error")


def supervise(name, port, cmd, env, cwd, url, interval=15):
    while not stop.is_set():
        with socket.socket() as sock:
            if sock.connect_ex(("127.0.0.1", port)) == 0:
                log.warning("%s port=%s occupied, retrying", name, port)
                stop.wait(15)
                continue
        proc = subprocess.Popen(cmd, cwd=cwd, env=env, stdout=subprocess.PIPE,
                                stderr=subprocess.STDOUT, text=True, errors="replace")
        threading.Thread(target=capture, args=(proc.stdout, name), daemon=True).start()
        log.info("%s start pid=%s port=%s", name, proc.pid, port)
        reason = "unexpected"
        failures = 0
        due = time.monotonic() + interval
        try:
            while proc.poll() is None:
                if stop.wait(min(1, interval)):
                    reason = "shutdown"
                    break
                if time.monotonic() >= due:
                    ok, result = check(url)
                    if not ok or failures:
                        log.info("%s healthy=%s result=%s", name, ok, result)
                    failures = 0 if ok else failures + 1
                    if failures >= 3:
                        reason = "health_failure"
                        break
                    due = time.monotonic() + interval
        finally:
            terminate(proc)
            log.info("%s exit pid=%s code=%s reason=%s", name, proc.pid, proc.returncode, reason)
        stop.wait(3)


def restore_mobile_proxy():
    # Only migrate an existing mobile proxy pointing at a legacy frontend.
    if not mobile or not shutil.which("tailscale"):
        return
    try:
        status = subprocess.check_output(["tailscale", "serve", "status", "--json"], timeout=5)
        handlers = json.loads(status).get("Web", {}).get(mobile.removeprefix("https://"), {}).get("Handlers", {})
        if handlers.get("/", {}).get("Proxy") in {f"http://127.0.0.1:{p}" for p in (3856, 3857, 3858)}:
            subprocess.run(["tailscale", "serve", "--bg", "--https=8443", local], check=True, timeout=10)
    except (OSError, subprocess.SubprocessError, ValueError, AttributeError):
        log.warning("Mobile proxy update failed")


def monitor(legacy_pid=None):
    previous = None
    count = 0
    while not stop.wait(20):
        if legacy_pid:
            try:
                os.kill(legacy_pid, 0)
            except ProcessLookupError:
                log.info("legacy process ended pid=%s", legacy_pid)
                return
        targets = [
            ("api", api+"/healthz"), ("web", local), ("local_db", local+probe)]
        if mobile:
            targets.extend([("mobile", mobile), ("mobile_db", mobile+probe)])
        results = {name: check(url) for name, url in targets}
        state = [name for name, (ok, _) in results.items() if not ok]
        if state != previous or state or count % 15 == 0:
            log.info("failed=%s checks=%s", state, results)
        previous = state
        count += 1


def main():
    os.umask(0o077)
    Path("data/diagnostics").mkdir(parents=True, exist_ok=True)
    handler = RotatingFileHandler("data/diagnostics/service.log", maxBytes=2_000_000, backupCount=4)
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
    log.addHandler(handler)
    log.setLevel(logging.INFO)
    if len(sys.argv) == 2:
        log.info("monitoring existing launcher pid=%s", sys.argv[1])
        monitor(int(sys.argv[1]))
        return
    def shutdown(sig, frame):
        log.info("supervisor signal=%s", sig)
        stop.set()
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, shutdown)
    log.info("supervisor start pid=%s build=%s", os.getpid(), os.environ["NEXT_DIST_DIR"])
    restore_mobile_proxy()
    common = dict(HOME=os.environ["HOME"], PATH="/usr/bin:/bin")
    backend = dict(common, MOBILE_ORIGIN=mobile, SECRET_KEY=Path("data/local.key").read_text().strip(),
                   CORS_ORIGIN_REGEX="", CORS_ORIGINS=local)
    frontend = dict(common, PATH=os.environ["PATH"], NEXT_DIST_DIR=os.environ["NEXT_DIST_DIR"],
                    NEXT_TELEMETRY_DISABLED="1")
    workers = [
        threading.Thread(target=supervise, args=("api", 8000, [sys.executable, "-m", "uvicorn",
            "backend.main:app", "--host", "127.0.0.1", "--port", "8000", "--no-access-log"],
            backend, ".", api+"/healthz")),
        threading.Thread(target=supervise, args=("web", 3000, ["node", "node_modules/next/dist/bin/next",
            "start", "-H", "127.0.0.1", "-p", "3000"], frontend, "frontend", local)),
        threading.Thread(target=monitor, daemon=True)]
    for worker in workers:
        worker.start()
    while not stop.wait(2):
        if not all(worker.is_alive() for worker in workers):
            log.error("worker stopped")
            stop.set()
    for worker in workers[:2]:
        worker.join()
    log.info("supervisor stopped")


if __name__ == "__main__":
    main()
