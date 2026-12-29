"""Langlebiger Worker-Pool (warm_worker) für docu-motion.

Hält im ``workstation``-Profil (``execution_mode: warm_worker``) pro
``(kind, device)`` einen persistenten Kindprozess über JSON-Lines
(stdin/stdout), sodass geladene KI-Modelle im VRAM verbleiben und
Ladezeiten ab dem 2. Aufruf entfallen.

Im ``museum``-Profil (``execution_mode: subprocess``) wird dieser Pool
nicht genutzt – dort beendet sich jeder Job nach Ausführung sofort.
"""

from __future__ import annotations

import argparse
import asyncio
import contextlib
import json
import sys
from pathlib import Path
from typing import Any, Callable

REPO_ROOT = Path(__file__).resolve().parent.parent


def _load_worker_fn(kind: str) -> Callable[..., dict[str, Any]]:
    if kind == "depth":
        from app.workers.depth_worker import run_depth_job  # noqa: PLC0415

        return run_depth_job
    if kind == "sam":
        from app.workers.sam_worker import run_sam_job  # noqa: PLC0415

        return run_sam_job
    if kind == "inpaint":
        from app.workers.inpaint_worker import run_inpaint_job  # noqa: PLC0415

        return run_inpaint_job
    if kind == "matting":
        from app.workers.matting_worker import run_matting_job  # noqa: PLC0415

        return run_matting_job
    if kind == "upscale":
        from app.workers.upscale_worker import run_upscale_job  # noqa: PLC0415

        return run_upscale_job
    raise ValueError(f"Unbekannter Worker-Typ: {kind!r}")


def _serve_loop(kind: str) -> int:
    """Kindprozess-Schleife: liest JSON-Lines von stdin, schreibt JSON-Lines auf stdout."""
    real_stdout = sys.stdout
    worker_fn: Callable[..., dict[str, Any]] | None = None

    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        response: dict[str, Any]
        try:
            req = json.loads(line)
            kwargs = req.get("kwargs")
            if not isinstance(kwargs, dict):
                raise ValueError("Request muss ein 'kwargs'-Objekt enthalten.")
            if worker_fn is None:
                worker_fn = _load_worker_fn(kind)
            with contextlib.redirect_stdout(sys.stderr):
                result = worker_fn(**kwargs)
            response = {"ok": True, "result": result}
        except SystemExit as exc:
            code = exc.code if isinstance(exc.code, int) else 1
            response = {
                "ok": False,
                "code": code,
                "error": f"{kind}_worker brach mit Exit-Code {code} ab (siehe Server-Log/stderr).",
            }
        except Exception as exc:  # noqa: BLE001
            response = {"ok": False, "code": 1, "error": f"{kind}_worker Fehler: {exc}"}

        real_stdout.write(json.dumps(response, ensure_ascii=False) + "\n")
        real_stdout.flush()

    return 0


class WarmWorkerPool:
    """Verwaltet persistente Kindprozesse pro ``(kind, device)``."""

    def __init__(self) -> None:
        self._procs: dict[tuple[str, str], asyncio.subprocess.Process] = {}

    async def _get_or_spawn(self, kind: str, device: str) -> asyncio.subprocess.Process:
        key = (kind, device)
        proc = self._procs.get(key)
        if proc is not None and proc.returncode is None:
            return proc
        proc = await asyncio.create_subprocess_exec(
            sys.executable,
            "-m",
            "app.worker_pool",
            "--serve",
            kind,
            cwd=str(REPO_ROOT),
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            # stderr direkt ans Server-Log weiterreichen (kein Pipe-Deadlock).
            stderr=None,
            limit=16 * 1024 * 1024,
        )
        self._procs[key] = proc
        return proc

    async def _kill_proc(self, key: tuple[str, str]) -> None:
        proc = self._procs.pop(key, None)
        if proc is None:
            return
        if proc.returncode is None:
            try:
                proc.kill()
            except ProcessLookupError:
                pass
            try:
                await asyncio.wait_for(proc.wait(), timeout=10)
            except asyncio.TimeoutError:
                pass

    async def run(
        self,
        kind: str,
        device: str,
        kwargs: dict[str, Any],
        timeout_sec: float = 300.0,
    ) -> dict[str, Any]:
        """Job an den warmen Worker senden. Caller muss ``_device_lock(device)`` halten."""
        key = (kind, device)
        proc = await self._get_or_spawn(kind, device)
        assert proc.stdin is not None and proc.stdout is not None

        payload = (json.dumps({"kwargs": kwargs}, ensure_ascii=False) + "\n").encode("utf-8")
        try:
            proc.stdin.write(payload)
            await proc.stdin.drain()
            raw_reply = await asyncio.wait_for(proc.stdout.readline(), timeout=timeout_sec)
        except asyncio.TimeoutError:
            await self._kill_proc(key)
            raise
        except (BrokenPipeError, ConnectionResetError, OSError) as exc:
            await self._kill_proc(key)
            raise RuntimeError(f"Verbindung zum warmen {kind}_worker unterbrochen: {exc}") from exc

        if not raw_reply:
            await self._kill_proc(key)
            raise RuntimeError(f"Warmer {kind}_worker hat unerwartet beendet.")

        try:
            reply = json.loads(raw_reply.decode("utf-8", errors="replace"))
        except json.JSONDecodeError as exc:
            await self._kill_proc(key)
            raise RuntimeError(f"Ungültige JSON-Antwort vom warmen {kind}_worker: {exc}") from exc

        if not reply.get("ok"):
            raise RuntimeError(str(reply.get("error") or f"{kind}_worker fehlgeschlagen."))

        result = reply.get("result")
        return result if isinstance(result, dict) else {}

    async def evict(self, kind: str) -> int:
        """Alle warmen Worker eines Typs (z. B. 'sam') sauber beenden, um VRAM/RAM freizugeben."""
        keys = [k for k in list(self._procs.keys()) if k[0] == kind]
        for key in keys:
            await self._kill_proc(key)
        return len(keys)

    async def shutdown(self) -> None:
        """Alle warmen Worker sauber beenden (z. B. beim Server-Shutdown)."""
        items = list(self._procs.items())
        self._procs.clear()
        for _key, proc in items:
            if proc.returncode is not None:
                continue
            try:
                if proc.stdin is not None and not proc.stdin.is_closing():
                    proc.stdin.close()
                await asyncio.wait_for(proc.wait(), timeout=3)
            except (asyncio.TimeoutError, OSError):
                try:
                    proc.kill()
                except ProcessLookupError:
                    pass
                try:
                    await asyncio.wait_for(proc.wait(), timeout=5)
                except asyncio.TimeoutError:
                    pass


def _cli(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="app.worker_pool")
    parser.add_argument(
        "--serve",
        required=True,
        choices=["depth", "sam", "inpaint", "matting", "upscale"],
        help="Worker-Typ für die persistente JSON-Lines-Schleife.",
    )
    args = parser.parse_args(argv)
    return _serve_loop(args.serve)


if __name__ == "__main__":
    sys.exit(_cli())
