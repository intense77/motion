"""FastAPI-Backend für docu-motion.

Endpunkte:
  GET  /api/hardware                          -> aufgelöstes Hardware-Profil
  GET  /api/about                             -> App-Info, Profil & Drittanbieter-Lizenzen
  GET  /api/projects                            -> Projektliste
  POST /api/projects                              -> Bild-Upload, legt Projekt an
  GET  /api/projects/{project_id}                 -> project.json lesen
  PUT  /api/projects/{project_id}                 -> project.json aktualisieren
  DELETE /api/projects/{project_id}               -> Projektordner löschen
  GET  /api/projects/{project_id}/files/{filename} -> Projektdatei ausliefern
  POST /api/projects/{project_id}/depth             -> Tiefen-Schätzung (Worker-Subprozess)
  POST /api/projects/{project_id}/export-selftest   -> Encoder-Kurztest (encode_frame_dir)
  POST /api/projects/{project_id}/export/start       -> Export-Lauf eröffnen
  POST /api/projects/{project_id}/export/{export_id}/frame/{index} -> PNG-Frame-Upload
  POST /api/projects/{project_id}/export/{export_id}/finish          -> Frames -> Video
  DELETE /api/projects/{project_id}/export/{export_id}                -> Export verwerfen
  GET  /api/exports                               -> Fertige Export-Videos auflisten
  GET  /api/exports/{filename}                    -> Export-Video als Download
  DELETE /api/exports/{filename}                  -> Export-Video löschen

Danach wird ``web/`` als statisches Frontend unter ``/`` gemountet.
"""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
import json
import math
import mimetypes
import os
import re
import secrets
import shutil
import sys
import tempfile
import threading
import time
import uuid
import zipfile
from dataclasses import asdict
from io import BytesIO
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import Body, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from starlette.background import BackgroundTask
from PIL import Image, ImageDraw, ImageOps, UnidentifiedImageError

from app.hardware import REPO_ROOT, ResolvedProfile, resolve_profile
from app.render_export import (
    SEQUENCE_TRANSITIONS,
    build_video_sequence,
    compute_loop_frame_count,
    encode_frame_dir,
)
from app.worker_pool import WarmWorkerPool

# 1) MIME-Typ für .js setzen, BEVOR StaticFiles gemountet wird.
mimetypes.add_type("text/javascript", ".js")

# Nur diese ID-Zeichen sind erlaubt -> blockiert Path-Traversal per Konstruktion.
_ID_RE = re.compile(r"^[a-zA-Z0-9_-]+$")
_FILENAME_RE = re.compile(r"^[a-zA-Z0-9._-]+$")
# Kandidatenmasken-Dateinamen (mask_0.png, mask_1.png, ...), flach im Projektordner.
_MASK_CANDIDATE_RE = re.compile(r"^mask_\d+\.png$")
_MASK_MID_CANDIDATE_RE = re.compile(r"^mask_mid_\d+\.png$")


def _layer_spec(layer_raw: Any) -> dict[str, Any]:
    """Dateinamen- & Asset-Mapping für Freistell-Ebenen ('fg' = Vordergrund, 'mid' = Mittelgrund)."""
    layer = str(layer_raw or "fg").strip().lower()
    if layer not in ("fg", "mid"):
        raise HTTPException(status_code=400, detail="layer muss 'fg' oder 'mid' sein.")
    if layer == "mid":
        return {
            "layer": "mid",
            "mask_file": "mask_mid.png",
            "mask_base_file": "mask_mid_base.png",
            "logits_file": "mask_mid_logits.npy",
            "cand_prefix": "mask_mid_",
            "logits_prefix": "mask_mid_logits_",
            "cand_re": _MASK_MID_CANDIDATE_RE,
            "asset_key": "mask_mid",
            "cand_key": "mask_mid_candidates",
            "sel_key": "mask_mid_selected",
        }
    return {
        "layer": "fg",
        "mask_file": "mask.png",
        "mask_base_file": "mask_base.png",
        "logits_file": "mask_logits.npy",
        "cand_prefix": "mask_",
        "logits_prefix": "mask_logits_",
        "cand_re": _MASK_CANDIDATE_RE,
        "asset_key": "mask",
        "cand_key": "mask_candidates",
        "sel_key": "mask_selected",
    }
# Export-IDs stammen aus secrets.token_hex(12) -> nur Hex, 16..32 Zeichen.
_EXPORT_ID_RE = re.compile(r"^[a-f0-9]{16,32}$")
# Fertige Export-Videos (.mp4/.mov) sowie zugehörige Thumbnails (.jpg/.png), kein Traversal.
_EXPORT_FILE_RE = re.compile(r"^[a-zA-Z0-9._-]+\.(mp4|mov|jpg|png)$")
_FORMAT_TAG_RE = re.compile(r"^[a-zA-Z0-9_-]{1,16}$")
_ALLOWED_AUDIO_EXTS = {".mp3", ".wav", ".m4a", ".ogg", ".aac", ".flac"}
_MAX_AUDIO_UPLOAD_BYTES = 50 * 1024 * 1024  # 50 MB Limit für lokale Audiospuren

# PIL-Format -> Dateiendung für das unveränderte Original.
_EXT_BY_FORMAT = {
    "PNG": "png",
    "JPEG": "jpg",
    "WEBP": "webp",
    "BMP": "bmp",
    "GIF": "gif",
    "TIFF": "tiff",
}

# Default-Werte passend zum State in web/app.js.
_DEFAULT_CUTOUT: dict[str, Any] = {
    "enabled": True,
    "x": 0.62,
    "y": 0.58,
    "w": 0.30,
    "h": 0.30,
    "lift": 0.09,
}
_DEFAULT_EFFECTS: dict[str, Any] = {
    "highlightEnabled": True,
    "parallaxStrength": 0.065,
    "edgeGuard": 0.06,
    "fgLift": 0.02,
    "bgFillDepth": 0.12,
    "dofAmount": 0.018,
    "dimStrength": 0.46,
    "grainAmount": 0.02,
    "vignetteAmount": 0.22,
    "handheld": True,
}
_DEFAULT_KEYFRAMES: dict[str, Any] = {
    "start": {"pos": [-0.06, 0.01, 1.54], "target": [0.0, 0.0, 0.0], "fov": 34},
    "end": {"pos": [0.06, -0.01, 1.40], "target": [0.0, 0.0, 0.0], "fov": 33},
}


# ---------------------------------------------------------------------------
# App-Start: Profil auflösen und projects_dir relativ zum Repo anlegen
# ---------------------------------------------------------------------------
PROFILE: ResolvedProfile = resolve_profile()


def _resolve_projects_dir(profile: ResolvedProfile) -> Path:
    """projects_dir aus dem Profil relativ zum Repo-Arbeitsverzeichnis auflösen."""
    raw = Path(profile.projects_dir)
    projects_dir = raw if raw.is_absolute() else (REPO_ROOT / raw)
    projects_dir = projects_dir.resolve()
    projects_dir.mkdir(parents=True, exist_ok=True)
    return projects_dir


PROJECTS_DIR: Path = _resolve_projects_dir(PROFILE)

# Zielordner für fertige Export-Videos (relativ zum Repo, offline).
EXPORTS_DIR: Path = REPO_ROOT / "exports"
EXPORTS_DIR.mkdir(parents=True, exist_ok=True)

# Laufzeit-Limits (per Umgebungsvariable überschreibbar)
_WORKER_TIMEOUT_SEC: float = float(os.environ.get("DOCU_WORKER_TIMEOUT_SEC", "300"))
_MAX_UPLOAD_BYTES: int = max(1, int(os.environ.get("DOCU_MAX_UPLOAD_MB", "64"))) * 1024 * 1024
_STALE_EXPORT_MAX_AGE_SEC: float = max(1, int(os.environ.get("DOCU_STALE_EXPORT_HOURS", "24"))) * 3600


# ---------------------------------------------------------------------------
# Geräte-Locks: pro Gerät ein asyncio.Lock. Im Museum-Profil (execution_mode
# == "subprocess") bzw. wenn profile.single_gpu_job_lock gesetzt ist, wird
# stattdessen EIN globales Lock verwendet (eine GPU-Job-Sperre insgesamt).
# Zusätzlich schützt ein leichtgewichtiges Pro-Projekt-Lock project.json-Updates.
# ---------------------------------------------------------------------------
_GLOBAL_DEVICE_LOCK = asyncio.Lock()
_DEVICE_LOCKS: dict[str, asyncio.Lock] = {}
_WARM_POOL = WarmWorkerPool()
_PROJECT_LOCKS_GUARD = threading.Lock()
_PROJECT_LOCKS: dict[str, threading.Lock] = {}


def _project_lock(project_id: str) -> threading.Lock:
    """Thread-sicheres Lock pro Projekt-ID für atomare project.json-Updates."""
    with _PROJECT_LOCKS_GUARD:
        lock = _PROJECT_LOCKS.get(project_id)
        if lock is None:
            lock = _PROJECT_LOCKS[project_id] = threading.Lock()
        return lock


def _use_global_lock() -> bool:
    """True, wenn alle GPU-Jobs serialisiert werden müssen."""
    return PROFILE.execution_mode == "subprocess" or PROFILE.single_gpu_job_lock


def _device_lock(device: str) -> asyncio.Lock:
    """Lock für das genannte Gerät (global oder pro Gerät)."""
    if _use_global_lock():
        return _GLOBAL_DEVICE_LOCK
    lock = _DEVICE_LOCKS.get(device)
    if lock is None:
        lock = _DEVICE_LOCKS[device] = asyncio.Lock()
    return lock


# ---------------------------------------------------------------------------
# Hilfsfunktionen
# ---------------------------------------------------------------------------
def _validate_project_id(project_id: str) -> str:
    """ID strikt prüfen: nur [a-zA-Z0-9_-], keine Pfade, kein Traversal."""
    if not _ID_RE.match(project_id):
        raise HTTPException(status_code=400, detail="Ungültige Projekt-ID.")
    project_dir = (PROJECTS_DIR / project_id).resolve()
    # Doppelte Absicherung: aufgelöster Pfad muss innerhalb von PROJECTS_DIR liegen.
    if project_dir.parent != PROJECTS_DIR:
        raise HTTPException(status_code=400, detail="Ungültiger Projekt-Pfad.")
    return project_id


def _project_dir(project_id: str) -> Path:
    _validate_project_id(project_id)
    project_dir = PROJECTS_DIR / project_id
    if not project_dir.is_dir():
        raise HTTPException(status_code=404, detail="Projekt nicht gefunden.")
    return project_dir


def _atomic_write_bytes(path: Path, data: bytes) -> None:
    """Atomar schreiben: eindeutige Temp-Datei im Zielordner, dann os.replace."""
    tmp = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
    try:
        tmp.write_bytes(data)
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def _atomic_write_json(path: Path, data: dict[str, Any]) -> None:
    """Atomar schreiben: eindeutige Temp-Datei im Zielordner, dann rename."""
    encoded = (json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    _atomic_write_bytes(path, encoded)


async def _run_worker_subprocess(
    cmd: list[str],
    device: str,
    label: str,
    timeout_sec: float | None = None,
) -> tuple[bytes, bytes]:
    """KI-Worker unter Geräte-Lock mit Timeout starten und im Timeout-Fall beenden."""
    timeout = _WORKER_TIMEOUT_SEC if timeout_sec is None else float(timeout_sec)
    async with _device_lock(device):
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            cwd=str(REPO_ROOT),
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        try:
            stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=timeout)
        except asyncio.TimeoutError as exc:
            try:
                proc.kill()
            except ProcessLookupError:
                pass
            try:
                await asyncio.wait_for(proc.wait(), timeout=10)
            except asyncio.TimeoutError:
                pass
            raise HTTPException(
                status_code=504,
                detail=f"{label} hat das Zeitlimit ({int(timeout)} s) überschritten und wurde beendet.",
            ) from exc

    if proc.returncode != 0:
        detail = stderr.decode("utf-8", errors="replace").strip()[-2000:]
        raise HTTPException(
            status_code=500,
            detail=f"{label} endete mit Code {proc.returncode}: {detail}",
        )
    return stdout, stderr


def _parse_worker_stdout_json(stdout: bytes) -> dict[str, Any]:
    """Letzte JSON-Zeile aus dem Worker-stdout extrahieren."""
    for line in reversed(stdout.decode("utf-8", errors="replace").splitlines()):
        line = line.strip()
        if line.startswith("{"):
            try:
                parsed = json.loads(line)
            except json.JSONDecodeError:
                parsed = None
            if isinstance(parsed, dict):
                return parsed
    return {}


async def _run_ai_job(
    kind: str,
    device: str,
    cmd: list[str],
    kwargs: dict[str, Any],
    label: str,
    timeout_sec: float | None = None,
) -> dict[str, Any]:
    """KI-Job je nach Profil über warm_worker (Workstation) oder Subprozess (Museum) ausführen."""
    timeout = _WORKER_TIMEOUT_SEC if timeout_sec is None else float(timeout_sec)
    if PROFILE.execution_mode == "warm_worker" and PROFILE.keep_models_warm:
        async with _device_lock(device):
            try:
                return await _WARM_POOL.run(kind, device, kwargs, timeout_sec=timeout)
            except asyncio.TimeoutError as exc:
                raise HTTPException(
                    status_code=504,
                    detail=f"{label} hat das Zeitlimit ({int(timeout)} s) überschritten und wurde beendet.",
                ) from exc
            except RuntimeError as exc:
                raise HTTPException(status_code=500, detail=str(exc)) from exc

    stdout, _stderr = await _run_worker_subprocess(cmd, device, label, timeout_sec=timeout)
    return _parse_worker_stdout_json(stdout)


def _cleanup_stale_exports(max_age_sec: float = _STALE_EXPORT_MAX_AGE_SEC) -> int:
    """Verwaiste _export_<id>-Ordner aus abgebrochenen Exports aufräumen."""
    if not PROJECTS_DIR.is_dir():
        return 0
    now = time.time()
    removed = 0
    for proj in PROJECTS_DIR.iterdir():
        if not proj.is_dir():
            continue
        for child in proj.iterdir():
            if not child.is_dir() or not child.name.startswith("_export_"):
                continue
            try:
                newest = child.stat().st_mtime
                meta_file = child / "meta.json"
                if meta_file.is_file():
                    newest = max(newest, meta_file.stat().st_mtime)
                if now - newest > max_age_sec:
                    shutil.rmtree(child, ignore_errors=True)
                    removed += 1
            except OSError:
                continue
    return removed


def _read_project_json(project_dir: Path) -> dict[str, Any]:
    meta_path = project_dir / "project.json"
    if not meta_path.is_file():
        raise HTTPException(status_code=404, detail="project.json fehlt.")
    try:
        data = json.loads(meta_path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError) as exc:
        raise HTTPException(status_code=500, detail=f"project.json unlesbar: {exc}") from exc
    if not isinstance(data, dict):
        raise HTTPException(status_code=500, detail="project.json ist kein Objekt.")
    return data


def _fit_longest_edge(img: Image.Image, max_px: int) -> Image.Image:
    """Längste Kante auf max_px begrenzen (nur verkleinern), RGB-Konvertierung."""
    img = img.convert("RGB")
    w, h = img.size
    longest = max(w, h)
    if longest > max_px:
        scale = max_px / float(longest)
        new_size = (max(1, round(w * scale)), max(1, round(h * scale)))
        img = img.resize(new_size, Image.Resampling.LANCZOS)
    return img


def _sanitize_asset_name(value: Any) -> str | None:
    """Assets-Wert validieren: None oder relativer Dateiname, kein Pfad/Traversal."""
    if value is None:
        return None
    if not isinstance(value, str) or not value.strip():
        raise HTTPException(status_code=400, detail="Assets-Werte müssen Dateinamen sein.")
    name = value.strip()
    if (
        "/" in name
        or "\\" in name
        or name.startswith(".")
        or ".." in name
        or os.path.isabs(name)
    ):
        raise HTTPException(status_code=400, detail=f"Ungültiger Asset-Name: {name!r}")
    return name


def _resolve_job_device(payload: dict[str, Any], default_device: str | None = None) -> str:
    """Gerät für KI-Worker aus dem Payload validieren (nur Profil-Geräte oder 'cpu')."""
    raw = payload.get("device")
    if raw is None or (isinstance(raw, str) and not raw.strip()):
        return default_device or PROFILE.interactive_device
    if not isinstance(raw, str):
        raise HTTPException(status_code=400, detail="'device' muss eine Zeichenkette sein.")
    device = raw.strip()
    allowed = set(PROFILE.devices) | {"cpu"}
    if device not in allowed:
        raise HTTPException(
            status_code=400,
            detail=f"Ungültiges Gerät '{device}'. Erlaubt: {', '.join(sorted(allowed))}.",
        )
    return device


def _new_project_id() -> str:
    """Sichere, kollisionsarme ID: Zeitstempel + Zufall, nur [a-zA-Z0-9_-]."""
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    return f"{stamp}-{uuid.uuid4().hex[:8]}"


_MAX_PROJECT_TAGS = 20
_MAX_TAG_LEN = 40
_THUMB_MAX_PX = 240


def _sanitize_tags(raw: Any) -> list[str]:
    """Bereinigt Projekt-Tags: String-Liste, getrimmt, dedupliziert, begrenzt."""
    if not isinstance(raw, list):
        return []
    result: list[str] = []
    seen: set[str] = set()
    for item in raw:
        if not isinstance(item, str):
            continue
        tag = " ".join(item.strip().split())[:_MAX_TAG_LEN]
        if not tag:
            continue
        key = tag.casefold()
        if key in seen:
            continue
        seen.add(key)
        result.append(tag)
        if len(result) >= _MAX_PROJECT_TAGS:
            break
    return result


def _save_thumbnail_from_image(img: Image.Image, dest: Path) -> None:
    """Erzeugt ein kompaktes JPEG-Vorschaubild (max. 240 px) atomar."""
    thumb = _fit_longest_edge(img, _THUMB_MAX_PX)
    if thumb.mode != "RGB":
        if thumb.mode in ("RGBA", "LA") or (thumb.mode == "P" and "transparency" in thumb.info):
            bg = Image.new("RGB", thumb.size, (18, 20, 23))
            rgba = thumb.convert("RGBA")
            bg.paste(rgba, mask=rgba.split()[-1])
            thumb = bg
        else:
            thumb = thumb.convert("RGB")
    tmp = dest.with_suffix(".tmp.jpg")
    thumb.save(tmp, format="JPEG", quality=82, optimize=True)
    os.replace(tmp, dest)


def _ensure_project_thumbnail(project_dir: Path) -> Path | None:
    """Liefert thumb.jpg eines Projekts; erzeugt es bei Bedarf aus stage/work/original."""
    thumb_path = project_dir / "thumb.jpg"
    if thumb_path.is_file():
        return thumb_path

    candidates: list[Path] = [project_dir / "stage.png", project_dir / "work.png"]
    meta_path = project_dir / "project.json"
    if meta_path.is_file():
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            assets = meta.get("assets") or {}
            for key in ("stage", "work", "original"):
                fname = assets.get(key)
                if isinstance(fname, str) and _FILENAME_RE.match(fname):
                    candidates.append(project_dir / fname)
        except (OSError, ValueError):
            pass

    src_path: Path | None = None
    for cand in candidates:
        if cand.is_file():
            src_path = cand
            break
    if src_path is None:
        return None

    try:
        with Image.open(src_path) as img:
            img = ImageOps.exif_transpose(img)
            _save_thumbnail_from_image(img, thumb_path)
    except (UnidentifiedImageError, OSError, ValueError):
        return None
    return thumb_path if thumb_path.is_file() else None


def _deep_merge(base: dict[str, Any], update: dict[str, Any]) -> dict[str, Any]:
    """Flache Verschmelzung mit einem Level Deep-Merge für verschachtelte Dicts."""
    result = dict(base)
    for key, value in update.items():
        if isinstance(value, dict) and isinstance(result.get(key), dict):
            result[key] = _deep_merge(result[key], value)
        else:
            result[key] = value
    return result


# ---------------------------------------------------------------------------
# FastAPI-App
# ---------------------------------------------------------------------------
@asynccontextmanager
async def _lifespan(_app: FastAPI):
    _cleanup_stale_exports()
    try:
        yield
    finally:
        await _WARM_POOL.shutdown()


app = FastAPI(title="docu-motion", version="0.1.0", lifespan=_lifespan)


@app.get("/api/hardware")
def get_hardware() -> dict[str, Any]:
    """Aufgelöstes Hardware-Profil als JSON."""
    return asdict(PROFILE)


_LICENSES_PATH: Path = REPO_ROOT / "config" / "licenses.json"


def _load_licenses_config() -> dict[str, Any]:
    """Lädt config/licenses.json offline (mit sauberem Fallback bei fehlender Datei)."""
    if not _LICENSES_PATH.is_file():
        return {"schema_version": 1, "updated": "", "notes": [], "categories": []}
    try:
        data = json.loads(_LICENSES_PATH.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            return data
    except (OSError, ValueError):
        pass
    return {"schema_version": 1, "updated": "", "notes": [], "categories": []}


@app.get("/api/about")
def get_about() -> dict[str, Any]:
    """App-Informationen, aktives Hardware-Profil und Offline-Lizenzverzeichnis."""
    lic = _load_licenses_config()
    sys_info = PROFILE.system if isinstance(PROFILE.system, dict) else {}
    gpus_raw = sys_info.get("gpus") if isinstance(sys_info.get("gpus"), list) else []
    gpus = [
        {
            "name": g.get("name", ""),
            "vram_gib": g.get("vram_gib"),
        }
        for g in gpus_raw
        if isinstance(g, dict)
    ]
    return {
        "app": {
            "name": app.title,
            "version": app.version,
            "offline": True,
            "license_doc": "THIRD_PARTY_LICENSES.md",
            "updated": lic.get("updated", ""),
        },
        "hardware": {
            "profile_name": PROFILE.profile_name,
            "execution_mode": PROFILE.execution_mode,
            "dtype": PROFILE.dtype,
            "interactive_device": PROFILE.interactive_device,
            "batch_device": PROFILE.batch_device,
            "selected_encoder": PROFILE.selected_encoder,
            "available_encoders": list(PROFILE.available_encoders),
            "hf_offline": bool(PROFILE.hf_offline),
            "ram_gib": sys_info.get("ram_gib"),
            "gpus": gpus,
        },
        "notes": lic.get("notes", []),
        "categories": lic.get("categories", []),
    }


@app.get("/api/projects")
def list_projects() -> list[dict[str, Any]]:
    """Alle Unterordner von projects_dir mit project.json auflisten (neueste zuerst)."""
    projects: list[dict[str, Any]] = []
    if not PROJECTS_DIR.is_dir():
        return projects
    for child in sorted(PROJECTS_DIR.iterdir()):
        if not child.is_dir():
            continue
        meta = child / "project.json"
        if not meta.is_file():
            continue
        data = _read_project_json(child)
        assets = data.get("assets", {}) if isinstance(data.get("assets"), dict) else {}
        has_thumb = (
            (child / "thumb.jpg").is_file()
            or (child / "stage.png").is_file()
            or (child / "work.png").is_file()
            or bool(assets.get("original"))
        )
        projects.append(
            {
                "id": child.name,
                "name": str(data.get("name") or "").strip(),
                "mode": data.get("mode", ""),
                "tags": _sanitize_tags(data.get("tags", [])),
                "created": str(data.get("created") or ""),
                "assets": assets,
                "duration": data.get("duration", 0.0),
                "has_thumbnail": has_thumb,
            }
        )
    projects.sort(key=lambda p: (p["created"] or p["id"]), reverse=True)
    return projects


@app.post("/api/projects")
async def create_project(
    file: UploadFile = File(...),
    mode: str = Form("document"),
    name: str = Form(""),
    tags: str = Form(""),
) -> dict[str, Any]:
    """Bild-Upload annehmen, Projektordner mit Original/Work/Stage anlegen."""
    if not file.filename:
        raise HTTPException(status_code=400, detail="Keine Datei übermittelt.")

    # Upload in Blöcken lesen, damit übergroße Dateien den RAM nicht sprengen.
    chunks: list[bytes] = []
    total_bytes = 0
    while True:
        chunk = await file.read(1024 * 1024)
        if not chunk:
            break
        total_bytes += len(chunk)
        if total_bytes > _MAX_UPLOAD_BYTES:
            limit_mb = _MAX_UPLOAD_BYTES // (1024 * 1024)
            raise HTTPException(
                status_code=413,
                detail=f"Datei zu groß (Limit: {limit_mb} MB).",
            )
        chunks.append(chunk)
    raw = b"".join(chunks)
    if not raw:
        raise HTTPException(status_code=400, detail="Leere Datei.")

    # Bildformat prüfen; Unbekanntes verwerfen wir früh (400).
    try:
        probe = Image.open(BytesIO(raw))
        probe.verify()
        fmt = (probe.format or "").upper()
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"Kein gültiges Bild: {exc}") from exc

    if not fmt:
        raise HTTPException(status_code=400, detail="Unbekanntes Bildformat.")
    ext = _EXT_BY_FORMAT.get(fmt)
    if ext is None:
        # Unbekanntes Format: Endung aus dem Upload-Namen ableiten (gesäubert).
        candidate = Path(file.filename).suffix.lstrip(".").lower()
        ext = candidate if re.match(r"^[a-z0-9]{1,5}$", candidate) else "img"

    project_id = _new_project_id()
    project_dir = PROJECTS_DIR / project_id
    project_dir.mkdir(parents=True, exist_ok=False)

    try:
        # Originaldatei unverändert speichern.
        original_name = f"original.{ext}"
        (project_dir / original_name).write_bytes(raw)

        # EXIF-Orientierung korrigieren, dann Work-/Stage-Varianten erzeugen.
        img = Image.open(BytesIO(raw))
        img = ImageOps.exif_transpose(img)

        work = _fit_longest_edge(img, PROFILE.max_work_px)
        work.save(project_dir / "work.png", format="PNG")

        stage = _fit_longest_edge(img, PROFILE.max_stage_px)
        stage.save(project_dir / "stage.png", format="PNG")
        _save_thumbnail_from_image(stage, project_dir / "thumb.jpg")

        parsed_tags = _sanitize_tags([t for t in tags.split(",")]) if tags else []
        meta: dict[str, Any] = {
            "schema_version": 1,
            "id": project_id,
            "name": name.strip(),
            "mode": mode.strip() or "document",
            "tags": parsed_tags,
            "created": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "fps": 25,
            "duration": 6.0,
            "resolution": [1920, 1080],
            "assets": {
                "original": original_name,
                "work": "work.png",
                "stage": "stage.png",
                "depth": None,
            },
            "cutout": dict(_DEFAULT_CUTOUT),
            "effects": dict(_DEFAULT_EFFECTS),
            "keyframes": json.loads(json.dumps(_DEFAULT_KEYFRAMES)),
        }
        _atomic_write_json(project_dir / "project.json", meta)
    except Exception:
        # Bei Fehlern den unvollständigen Projektordner wieder entfernen.
        shutil.rmtree(project_dir, ignore_errors=True)
        raise

    return {"id": project_id, "project": meta}


@app.get("/api/projects/{project_id}")
def get_project(project_id: str) -> dict[str, Any]:
    """project.json eines Projekts lesen."""
    project_dir = _project_dir(project_id)
    return _read_project_json(project_dir)


@app.put("/api/projects/{project_id}")
def update_project(project_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    """project.json aktualisieren (nur validierte IDs, keine absoluten Asset-Pfade)."""
    project_dir = _project_dir(project_id)
    current = _read_project_json(project_dir)

    if not isinstance(payload, dict) or not payload:
        raise HTTPException(status_code=400, detail="Leerer oder ungültiger Payload.")

    # Assets validieren: nur relative Dateinamen erlauben.
    if "assets" in payload:
        assets = payload["assets"]
        if not isinstance(assets, dict):
            raise HTTPException(status_code=400, detail="'assets' muss ein Objekt sein.")
        clean_assets: dict[str, Any] = {}
        for key, value in assets.items():
            k = str(key)
            if k == "mask_candidates":
                if not isinstance(value, list):
                    raise HTTPException(
                        status_code=400,
                        detail="'assets.mask_candidates' muss eine Liste von Dateinamen sein.",
                    )
                clean_list: list[str] = []
                for item in value:
                    sanitized = _sanitize_asset_name(item)
                    if sanitized is None or not _MASK_CANDIDATE_RE.match(sanitized):
                        raise HTTPException(
                            status_code=400,
                            detail=f"Ungültiger Kandidaten-Dateiname: {item!r}",
                        )
                    clean_list.append(sanitized)
                clean_assets[k] = clean_list
            else:
                clean_assets[k] = _sanitize_asset_name(value)
        payload = {k: v for k, v in payload.items() if k != "assets"}
        payload["assets"] = clean_assets

    # ID darf nicht überschrieben werden.
    payload.pop("id", None)

    # Tags validieren und bereinigen (Liste kurzer Strings).
    if "tags" in payload:
        if not isinstance(payload["tags"], list):
            raise HTTPException(status_code=400, detail="'tags' muss eine Liste von Strings sein.")
        payload = {**payload, "tags": _sanitize_tags(payload["tags"])}

    # Vorhandenen Vektor-Masken-Entwurf nie versehentlich überschreiben:
    # nur validierte vector_mask-Payloads übernehmen, sonst den aktuellen
    # (bereits in project.json gespeicherten) Entwurf per Deep-Merge behalten.
    if "vector_mask" in payload and not _is_valid_vector_mask(payload["vector_mask"]):
        payload.pop("vector_mask", None)

    with _project_lock(project_id):
        current = _read_project_json(project_dir)
        updated = _deep_merge(current, payload)
        _atomic_write_json(project_dir / "project.json", updated)
    return updated


@app.delete("/api/projects/{project_id}")
def delete_project(project_id: str) -> dict[str, Any]:
    """Projektordner vollständig entfernen (pfadgesichert)."""
    project_dir = _project_dir(project_id)
    with _project_lock(project_id):
        if not project_dir.is_dir():
            raise HTTPException(status_code=404, detail="Projekt nicht gefunden.")
        shutil.rmtree(project_dir)
    with _PROJECT_LOCKS_GUARD:
        _PROJECT_LOCKS.pop(project_id, None)
    return {"id": project_id, "deleted": True}


_MAX_BUNDLE_UPLOAD_BYTES = 512 * 1024 * 1024      # 512 MB komprimiertes ZIP
_MAX_BUNDLE_UNZIPPED_BYTES = 768 * 1024 * 1024    # 768 MB entpackt (Zip-Bomb-Schutz)
_MAX_BUNDLE_FILES = 200


@app.get("/api/projects/{project_id}/bundle")
def export_project_bundle(project_id: str) -> FileResponse:
    """Kompletten Projektordner (relative Pfade unverändert) als .zip-Paket ausliefern."""
    project_dir = _project_dir(project_id)
    meta = _read_project_json(project_dir)

    raw_name = str(meta.get("name") or project_id).strip()
    safe_slug = re.sub(r"[^a-zA-Z0-9._-]+", "_", raw_name).strip("._-")[:48] or project_id
    download_name = f"{safe_slug}_{project_id}.zip"

    fd, tmp_name = tempfile.mkstemp(prefix=f"bundle_{project_id}_", suffix=".zip")
    os.close(fd)
    tmp_zip = Path(tmp_name)
    try:
        with _project_lock(project_id):
            with zipfile.ZipFile(tmp_zip, mode="w", compression=zipfile.ZIP_DEFLATED, compresslevel=1) as zf:
                for entry in sorted(project_dir.iterdir(), key=lambda p: p.name):
                    # Nur flache reguläre Projektdateien einpacken (keine _export_*-Ordner, keine Symlinks/Temp-Dateien)
                    if entry.is_symlink() or not entry.is_file():
                        continue
                    if entry.name.startswith(".") or entry.name.endswith(".tmp"):
                        continue
                    if not _FILENAME_RE.match(entry.name):
                        continue
                    zf.write(entry, arcname=entry.name)
    except Exception:
        tmp_zip.unlink(missing_ok=True)
        raise

    return FileResponse(
        tmp_zip,
        media_type="application/zip",
        filename=download_name,
        background=BackgroundTask(tmp_zip.unlink, missing_ok=True),
    )


@app.post("/api/projects/import", status_code=201)
async def import_project_bundle(
    file: UploadFile = File(...),
    name: str | None = Form(default=None),
) -> dict[str, Any]:
    """Projekt-Paket (.zip) sicher entpacken (Zip-Slip- & Größen-Schutz) und lokal anlegen."""
    PROJECTS_DIR.mkdir(parents=True, exist_ok=True)

    fd, tmp_zip_name = tempfile.mkstemp(prefix="import_bundle_", suffix=".zip")
    os.close(fd)
    tmp_zip = Path(tmp_zip_name)
    staging_dir: Path | None = None

    try:
        # 1) Stream-Upload mit Größenlimit
        written = 0
        with tmp_zip.open("wb") as out:
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                written += len(chunk)
                if written > _MAX_BUNDLE_UPLOAD_BYTES:
                    raise HTTPException(status_code=413, detail="Projekt-Paket überschreitet das Größenlimit (512 MB).")
                out.write(chunk)
        if written < 22:
            raise HTTPException(status_code=400, detail="Datei ist leer oder kein gültiges ZIP-Archiv.")

        if not zipfile.is_zipfile(tmp_zip):
            raise HTTPException(status_code=400, detail="Datei ist kein gültiges ZIP-Archiv.")

        new_id = _new_project_id()
        staging_dir = PROJECTS_DIR / f".import_{new_id}_{secrets.token_hex(4)}"
        staging_dir.mkdir(parents=True, exist_ok=False)

        total_unpacked = 0
        extracted_files = 0
        has_project_json = False

        with zipfile.ZipFile(tmp_zip, mode="r") as zf:
            infos = [info for info in zf.infolist() if not info.is_dir()]
            if not infos:
                raise HTTPException(status_code=400, detail="ZIP-Archiv enthält keine Dateien.")
            if len(infos) > _MAX_BUNDLE_FILES:
                raise HTTPException(status_code=400, detail=f"ZIP-Archiv enthält zu viele Dateien (max. {_MAX_BUNDLE_FILES}).")

            # Optionalen gemeinsamen Top-Level-Ordner erkennen (z. B. beim manuellen Zippen)
            normalized_parts: list[tuple[zipfile.ZipInfo, list[str]]] = []
            for info in infos:
                # Symlinks ablehnen (POSIX S_IFLNK = 0o120000)
                if ((info.external_attr >> 16) & 0o170000) == 0o120000:
                    raise HTTPException(status_code=400, detail="Symlinks im ZIP-Archiv sind nicht erlaubt.")
                raw_path = info.filename.replace("\\", "/")
                if raw_path.startswith("/") or ".." in raw_path.split("/"):
                    raise HTTPException(status_code=400, detail=f"Unsicherer Pfad im ZIP-Archiv: '{info.filename}'.")
                parts = [p for p in raw_path.split("/") if p and p != "."]
                if not parts:
                    continue
                normalized_parts.append((info, parts))

            strip_prefix: str | None = None
            if normalized_parts and all(len(parts) == 2 for _, parts in normalized_parts):
                roots = {parts[0] for _, parts in normalized_parts}
                if len(roots) == 1:
                    strip_prefix = next(iter(roots))

            staging_resolved = staging_dir.resolve()
            seen_names: set[str] = set()

            for info, parts in normalized_parts:
                if strip_prefix and len(parts) == 2 and parts[0] == strip_prefix:
                    rel_parts = parts[1:]
                else:
                    rel_parts = parts
                if len(rel_parts) != 1:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Unterverzeichnisse im Projekt-Paket sind nicht erlaubt: '{info.filename}'.",
                    )
                fname = rel_parts[0]
                if not _FILENAME_RE.match(fname) or fname in seen_names:
                    raise HTTPException(status_code=400, detail=f"Unzulässiger oder doppelter Dateiname: '{fname}'.")
                seen_names.add(fname)

                dest_path = (staging_dir / fname).resolve()
                if dest_path.parent != staging_resolved:
                    raise HTTPException(status_code=400, detail="Zip-Slip-Versuch blockiert.")

                with zf.open(info, "r") as src, dest_path.open("wb") as dst:
                    while True:
                        buf = src.read(1024 * 1024)
                        if not buf:
                            break
                        total_unpacked += len(buf)
                        if total_unpacked > _MAX_BUNDLE_UNZIPPED_BYTES:
                            raise HTTPException(status_code=413, detail="Entpackte Größe überschreitet das Limit (768 MB).")
                        dst.write(buf)
                extracted_files += 1
                if fname == "project.json":
                    has_project_json = True

        if not has_project_json:
            raise HTTPException(status_code=400, detail="ZIP-Archiv enthält keine 'project.json'.")

        try:
            meta = json.loads((staging_dir / "project.json").read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise HTTPException(status_code=400, detail=f"project.json im Archiv ist ungültig: {exc}") from exc
        if not isinstance(meta, dict):
            raise HTTPException(status_code=400, detail="project.json im Archiv muss ein JSON-Objekt sein.")

        # Relative Asset-Pfade validieren (keine Traversal-Pfade in project.json)
        assets = meta.get("assets")
        if isinstance(assets, dict):
            for k, v in list(assets.items()):
                if isinstance(v, str) and v:
                    if not _FILENAME_RE.match(v) or ".." in v:
                        raise HTTPException(status_code=400, detail=f"Ungültiger Asset-Pfad in project.json: '{k}={v}'.")

        meta["id"] = new_id
        if name and name.strip():
            meta["name"] = name.strip()[:120]
        elif not isinstance(meta.get("name"), str) or not meta["name"].strip():
            meta["name"] = new_id
        _atomic_write_json(staging_dir / "project.json", meta)

        target_dir = PROJECTS_DIR / new_id
        staging_dir.rename(target_dir)
        staging_dir = None

        return {
            "id": new_id,
            "name": meta["name"],
            "files_imported": extracted_files,
            "project": meta,
        }
    finally:
        tmp_zip.unlink(missing_ok=True)
        if staging_dir is not None and staging_dir.exists():
            shutil.rmtree(staging_dir, ignore_errors=True)


@app.get("/api/projects/{project_id}/thumbnail")
def get_project_thumbnail(project_id: str) -> FileResponse:
    """Kompaktes JPEG-Vorschaubild eines Projekts ausliefern (erzeugt es bei Bedarf)."""
    project_dir = _project_dir(project_id)
    thumb_path = project_dir / "thumb.jpg"
    if not thumb_path.is_file():
        with _project_lock(project_id):
            thumb_path = _ensure_project_thumbnail(project_dir)
    if thumb_path is None or not thumb_path.is_file():
        raise HTTPException(status_code=404, detail="Kein Vorschaubild verfügbar.")
    return FileResponse(
        thumb_path,
        media_type="image/jpeg",
        headers={"Cache-Control": "public, max-age=3600"},
    )


@app.get("/api/projects/{project_id}/files/{filename}")
def get_project_file(project_id: str, filename: str) -> FileResponse:
    """Projektdatei ausliefern – strikt auf den Projektordner begrenzt."""
    project_dir = _project_dir(project_id)

    if not _FILENAME_RE.match(filename) or ".." in filename:
        raise HTTPException(status_code=400, detail="Ungültiger Dateiname.")

    file_path = (project_dir / filename).resolve()
    # Doppelte Absicherung: aufgelöster Pfad muss innerhalb des Projektordners liegen.
    if file_path.parent != project_dir.resolve() or not file_path.is_file():
        raise HTTPException(status_code=404, detail="Datei nicht gefunden.")

    media_type, _ = mimetypes.guess_type(file_path.name)
    return FileResponse(file_path, media_type=media_type or "application/octet-stream")


@app.post("/api/projects/{project_id}/depth")
async def project_depth(
    project_id: str,
    backend: str = "auto",
    payload: dict[str, Any] | None = Body(default=None),
) -> dict[str, Any]:
    """Tiefen-Schätzung per Subprozess-Worker (app.workers.depth_worker).

    ``backend`` wahlweise als Query-Parameter oder im JSON-Body
    (``{"backend": "auto"|"dummy"|"da3"}``). Der Job läuft unter einem
    Geräte-Lock (im Museum-Profil bzw. bei ``single_gpu_job_lock`` global).
    Danach wird ``assets.depth = "depth_16bit.png"`` in project.json gesetzt.
    """
    project_dir = _project_dir(project_id)
    input_path = project_dir / "work.png"
    if not input_path.is_file():
        raise HTTPException(status_code=404, detail="work.png fehlt – kein Arbeitsbild im Projekt.")

    if payload is None:
        payload = {}
    backend = str(payload.get("backend") or backend or "auto").lower().strip()
    if backend not in ("auto", "dummy", "da3"):
        raise HTTPException(status_code=400, detail="backend muss auto, dummy oder da3 sein.")
    device = _resolve_job_device(payload)

    output_path = project_dir / "depth_16bit.png"
    cmd = [
        sys.executable, "-m", "app.workers.depth_worker",
        "--input", str(input_path),
        "--output", str(output_path),
        "--backend", backend,
        "--device", device,
    ]

    result = await _run_ai_job(
        kind="depth",
        device=device,
        cmd=cmd,
        kwargs={
            "input_path": str(input_path),
            "output_path": str(output_path),
            "backend": backend,
            "device": device,
        },
        label="depth_worker",
    )

    # project.json aktualisieren: assets.depth = "depth_16bit.png" (atomar).
    with _project_lock(project_id):
        (project_dir / "depth_16bit_undo.png").unlink(missing_ok=True)
        (project_dir / "depth_16bit_orig.png").unlink(missing_ok=True)
        meta = _read_project_json(project_dir)
        assets = meta.get("assets")
        if not isinstance(assets, dict):
            assets = {}
        assets["depth"] = "depth_16bit.png"
        meta["assets"] = assets
        _atomic_write_json(project_dir / "project.json", meta)

    result["depth_asset"] = "depth_16bit.png"
    return result


@app.post("/api/projects/{project_id}/segment")
async def project_segment(
    project_id: str,
    payload: dict[str, Any] | None = Body(default=None),
) -> dict[str, Any]:
    """SAM-2.1-Segmentierung per Subprozess-Worker (app.workers.sam_worker).

    JSON-Body: ``points`` (Liste ``[[x, y, label], ...]``), ``box``
    (``[x1, y1, x2, y2]``), ``multimask`` (bool, Default ``true``),
    ``feather`` (int, Default ``0``), ``device`` (Default
    ``PROFILE.interactive_device``). Mindestens ``points`` oder ``box``
    muss gesetzt sein. Koordinaten werden passend zur ``work.png``-Auflösung
    vom Client geschickt (der Worker validiert/clippt sie).
    Danach wird ``assets.mask = "mask.png"`` (plus Kandidatenliste) in
    project.json gesetzt.
    """
    project_dir = _project_dir(project_id)
    input_path = project_dir / "work.png"
    if not input_path.is_file():
        raise HTTPException(status_code=404, detail="work.png fehlt – kein Arbeitsbild im Projekt.")

    if payload is None:
        payload = {}

    # Leere Listen wie „nicht gesetzt" behandeln: das Frontend sendet bei einem
    # reinen Box-Prompt points: [] mit, was der Worker ablehnt (-> 500).
    points = payload.get("points") or None
    box = payload.get("box") or None
    if points is None and box is None:
        raise HTTPException(status_code=400, detail="Mindestens 'points' oder 'box' erforderlich.")

    spec = _layer_spec(payload.get("layer"))
    multimask = bool(payload.get("multimask", True))
    use_prev_mask = bool(payload.get("use_prev_mask", False))
    try:
        feather = int(payload.get("feather", 0))
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=400, detail="feather muss eine Ganzzahl sein.") from exc
    device = _resolve_job_device(payload)

    output_path = project_dir / spec["mask_file"]
    logits_path = project_dir / spec["logits_file"]
    mask_input_arg = str(logits_path) if (use_prev_mask and logits_path.is_file()) else None
    cmd = [
        sys.executable, "-m", "app.workers.sam_worker",
        "--input", str(input_path),
        "--output", str(output_path),
        "--device", device,
        "--feather", str(feather),
        "--logits-out", str(logits_path),
    ]
    if mask_input_arg is not None:
        cmd += ["--mask-input", mask_input_arg]
    if points is not None:
        cmd += ["--points", json.dumps(points, ensure_ascii=False)]
    if box is not None:
        cmd += ["--box", json.dumps(box, ensure_ascii=False)]

    tmp_cand_dir: Path | None = None
    cand_dir_arg: str | None = None
    if multimask:
        # Alte Kandidatenmasken & -Logits der gewählten Ebene entfernen.
        for old in project_dir.glob(f"{spec['cand_prefix']}*.png"):
            if old.is_file() and spec["cand_re"].match(old.name):
                old.unlink(missing_ok=True)
        for old_l in project_dir.glob(f"{spec['logits_prefix']}*.npy"):
            if old_l.is_file():
                old_l.unlink(missing_ok=True)
        if spec["layer"] == "mid":
            tmp_cand_dir = Path(tempfile.mkdtemp(prefix="dm_sam_mid_"))
            cand_dir_arg = str(tmp_cand_dir)
        else:
            cand_dir_arg = str(project_dir)
        cmd += ["--multimask", "--candidates-dir", cand_dir_arg]

    try:
        result = await _run_ai_job(
            kind="sam",
            device=device,
            cmd=cmd,
            kwargs={
                "input_path": str(input_path),
                "output_path": str(output_path),
                "device": device,
                "points": json.dumps(points, ensure_ascii=False) if points is not None else None,
                "box": json.dumps(box, ensure_ascii=False) if box is not None else None,
                "multimask": multimask,
                "candidates_dir": cand_dir_arg,
                "feather": feather,
                "mask_input_path": mask_input_arg,
                "logits_out_path": str(logits_path),
            },
            label="sam_worker",
        )

        # Bei Mittelgrund-Kandidaten aus dem Temp-Ordner nach mask_mid_<n>.png umbenennen.
        if tmp_cand_dir is not None:
            for cand in sorted(tmp_cand_dir.glob("mask_*.png")):
                if cand.is_file() and _MASK_CANDIDATE_RE.match(cand.name):
                    idx_str = cand.name[len("mask_"):-len(".png")]
                    _atomic_write_bytes(project_dir / f"mask_mid_{idx_str}.png", cand.read_bytes())
            for cand_l in sorted(tmp_cand_dir.glob("mask_logits_*.npy")):
                if cand_l.is_file():
                    idx_str = cand_l.name[len("mask_logits_"):-len(".npy")]
                    _atomic_write_bytes(project_dir / f"mask_mid_logits_{idx_str}.npy", cand_l.read_bytes())
    finally:
        if tmp_cand_dir is not None:
            shutil.rmtree(tmp_cand_dir, ignore_errors=True)

    # project.json aktualisieren (atomar).
    with _project_lock(project_id):
        meta = _read_project_json(project_dir)
        assets = meta.get("assets")
        if not isinstance(assets, dict):
            assets = {}
        assets[spec["asset_key"]] = spec["mask_file"]
        if multimask:
            prefix_len = len(spec["cand_prefix"])
            candidate_names = sorted(
                (
                    p.name
                    for p in project_dir.glob(f"{spec['cand_prefix']}*.png")
                    if p.is_file() and spec["cand_re"].match(p.name)
                ),
                key=lambda name: int(name[prefix_len:-len(".png")]),
            )
            assets[spec["cand_key"]] = candidate_names
            selected_index = result.get("selected_index")
            sel_name = f"{spec['cand_prefix']}{selected_index}.png" if isinstance(selected_index, int) else None
            if sel_name and sel_name in candidate_names:
                assets[spec["sel_key"]] = sel_name
        else:
            assets[spec["cand_key"]] = []
            assets.pop(spec["sel_key"], None)
        meta["assets"] = assets
        _atomic_write_json(project_dir / "project.json", meta)

    result["mask_asset"] = spec["mask_file"]
    result["layer"] = spec["layer"]
    return result


def _auto_prompt_from_depth(
    depth_path: Path, work_w: int, work_h: int
) -> tuple[list[float], list[list[float]]]:
    """Leitet aus depth_16bit.png (vorne = hell) automatisch Box + Startpunkte ab (0 MB VRAM)."""
    import cv2
    import numpy as np

    raw = cv2.imread(str(depth_path), cv2.IMREAD_UNCHANGED)
    if raw is None:
        raise HTTPException(status_code=500, detail="Tiefenkarte unlesbar.")
    if raw.ndim == 3:
        raw = raw[:, :, 0]
    d = raw.astype(np.float32)
    if d.shape[:2] != (work_h, work_w):
        d = cv2.resize(d, (work_w, work_h), interpolation=cv2.INTER_AREA)
    dmin, dmax = float(d.min()), float(d.max())
    if dmax <= dmin:
        # Flache Tiefenkarte -> konservativer zentraler Rahmen
        box = [work_w * 0.2, work_h * 0.15, work_w * 0.8, work_h * 0.85]
        pts = [[work_w * 0.5, work_h * 0.5, 1]]
        return box, pts

    norm = (d - dmin) / (dmax - dmin)
    otsu_val, _ = cv2.threshold((norm * 255.0).astype(np.uint8), 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    thresh = max(float(otsu_val) / 255.0, float(np.percentile(norm, 72)), 1e-4)
    fg = (norm > thresh).astype(np.uint8) * 255
    num, labels, stats, centroids = cv2.connectedComponentsWithStats(fg, connectivity=8)

    best_lbl = -1
    best_area = 0
    for lbl in range(1, num):
        area = int(stats[lbl, cv2.CC_STAT_AREA])
        if area > best_area:
            best_area = area
            best_lbl = lbl

    if best_lbl < 0 or best_area < max(16, int(work_w * work_h * 0.005)):
        box = [work_w * 0.2, work_h * 0.15, work_w * 0.8, work_h * 0.85]
        pts = [[work_w * 0.5, work_h * 0.5, 1]]
        return box, pts

    x = int(stats[best_lbl, cv2.CC_STAT_LEFT])
    y = int(stats[best_lbl, cv2.CC_STAT_TOP])
    bw = int(stats[best_lbl, cv2.CC_STAT_WIDTH])
    bh = int(stats[best_lbl, cv2.CC_STAT_HEIGHT])
    pad_x = max(4, int(round(bw * 0.04)))
    pad_y = max(4, int(round(bh * 0.04)))
    x1 = float(max(0, x - pad_x))
    y1 = float(max(0, y - pad_y))
    x2 = float(min(work_w - 1, x + bw + pad_x))
    y2 = float(min(work_h - 1, y + bh + pad_y))
    box = [x1, y1, x2, y2]

    # Positiver Schwerpunkt innerhalb des Vordergrund-Clusters
    cx, cy = float(centroids[best_lbl][0]), float(centroids[best_lbl][1])
    pts: list[list[float]] = [[round(cx, 1), round(cy, 1), 1]]

    # Optional bis zu 2 negative Hintergrundpunkte aus den dunkelsten (fernsten) Ecken
    bg_thresh = float(np.percentile(norm, 25))
    for bx, by in ((int(work_w * 0.05), int(work_h * 0.05)), (int(work_w * 0.95), int(work_h * 0.05))):
        if norm[by, bx] <= bg_thresh and not (x1 <= bx <= x2 and y1 <= by <= y2):
            pts.append([float(bx), float(by), 0])
    return box, pts


@app.post("/api/projects/{project_id}/segment/auto")
async def project_segment_auto(
    project_id: str,
    payload: dict[str, Any] | None = Body(default=None),
) -> dict[str, Any]:
    """1-Klick-Motivvorschlag: nutzt BiRefNet (ONNX, weiches Alpha), falls lokal
    vorhanden, sonst Fallback auf Tiefenkarten-Heuristik + SAM 2.1.

    Optionaler JSON-Body: ``backend`` (``"auto"`` | ``"birefnet"`` | ``"sam"``),
    ``feather`` (int, Default ``0``), ``device`` (Default ``PROFILE.interactive_device``).
    """
    from app.workers.matting_worker import birefnet_available  # noqa: PLC0415

    project_dir = _project_dir(project_id)
    work_path = project_dir / "work.png"
    if not work_path.is_file():
        raise HTTPException(status_code=404, detail="work.png fehlt.")

    req = payload if isinstance(payload, dict) else {}
    backend = str(req.get("backend", "auto") or "auto").lower().strip()
    if backend not in ("auto", "birefnet", "sam"):
        raise HTTPException(
            status_code=400,
            detail=f"Unbekanntes backend '{backend}'. Erlaubt: auto, birefnet, sam.",
        )
    try:
        feather = max(0, int(req.get("feather", 0)))
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"Ungültiges feather: {exc}") from exc

    has_birefnet = birefnet_available()
    if backend == "birefnet" and not has_birefnet:
        raise HTTPException(
            status_code=503,
            detail="BiRefNet-ONNX-Modell oder onnxruntime fehlt (erwartet unter models/birefnet/).",
        )

    if backend == "birefnet" or (backend == "auto" and has_birefnet):
        device = _resolve_job_device(req)
        output_path = project_dir / "mask.png"
        cmd = [
            sys.executable, "-m", "app.workers.matting_worker",
            "--input", str(work_path),
            "--output", str(output_path),
            "--device", device,
            "--feather", str(feather),
        ]
        result = await _run_ai_job(
            kind="matting",
            device=device,
            cmd=cmd,
            kwargs={
                "input_path": str(work_path),
                "output_path": str(output_path),
                "device": device,
                "feather": feather,
            },
            label="matting_worker",
        )

        # Alte SAM-Kandidaten/Logits bereinigen, damit der Masken-Zustand konsistent bleibt.
        for old_c in project_dir.glob("mask_*.png"):
            if _MASK_CANDIDATE_RE.match(old_c.name) and old_c.is_file():
                old_c.unlink(missing_ok=True)
        for old_l in project_dir.glob("mask_logits*.npy"):
            if old_l.is_file():
                old_l.unlink(missing_ok=True)

        with _project_lock(project_id):
            meta = _read_project_json(project_dir)
            assets = meta.get("assets")
            if not isinstance(assets, dict):
                assets = {}
            assets["mask"] = "mask.png"
            assets["mask_candidates"] = []
            assets.pop("mask_selected", None)
            meta["assets"] = assets
            _atomic_write_json(project_dir / "project.json", meta)

        result["mask_asset"] = "mask.png"
        result["method"] = "birefnet"
        return result

    depth_path = project_dir / "depth_16bit.png"
    if not depth_path.is_file():
        raise HTTPException(
            status_code=400,
            detail="Tiefenkarte fehlt – bitte zuerst „Tiefe berechnen“ ausführen (oder BiRefNet-ONNX unter models/birefnet/ ablegen).",
        )

    with Image.open(work_path) as im:
        work_w, work_h = im.size

    box, points = _auto_prompt_from_depth(depth_path, work_w, work_h)
    res = await project_segment(
        project_id,
        payload={"box": box, "points": points, "multimask": True, "feather": feather, "use_prev_mask": False},
    )
    res["auto_box"] = box
    res["auto_points"] = points
    res["method"] = "depth_sam"
    return res


@app.post("/api/projects/{project_id}/mask/select")
async def project_mask_select(
    project_id: str,
    payload: dict[str, Any] | None = Body(default=None),
) -> dict[str, Any]:
    """Kandidatenmaske als aktive Maske auswählen.

    JSON-Body: ``{"index": 0}`` oder ``{"filename": "mask_0.png"}``
    (sonst HTTP 400). Akzeptiert werden nur Namen, die in
    ``assets.mask_candidates`` stehen, auf ``^mask_\\d+\\.png$``
    matchen und direkt im Projektordner liegen. Die ausgewählte Datei
    wird atomar nach ``mask.png`` **kopiert** (nicht verschoben, damit
    beliebig hin- und herschaltbar bleibt).
    """
    project_dir = _project_dir(project_id)
    if payload is None:
        payload = {}
    spec = _layer_spec(payload.get("layer"))

    # Ziel-Dateinamen aus 'index' oder 'filename' ableiten.
    filename: str | None = None
    index = payload.get("index")
    raw_filename = payload.get("filename")
    if isinstance(index, int) and not isinstance(index, bool):
        filename = f"{spec['cand_prefix']}{index}.png"
    elif isinstance(raw_filename, str):
        filename = raw_filename.strip()
    if filename is None or not spec["cand_re"].match(filename):
        raise HTTPException(
            status_code=400,
            detail=f"Ungültige Auswahl: 'index' (Ganzzahl) oder 'filename' ({spec['cand_prefix']}<n>.png) erforderlich.",
        )

    # Nur registrierte Kandidaten akzeptieren.
    meta = _read_project_json(project_dir)
    assets = meta.get("assets")
    candidates = assets.get(spec["cand_key"]) if isinstance(assets, dict) else None
    if not isinstance(candidates, list) or filename not in candidates:
        raise HTTPException(status_code=404, detail=f"Kandidat nicht in assets.{spec['cand_key']}.")

    # Pfadprüfung wie in get_project_file: muss direkt im Projektordner liegen.
    src = (project_dir / filename).resolve()
    if src.parent != project_dir.resolve() or not src.is_file():
        raise HTTPException(status_code=404, detail="Datei nicht gefunden.")

    # Atomar kopieren (+ zugehörige Low-Res-Logits, falls vorhanden) + project.json aktualisieren.
    cand_idx = filename[len(spec["cand_prefix"]) : -len(".png")]
    src_logits = project_dir / f"{spec['logits_prefix']}{cand_idx}.npy"
    with _project_lock(project_id):
        _atomic_write_bytes(project_dir / spec["mask_file"], src.read_bytes())
        if src_logits.is_file():
            _atomic_write_bytes(project_dir / spec["logits_file"], src_logits.read_bytes())
        meta = _read_project_json(project_dir)
        assets = meta.get("assets") if isinstance(meta.get("assets"), dict) else {}
        assets[spec["asset_key"]] = spec["mask_file"]
        assets[spec["sel_key"]] = filename
        meta["assets"] = assets
        _atomic_write_json(project_dir / "project.json", meta)

    return {"mask_asset": spec["mask_file"], "mask_selected": filename, "layer": spec["layer"]}


def _rasterize_vector_mask(
    points: list[dict[str, Any]], width: int, height: int, roundness: float
) -> Any:
    """Vektor-Polygon (normalisierte Punkte 0..1) in eine uint8-Maske rasterisieren.

    2x-Supersampling gegen Treppeneffekte. Abgerundete Ecken über eine
    quadratische Bézier-Kurve (Kontrollpunkt = Polygon-Ecke P); Punkte mit
    ``sharp=True`` (oder ``roundness <= 0``) bleiben hart. Liefert uint8
    (0..255) in exakt ``(width, height)`` – passend zur ``work.png``-Größe.
    """
    import cv2
    import numpy as np

    scale = 2
    canvas = np.zeros((height * scale, width * scale), dtype=np.uint8)

    n = len(points)
    out: list[list[float]] = []
    for i, p in enumerate(points):
        px = float(p["x"]) * width * scale
        py = float(p["y"]) * height * scale
        rad = max(0.0, float(roundness)) * scale
        if bool(p.get("sharp", False)) or rad <= 0 or n < 3:
            out.append([px, py])
            continue

        prev = points[(i - 1) % n]
        nxt = points[(i + 1) % n]
        v1 = (
            float(prev["x"]) * width * scale - px,
            float(prev["y"]) * height * scale - py,
        )
        v2 = (
            float(nxt["x"]) * width * scale - px,
            float(nxt["y"]) * height * scale - py,
        )
        l1 = math.hypot(v1[0], v1[1])
        l2 = math.hypot(v2[0], v2[1])
        if l1 < 1e-6 or l2 < 1e-6:
            out.append([px, py])
            continue

        d = min(rad, 0.48 * l1, 0.48 * l2)
        p1 = (px + (v1[0] / l1) * d, py + (v1[1] / l1) * d)
        p2 = (px + (v2[0] / l2) * d, py + (v2[1] / l2) * d)

        # Quadratische Bézier-Kurve p1 -> P -> p2 abtasten.
        steps = max(6, min(28, int(math.ceil(d / 2.0))))
        for s in range(steps + 1):
            t = s / steps
            u = 1 - t
            out.append([
                u * u * p1[0] + 2 * u * t * px + t * t * p2[0],
                u * u * p1[1] + 2 * u * t * py + t * t * p2[1],
            ])

    if len(out) >= 3:
        cv2.fillPoly(canvas, [np.round(np.asarray(out)).astype(np.int32)], 255)

    return cv2.resize(canvas, (width, height), interpolation=cv2.INTER_AREA)


def _clean_vector_path_item(item: Any, index: int = 0) -> dict[str, Any]:
    """Validiert und bereinigt ein einzelnes Pfad-Objekt einer Vektor-Maske (v2).

    Erwartet ein Objekt mit ``points`` (3..500 × ``{x, y, sharp?}``,
    normalisiert auf 0.0..1.0), optionalem ``roundness`` (0.0..100.0,
    Default 0.0), optionalem ``mode`` (``replace`` | ``add`` |
    ``subtract``, Default ``replace``), optionalem ``id`` (max. 40
    Zeichen, Fallback ``p<index+1>``), optionalem ``name`` (max. 60
    Zeichen, getrimmt, Fallback ``Pfad <index+1>``) sowie optionalem
    ``enabled`` (bool, Default ``True``).

    Raise:
        ValueError: Bei ungültigen Feldern, mit deutscher Fehlermeldung.
    """
    if not isinstance(item, dict):
        raise ValueError("Jeder Pfad muss ein Objekt sein.")
    pts = item.get("points")
    if not isinstance(pts, list) or not (3 <= len(pts) <= 500):
        raise ValueError("'points' muss eine Liste mit 3..500 Punkten sein.")
    clean_points: list[dict[str, Any]] = []
    for p in pts:
        if not isinstance(p, dict):
            raise ValueError("Jeder Punkt muss ein Objekt sein.")
        x, y = p.get("x"), p.get("y")
        for v in (x, y):
            if isinstance(v, bool) or not isinstance(v, (int, float)):
                raise ValueError("'x' und 'y' müssen Zahlen sein.")
            if not math.isfinite(float(v)):
                raise ValueError("'x' und 'y' müssen endliche Zahlen sein.")
        clean_points.append({
            "x": min(1.0, max(0.0, float(x))),
            "y": min(1.0, max(0.0, float(y))),
            "sharp": bool(p.get("sharp", False)),
        })
    roundness = item.get("roundness", 0.0)
    if isinstance(roundness, bool) or not isinstance(roundness, (int, float)):
        raise ValueError("'roundness' muss eine Zahl sein.")
    roundness = float(roundness)
    if not math.isfinite(roundness) or roundness < 0 or roundness > 100:
        raise ValueError("'roundness' muss zwischen 0 und 100 liegen.")
    mode = item.get("mode", "replace")
    if mode not in ("replace", "add", "subtract"):
        raise ValueError("'mode' muss 'replace', 'add' oder 'subtract' sein.")
    raw_id = item.get("id")
    if raw_id is None:
        path_id = f"p{index + 1}"
    elif isinstance(raw_id, str):
        path_id = raw_id[:40]
    else:
        raise ValueError("'id' muss eine Zeichenkette sein.")
    raw_name = item.get("name")
    if raw_name is None:
        name = f"Pfad {index + 1}"
    elif isinstance(raw_name, str):
        name = raw_name.strip()[:60]
    else:
        raise ValueError("'name' muss eine Zeichenkette sein.")
    enabled = item.get("enabled", True)
    if not isinstance(enabled, bool):
        raise ValueError("'enabled' muss wahr oder falsch sein.")
    return {
        "id": path_id,
        "name": name,
        "mode": mode,
        "roundness": roundness,
        "enabled": enabled,
        "points": clean_points,
    }


def _is_valid_vector_mask(vm: Any) -> bool:
    """Prüft ein ``vector_mask``-Objekt (Top-Level-Feld in project.json).

    Unterstützt beide Formate:
    - Legacy-v1: ``points``/``roundness``/``mode`` (wie bisher).
    - Neu-v2: ``paths`` mit 1..50 Pfaden, jeder per
      ``_clean_vector_path_item`` validiert.

    Wird im ``PUT /api/projects/{id}`` genutzt, damit ein vorhandener
    Vektor-Masken-Entwurf nie versehentlich durch ungültige Frontend-Daten
    überschrieben wird.
    """
    if not isinstance(vm, dict):
        return False
    if "paths" in vm:
        paths = vm.get("paths")
        if not isinstance(paths, list) or not (1 <= len(paths) <= 50):
            return False
        for idx, p in enumerate(paths):
            try:
                _clean_vector_path_item(p, idx)
            except ValueError:
                return False
        return True
    pts = vm.get("points")
    if not isinstance(pts, list) or not (3 <= len(pts) <= 500):
        return False
    for p in pts:
        if not isinstance(p, dict):
            return False
        x, y = p.get("x"), p.get("y")
        if isinstance(x, bool) or isinstance(y, bool):
            return False
        if not isinstance(x, (int, float)) or not isinstance(y, (int, float)):
            return False
        if not (math.isfinite(float(x)) and math.isfinite(float(y))):
            return False
    r = vm.get("roundness", 0)
    if isinstance(r, bool) or not isinstance(r, (int, float)):
        return False
    if not math.isfinite(float(r)):
        return False
    mode = vm.get("mode", "replace")
    if mode not in ("replace", "add", "subtract"):
        return False
    return True


@app.post("/api/projects/{project_id}/mask/vector")
def project_vector_mask(project_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    """Vektor-Maske aus stützenden Punkten rasterisieren (replace/add/subtract).

    Payload (Legacy-v1): ``points`` (3..500 × ``{x, y, sharp?}``,
    normalisiert 0..1), ``roundness`` (0..100), ``mode``
    (``replace`` | ``add`` | ``subtract``).
    Payload (neu-v2): ``paths`` (Liste mit 1..50 Pfaden, jeder per
    ``_clean_vector_path_item`` validiert); die aktiven Pfade werden der
    Reihe nach gerastert und gemäß ihrem jeweiligen ``mode`` kombiniert.
    Ergebnis wird atomar als ``mask.png`` UND ``mask_base.png`` geschrieben;
    der Entwurf bleibt als Top-Level-Feld ``vector_mask`` in project.json
    erhalten (nicht in ``assets``).
    """
    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="Ungültiger Payload.")

    if "paths" in payload:
        # --- Neu-v2: mehrere Pfade ---
        raw_paths = payload.get("paths")
        if not isinstance(raw_paths, list) or not (1 <= len(raw_paths) <= 50):
            raise HTTPException(
                status_code=400, detail="'paths' muss eine Liste mit 1..50 Pfaden sein."
            )
        clean_paths: list[dict[str, Any]] = []
        for idx, item in enumerate(raw_paths):
            try:
                clean_paths.append(_clean_vector_path_item(item, idx))
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=str(exc))
        active_paths = [p for p in clean_paths if p["enabled"]]
        if not active_paths:
            raise HTTPException(
                status_code=400, detail="Mindestens ein aktiver Pfad erforderlich."
            )
        clean_points = []
        roundness = 0.0
        mode = "replace"
    else:
        # --- Legacy-v1: ein einzelner Pfad ---
        clean_points = []
        roundness = 0.0
        mode = "replace"
        raw_points = payload.get("points")
        if not isinstance(raw_points, list) or not (3 <= len(raw_points) <= 500):
            raise HTTPException(
                status_code=400, detail="'points' muss eine Liste mit 3..500 Punkten sein."
            )

        for p in raw_points:
            if not isinstance(p, dict):
                raise HTTPException(status_code=400, detail="Jeder Punkt muss ein Objekt sein.")
            x, y = p.get("x"), p.get("y")
            for v in (x, y):
                if isinstance(v, bool) or not isinstance(v, (int, float)):
                    raise HTTPException(
                        status_code=400, detail="'x' und 'y' müssen Zahlen sein."
                    )
                if not math.isfinite(float(v)):
                    raise HTTPException(
                        status_code=400, detail="'x' und 'y' müssen endliche Zahlen sein."
                    )
            clean_points.append({
                "x": min(1.0, max(0.0, float(x))),
                "y": min(1.0, max(0.0, float(y))),
                "sharp": bool(p.get("sharp", False)),
            })

        roundness = payload.get("roundness", 0)
        if isinstance(roundness, bool) or not isinstance(roundness, (int, float)):
            raise HTTPException(status_code=400, detail="'roundness' muss eine Zahl sein.")
        roundness = float(roundness)
        if not math.isfinite(roundness) or roundness < 0 or roundness > 100:
            raise HTTPException(
                status_code=400, detail="'roundness' muss zwischen 0 und 100 liegen."
            )

        mode = payload.get("mode", "replace")
        if mode not in ("replace", "add", "subtract"):
            raise HTTPException(
                status_code=400, detail="'mode' muss 'replace', 'add' oder 'subtract' sein."
            )

    project_dir = _project_dir(project_id)
    data = _read_project_json(project_dir)
    assets = data.get("assets") if isinstance(data.get("assets"), dict) else {}

    import cv2
    import numpy as np

    work_name = assets.get("work")
    if not isinstance(work_name, str) or not work_name:
        work_name = "work.png"
    work_path = project_dir / work_name
    if not work_path.is_file():
        raise HTTPException(status_code=404, detail="Referenzbild 'work' fehlt.")
    ref = cv2.imread(str(work_path), cv2.IMREAD_GRAYSCALE)
    if ref is None:
        raise HTTPException(status_code=404, detail="Referenzbild 'work' unlesbar.")
    h, w = ref.shape[:2]

    if "paths" in payload:
        # --- Neu-v2: aktive Pfade der Reihe nach verarbeiten ---
        if active_paths[0]["mode"] in ("add", "subtract"):
            mask_path = project_dir / "mask.png"
            if mask_path.is_file():
                existing = cv2.imread(str(mask_path), cv2.IMREAD_GRAYSCALE)
                if existing is None:
                    existing = np.zeros((h, w), dtype=np.uint8)
                if existing.shape[:2] != (h, w):
                    existing = cv2.resize(existing, (w, h), interpolation=cv2.INTER_LINEAR)
            else:
                existing = np.zeros((h, w), dtype=np.uint8)
            out = existing
        else:
            out = np.zeros((h, w), dtype=np.uint8)
        for p in active_paths:
            vec_mask = _rasterize_vector_mask(p["points"], w, h, p["roundness"])
            if p["mode"] == "replace":
                out = vec_mask
            elif p["mode"] == "add":
                out = np.maximum(out, vec_mask)
            else:
                out = np.minimum(out, 255 - vec_mask)
        response_mode = active_paths[0]["mode"] if len(active_paths) == 1 else "multi"
    else:
        vec_mask = _rasterize_vector_mask(clean_points, w, h, roundness)

        if mode in ("add", "subtract"):
            mask_path = project_dir / "mask.png"
            if mask_path.is_file():
                existing = cv2.imread(str(mask_path), cv2.IMREAD_GRAYSCALE)
                if existing is None:
                    existing = np.zeros((h, w), dtype=np.uint8)
                if existing.shape[:2] != (h, w):
                    existing = cv2.resize(existing, (w, h), interpolation=cv2.INTER_LINEAR)
            else:
                existing = np.zeros((h, w), dtype=np.uint8)
            if mode == "add":
                out = np.maximum(existing, vec_mask)
            else:
                out = np.minimum(existing, 255 - vec_mask)
        else:
            out = vec_mask
        response_mode = mode

    ok, encoded = cv2.imencode(".png", out)
    if not ok:
        raise HTTPException(status_code=500, detail="Maske konnte nicht als PNG kodiert werden.")
    png_bytes = encoded.tobytes()
    with _project_lock(project_id):
        _atomic_write_bytes(project_dir / "mask.png", png_bytes)
        _atomic_write_bytes(project_dir / "mask_base.png", png_bytes)

        data = _read_project_json(project_dir)
        assets = data.get("assets") if isinstance(data.get("assets"), dict) else {}
        assets["mask"] = "mask.png"
        assets.pop("mask_selected", None)
        data["assets"] = assets
        if "paths" in payload:
            data["vector_mask"] = {"version": 2, "paths": clean_paths}
        else:
            data["vector_mask"] = {"points": clean_points, "roundness": roundness, "mode": mode}
        _atomic_write_json(project_dir / "project.json", data)

    return {
        "mask": "mask.png",
        "mode": response_mode,
        "coverage": round(float((out > 127).mean()), 4),
        "vector_mask": data["vector_mask"],
    }


@app.post("/api/projects/{project_id}/mask/morph")
def morph_mask(project_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    """Maske nicht-destruktiv aus mask_selected (oder mask.png) erweitern/erodieren."""
    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="Ungültiger Payload.")
    delta_px = payload.get("delta_px")
    if isinstance(delta_px, bool) or not isinstance(delta_px, int):
        raise HTTPException(status_code=400, detail="'delta_px' muss eine ganze Zahl sein.")
    if delta_px < -20 or delta_px > 20:
        raise HTTPException(status_code=400, detail="'delta_px' muss zwischen -20 und 20 liegen.")

    spec = _layer_spec(payload.get("layer"))
    project_dir = _project_dir(project_id)
    data = _read_project_json(project_dir)
    assets = data.get("assets") if isinstance(data.get("assets"), dict) else {}

    src_path: Path | None = None
    selected = assets.get(spec["sel_key"])
    if isinstance(selected, str) and spec["cand_re"].match(selected):
        cand_path = project_dir / selected
        if cand_path.is_file():
            src_path = cand_path
    if src_path is None:
        base_path = project_dir / spec["mask_base_file"]
        if base_path.is_file():
            src_path = base_path
    if src_path is None:
        fallback = project_dir / spec["mask_file"]
        if fallback.is_file():
            src_path = fallback
    if src_path is None:
        raise HTTPException(status_code=404, detail="Keine Maske zum Anpassen vorhanden.")

    import cv2
    import numpy as np

    raw = cv2.imread(str(src_path), cv2.IMREAD_GRAYSCALE)
    if raw is None:
        raise HTTPException(status_code=500, detail="Maske konnte nicht gelesen werden.")
    binary = (raw > 127).astype(np.uint8) * 255

    if delta_px > 0:
        k = 2 * delta_px + 1
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
        out = cv2.dilate(binary, kernel, iterations=1)
    elif delta_px < 0:
        k = 2 * abs(delta_px) + 1
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
        out = cv2.erode(binary, kernel, iterations=1)
    else:
        out = binary

    ok, encoded = cv2.imencode(".png", out)
    if not ok:
        raise HTTPException(status_code=500, detail="Maske konnte nicht als PNG kodiert werden.")
    with _project_lock(project_id):
        _atomic_write_bytes(project_dir / spec["mask_file"], encoded.tobytes())
        data = _read_project_json(project_dir)
        assets = data.get("assets") if isinstance(data.get("assets"), dict) else {}
        assets[spec["asset_key"]] = spec["mask_file"]
        data["assets"] = assets
        _atomic_write_json(project_dir / "project.json", data)

    coverage = round(float((out > 127).mean()), 4)
    return {"delta_px": delta_px, "mask": spec["mask_file"], "coverage": coverage, "layer": spec["layer"]}


@app.post("/api/projects/{project_id}/mask/paint")
def paint_mask(project_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    """Pinsel-/Radiergummi-Striche direkt auf mask.png anwenden (Koordinaten in work.png-Pixeln)."""
    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="Ungültiger Payload.")
    strokes = payload.get("strokes")
    if not isinstance(strokes, list) or not (1 <= len(strokes) <= 200):
        raise HTTPException(status_code=400, detail="'strokes' muss eine Liste mit 1..200 Strichen sein.")

    spec = _layer_spec(payload.get("layer"))
    project_dir = _project_dir(project_id)
    data = _read_project_json(project_dir)
    assets = data.get("assets") if isinstance(data.get("assets"), dict) else {}

    import cv2
    import numpy as np

    work_name = assets.get("work") if isinstance(assets.get("work"), str) and assets.get("work") else "work.png"
    work_path = project_dir / work_name
    if not work_path.is_file():
        raise HTTPException(status_code=404, detail="Referenzbild 'work' fehlt.")
    ref = cv2.imread(str(work_path), cv2.IMREAD_GRAYSCALE)
    if ref is None:
        raise HTTPException(status_code=404, detail="Referenzbild 'work' unlesbar.")
    h, w = ref.shape[:2]

    mask_path = project_dir / spec["mask_file"]
    if mask_path.is_file():
        existing = cv2.imread(str(mask_path), cv2.IMREAD_GRAYSCALE)
        if existing is None:
            canvas = np.zeros((h, w), dtype=np.uint8)
        elif existing.shape[:2] != (h, w):
            canvas = cv2.resize(existing, (w, h), interpolation=cv2.INTER_NEAREST)
        else:
            canvas = existing
        canvas = (canvas > 127).astype(np.uint8) * 255
    else:
        canvas = np.zeros((h, w), dtype=np.uint8)

    for stroke in strokes:
        if not isinstance(stroke, dict):
            raise HTTPException(status_code=400, detail="Jeder Strich muss ein Objekt sein.")
        mode = stroke.get("mode", "add")
        if mode not in ("add", "erase"):
            raise HTTPException(status_code=400, detail="mode muss 'add' oder 'erase' sein.")
        radius_raw = stroke.get("radius", 16)
        if isinstance(radius_raw, bool) or not isinstance(radius_raw, (int, float)):
            raise HTTPException(status_code=400, detail="radius muss eine Zahl sein.")
        radius = max(1, min(200, int(round(float(radius_raw)))))
        pts_raw = stroke.get("points")
        if not isinstance(pts_raw, list) or not (1 <= len(pts_raw) <= 5000):
            raise HTTPException(status_code=400, detail="points muss 1..5000 Koordinaten enthalten.")
        pts: list[tuple[int, int]] = []
        for p in pts_raw:
            if not isinstance(p, (list, tuple)) or len(p) != 2:
                raise HTTPException(status_code=400, detail="Jeder Punkt muss [x, y] sein.")
            x, y = p[0], p[1]
            if isinstance(x, bool) or isinstance(y, bool) or not isinstance(x, (int, float)) or not isinstance(y, (int, float)):
                raise HTTPException(status_code=400, detail="Koordinaten müssen Zahlen sein.")
            pts.append((max(0, min(w - 1, int(round(float(x))))), max(0, min(h - 1, int(round(float(y)))))))

        color = 255 if mode == "add" else 0
        if len(pts) == 1:
            cv2.circle(canvas, pts[0], radius, color, thickness=-1, lineType=cv2.LINE_AA)
        else:
            for i in range(len(pts) - 1):
                cv2.line(canvas, pts[i], pts[i + 1], color, thickness=radius * 2, lineType=cv2.LINE_AA)
            cv2.circle(canvas, pts[0], radius, color, thickness=-1, lineType=cv2.LINE_AA)
            cv2.circle(canvas, pts[-1], radius, color, thickness=-1, lineType=cv2.LINE_AA)

    out = (canvas > 127).astype(np.uint8) * 255
    ok, encoded = cv2.imencode(".png", out)
    if not ok:
        raise HTTPException(status_code=500, detail="Maske konnte nicht als PNG kodiert werden.")
    png_bytes = encoded.tobytes()
    with _project_lock(project_id):
        _atomic_write_bytes(project_dir / spec["mask_file"], png_bytes)
        _atomic_write_bytes(project_dir / spec["mask_base_file"], png_bytes)
        data = _read_project_json(project_dir)
        assets = data.get("assets") if isinstance(data.get("assets"), dict) else {}
        assets[spec["asset_key"]] = spec["mask_file"]
        assets.pop(spec["sel_key"], None)
        data["assets"] = assets
        _atomic_write_json(project_dir / "project.json", data)

    return {"mask": spec["mask_file"], "coverage": round(float((out > 127).mean()), 4), "layer": spec["layer"]}


@app.post("/api/projects/{project_id}/depth/paint")
def paint_depth(project_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    """Weicher Korrektur-Pinsel (Näher / Weiter) direkt auf depth_16bit.png (mit Undo-Sicherung)."""
    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="Ungültiger Payload.")
    strokes = payload.get("strokes")
    if not isinstance(strokes, list) or not (1 <= len(strokes) <= 200):
        raise HTTPException(status_code=400, detail="'strokes' muss eine Liste mit 1..200 Strichen sein.")

    project_dir = _project_dir(project_id)
    data = _read_project_json(project_dir)
    assets = data.get("assets") if isinstance(data.get("assets"), dict) else {}

    depth_name = assets.get("depth") if isinstance(assets.get("depth"), str) and assets.get("depth") else "depth_16bit.png"
    depth_name = Path(depth_name).name
    depth_path = project_dir / depth_name
    if not depth_path.is_file():
        raise HTTPException(status_code=404, detail="Keine Tiefenkarte vorhanden. Bitte zuerst Tiefe berechnen.")

    import cv2
    import numpy as np

    depth_raw = cv2.imread(str(depth_path), cv2.IMREAD_UNCHANGED)
    if depth_raw is None:
        raise HTTPException(status_code=500, detail="Tiefenkarte konnte nicht gelesen werden.")
    if depth_raw.ndim == 3:
        depth_raw = depth_raw[:, :, 0]
    dh, dw = depth_raw.shape[:2]

    if depth_raw.dtype == np.uint16:
        depth_f = depth_raw.astype(np.float32) / 65535.0
    else:
        depth_f = depth_raw.astype(np.float32) / 255.0

    # Koordinaten kommen in work.png-Pixeln -> bei abweichender Tiefenauflösung sauber skalieren.
    ref_w, ref_h = dw, dh
    work_name = assets.get("work") if isinstance(assets.get("work"), str) and assets.get("work") else "work.png"
    work_path = project_dir / Path(work_name).name
    if work_path.is_file():
        ref_img = cv2.imread(str(work_path), cv2.IMREAD_GRAYSCALE)
        if ref_img is not None and ref_img.shape[0] > 0 and ref_img.shape[1] > 0:
            ref_h, ref_w = ref_img.shape[:2]
    sx = dw / float(max(1, ref_w))
    sy = dh / float(max(1, ref_h))
    sr = 0.5 * (sx + sy)

    for stroke in strokes:
        if not isinstance(stroke, dict):
            raise HTTPException(status_code=400, detail="Jeder Strich muss ein Objekt sein.")
        mode = stroke.get("mode", "near")
        if mode not in ("near", "far", "flatten", "smooth"):
            raise HTTPException(status_code=400, detail="mode muss 'near', 'far', 'flatten' oder 'smooth' sein.")
        radius_raw = stroke.get("radius", 48)
        if isinstance(radius_raw, bool) or not isinstance(radius_raw, (int, float)):
            raise HTTPException(status_code=400, detail="radius muss eine Zahl sein.")
        radius_work = max(2.0, min(300.0, float(radius_raw)))
        strength_raw = stroke.get("strength", 0.18)
        if isinstance(strength_raw, bool) or not isinstance(strength_raw, (int, float)):
            raise HTTPException(status_code=400, detail="strength muss eine Zahl sein.")
        strength = max(0.01, min(1.0, float(strength_raw)))
        pts_raw = stroke.get("points")
        if not isinstance(pts_raw, list) or not (1 <= len(pts_raw) <= 5000):
            raise HTTPException(status_code=400, detail="points muss 1..5000 Koordinaten enthalten.")

        pts: list[tuple[int, int]] = []
        for p in pts_raw:
            if not isinstance(p, (list, tuple)) or len(p) != 2:
                raise HTTPException(status_code=400, detail="Jeder Punkt muss [x, y] sein.")
            x, y = p[0], p[1]
            if isinstance(x, bool) or isinstance(y, bool) or not isinstance(x, (int, float)) or not isinstance(y, (int, float)):
                raise HTTPException(status_code=400, detail="Koordinaten müssen Zahlen sein.")
            px = max(0, min(dw - 1, int(round(float(x) * sx))))
            py = max(0, min(dh - 1, int(round(float(y) * sy))))
            pts.append((px, py))

        r_scaled = max(1.0, radius_work * sr)
        core_r = max(1, int(round(r_scaled * 0.55)))
        stroke_mask = np.zeros((dh, dw), dtype=np.float32)
        if len(pts) == 1:
            cv2.circle(stroke_mask, pts[0], core_r, 1.0, thickness=-1, lineType=cv2.LINE_AA)
        else:
            for i in range(len(pts) - 1):
                cv2.line(stroke_mask, pts[i], pts[i + 1], 1.0, thickness=core_r * 2, lineType=cv2.LINE_AA)
            cv2.circle(stroke_mask, pts[0], core_r, 1.0, thickness=-1, lineType=cv2.LINE_AA)
            cv2.circle(stroke_mask, pts[-1], core_r, 1.0, thickness=-1, lineType=cv2.LINE_AA)

        sigma = max(1.0, r_scaled * 0.42)
        stroke_mask = cv2.GaussianBlur(stroke_mask, (0, 0), sigmaX=sigma, sigmaY=sigma)
        max_val = float(stroke_mask.max())
        if max_val > 1e-6:
            stroke_mask = np.clip(stroke_mask / max_val, 0.0, 1.0)

        if mode == "near":
            depth_f = np.clip(depth_f + stroke_mask * strength, 0.0, 1.0)
        elif mode == "far":
            depth_f = np.clip(depth_f - stroke_mask * strength, 0.0, 1.0)
        elif mode == "flatten":
            td_raw = stroke.get("target_depth")
            if td_raw is not None and not isinstance(td_raw, bool) and isinstance(td_raw, (int, float)):
                target_d = max(0.0, min(1.0, float(td_raw)))
            else:
                # Fallback: Median-Tiefe am Startpunkt des Strichs
                x0, y0 = pts[0]
                patch = depth_f[max(0, y0 - 2) : min(dh, y0 + 3), max(0, x0 - 2) : min(dw, x0 + 3)]
                target_d = float(np.median(patch)) if patch.size else float(depth_f[y0, x0])
            alpha = np.clip(stroke_mask * strength, 0.0, 1.0)
            depth_f = np.clip(depth_f * (1.0 - alpha) + target_d * alpha, 0.0, 1.0)
        else:  # smooth
            blur_sigma = max(1.5, r_scaled * 0.35)
            blurred = cv2.GaussianBlur(depth_f, (0, 0), sigmaX=blur_sigma, sigmaY=blur_sigma)
            alpha = np.clip(stroke_mask * strength, 0.0, 1.0)
            depth_f = np.clip(depth_f * (1.0 - alpha) + blurred * alpha, 0.0, 1.0)

    out_u16 = np.round(np.clip(depth_f, 0.0, 1.0) * 65535.0).astype(np.uint16)
    ok, encoded = cv2.imencode(".png", out_u16)
    if not ok:
        raise HTTPException(status_code=500, detail="Tiefenkarte konnte nicht als 16-Bit-PNG kodiert werden.")
    png_bytes = encoded.tobytes()

    target_path = project_dir / "depth_16bit.png"
    undo_path = project_dir / "depth_16bit_undo.png"
    orig_path = project_dir / "depth_16bit_orig.png"
    with _project_lock(project_id):
        prev_bytes = depth_path.read_bytes()
        if not orig_path.is_file():
            _atomic_write_bytes(orig_path, prev_bytes)
        _atomic_write_bytes(undo_path, prev_bytes)
        _atomic_write_bytes(target_path, png_bytes)
        meta = _read_project_json(project_dir)
        meta_assets = meta.get("assets") if isinstance(meta.get("assets"), dict) else {}
        if meta_assets.get("depth") != "depth_16bit.png":
            meta_assets["depth"] = "depth_16bit.png"
            meta["assets"] = meta_assets
            _atomic_write_json(project_dir / "project.json", meta)

    return {
        "depth": "depth_16bit.png",
        "can_undo": True,
        "has_orig": True,
        "mean": round(float(depth_f.mean()), 4),
    }


@app.post("/api/projects/{project_id}/depth/filter")
def filter_depth_map(
    project_id: str,
    payload: dict[str, Any] | None = Body(default=None),
) -> dict[str, Any]:
    """Kanten-erhaltender Bilateral-Filter auf depth_16bit.png (glättet Flächen, schützt Objektkanten)."""
    project_dir = _project_dir(project_id)
    data = _read_project_json(project_dir)
    assets = data.get("assets") if isinstance(data.get("assets"), dict) else {}

    depth_name = assets.get("depth") if isinstance(assets.get("depth"), str) and assets.get("depth") else "depth_16bit.png"
    depth_path = project_dir / Path(depth_name).name
    if not depth_path.is_file():
        raise HTTPException(status_code=404, detail="Keine Tiefenkarte vorhanden. Bitte zuerst Tiefe berechnen.")

    req = payload if isinstance(payload, dict) else {}
    try:
        d = max(3, min(25, int(req.get("diameter", 9))))
    except (TypeError, ValueError):
        d = 9
    try:
        sigma_color = max(0.01, min(0.4, float(req.get("sigma_color", 0.08))))
    except (TypeError, ValueError):
        sigma_color = 0.08
    try:
        sigma_space = max(1.0, min(50.0, float(req.get("sigma_space", 12.0))))
    except (TypeError, ValueError):
        sigma_space = 12.0

    import cv2
    import numpy as np

    depth_raw = cv2.imread(str(depth_path), cv2.IMREAD_UNCHANGED)
    if depth_raw is None:
        raise HTTPException(status_code=500, detail="Tiefenkarte konnte nicht gelesen werden.")
    if depth_raw.ndim == 3:
        depth_raw = depth_raw[:, :, 0]
    if depth_raw.dtype == np.uint16:
        depth_f = depth_raw.astype(np.float32) / 65535.0
    else:
        depth_f = depth_raw.astype(np.float32) / 255.0

    filtered = cv2.bilateralFilter(depth_f, d=d, sigmaColor=sigma_color, sigmaSpace=sigma_space)
    out_u16 = np.round(np.clip(filtered, 0.0, 1.0) * 65535.0).astype(np.uint16)
    ok, encoded = cv2.imencode(".png", out_u16)
    if not ok:
        raise HTTPException(status_code=500, detail="Tiefenkarte konnte nicht als 16-Bit-PNG kodiert werden.")
    png_bytes = encoded.tobytes()

    target_path = project_dir / "depth_16bit.png"
    undo_path = project_dir / "depth_16bit_undo.png"
    orig_path = project_dir / "depth_16bit_orig.png"
    with _project_lock(project_id):
        prev_bytes = depth_path.read_bytes()
        if not orig_path.is_file():
            _atomic_write_bytes(orig_path, prev_bytes)
        _atomic_write_bytes(undo_path, prev_bytes)
        _atomic_write_bytes(target_path, png_bytes)
        meta = _read_project_json(project_dir)
        meta_assets = meta.get("assets") if isinstance(meta.get("assets"), dict) else {}
        if meta_assets.get("depth") != "depth_16bit.png":
            meta_assets["depth"] = "depth_16bit.png"
            meta["assets"] = meta_assets
            _atomic_write_json(project_dir / "project.json", meta)

    return {
        "depth": "depth_16bit.png",
        "can_undo": True,
        "has_orig": True,
        "diameter": d,
        "sigma_color": sigma_color,
        "sigma_space": sigma_space,
    }


@app.post("/api/projects/{project_id}/depth/undo")
def undo_depth_paint(
    project_id: str,
    payload: dict[str, Any] | None = Body(default=None),
) -> dict[str, Any]:
    """Letzten Tiefen-Pinselstrich rückgängig machen oder auf Original-Tiefe zurücksetzen."""
    project_dir = _project_dir(project_id)
    reset = bool(isinstance(payload, dict) and payload.get("reset"))
    undo_path = project_dir / "depth_16bit_undo.png"
    orig_path = project_dir / "depth_16bit_orig.png"
    target_path = project_dir / "depth_16bit.png"

    source_path = orig_path if reset else undo_path
    if not source_path.is_file():
        msg = "Keine Original-Tiefenkarte zum Zurücksetzen vorhanden." if reset else "Kein Tiefen-Schritt zum Rückgängigmachen vorhanden."
        raise HTTPException(status_code=404, detail=msg)

    with _project_lock(project_id):
        restored_bytes = source_path.read_bytes()
        _atomic_write_bytes(target_path, restored_bytes)
        undo_path.unlink(missing_ok=True)
        meta = _read_project_json(project_dir)
        meta_assets = meta.get("assets") if isinstance(meta.get("assets"), dict) else {}
        if meta_assets.get("depth") != "depth_16bit.png":
            meta_assets["depth"] = "depth_16bit.png"
            meta["assets"] = meta_assets
            _atomic_write_json(project_dir / "project.json", meta)

    return {
        "depth": "depth_16bit.png",
        "can_undo": False,
        "has_orig": orig_path.is_file(),
        "restored": "orig" if reset else "undo",
    }


@app.post("/api/projects/{project_id}/mask/invert")
def invert_mask(
    project_id: str,
    payload: dict[str, Any] | None = Body(default=None),
) -> dict[str, Any]:
    """Aktive Maske umkehren (Hintergrund <-> Motiv)."""
    spec = _layer_spec((payload or {}).get("layer"))
    project_dir = _project_dir(project_id)
    mask_path = project_dir / spec["mask_file"]
    if not mask_path.is_file():
        raise HTTPException(status_code=404, detail="Keine Maske zum Umkehren vorhanden.")

    import cv2
    import numpy as np

    raw = cv2.imread(str(mask_path), cv2.IMREAD_GRAYSCALE)
    if raw is None:
        raise HTTPException(status_code=500, detail="Maske konnte nicht gelesen werden.")
    out = np.where(raw > 127, 0, 255).astype(np.uint8)
    ok, encoded = cv2.imencode(".png", out)
    if not ok:
        raise HTTPException(status_code=500, detail="Maske konnte nicht als PNG kodiert werden.")
    png_bytes = encoded.tobytes()
    with _project_lock(project_id):
        _atomic_write_bytes(project_dir / spec["mask_file"], png_bytes)
        _atomic_write_bytes(project_dir / spec["mask_base_file"], png_bytes)
        (project_dir / spec["logits_file"]).unlink(missing_ok=True)
        data = _read_project_json(project_dir)
        assets = data.get("assets") if isinstance(data.get("assets"), dict) else {}
        assets[spec["asset_key"]] = spec["mask_file"]
        assets.pop(spec["sel_key"], None)
        data["assets"] = assets
        _atomic_write_json(project_dir / "project.json", data)

    return {"mask": spec["mask_file"], "coverage": round(float((out > 127).mean()), 4), "layer": spec["layer"]}


@app.delete("/api/projects/{project_id}/mask")
async def project_mask_delete(project_id: str, layer: str = "fg") -> dict[str, Any]:
    """Maske, Kandidaten und zugehöriges Inpaint löschen (layer='fg' oder 'mid')."""
    spec = _layer_spec(layer)
    project_dir = _project_dir(project_id)
    meta = _read_project_json(project_dir)

    deleted: list[str] = []
    targets = [spec["mask_file"], spec["mask_base_file"], spec["logits_file"], "mid_clean.png"]
    if spec["layer"] == "fg":
        targets.append("bg_clean.png")
    for name in targets:
        path = project_dir / name
        if path.is_file():
            path.unlink(missing_ok=True)
            deleted.append(name)
    for path in sorted(project_dir.glob(f"{spec['cand_prefix']}*.png")):
        if path.is_file() and spec["cand_re"].match(path.name):
            path.unlink(missing_ok=True)
            deleted.append(path.name)
    for path in sorted(project_dir.glob(f"{spec['logits_prefix']}*.npy")):
        if path.is_file():
            path.unlink(missing_ok=True)
            deleted.append(path.name)

    with _project_lock(project_id):
        meta = _read_project_json(project_dir)
        assets = meta.get("assets")
        if isinstance(assets, dict):
            keys_to_pop = [spec["asset_key"], spec["cand_key"], spec["sel_key"], "mid_clean"]
            if spec["layer"] == "fg":
                keys_to_pop.append("bg_clean")
            for key in keys_to_pop:
                assets.pop(key, None)
            meta["assets"] = assets
            _atomic_write_json(project_dir / "project.json", meta)

    return {"deleted": deleted, "assets": meta.get("assets"), "layer": spec["layer"]}


@app.post("/api/mask/session/close")
async def close_mask_session() -> dict[str, Any]:
    """Optionalen SAM-Session-Worker beenden, wenn keep_models_warm=False (z. B. Museum-Profil)."""
    evicted = 0
    if not PROFILE.keep_models_warm:
        evicted = await _WARM_POOL.evict("sam")
    return {"evicted": evicted, "keep_models_warm": PROFILE.keep_models_warm}


@app.post("/api/projects/{project_id}/inpaint")
async def project_inpaint(
    project_id: str,
    payload: dict[str, Any] | None = Body(default=None),
) -> dict[str, Any]:
    """LaMa-Inpainting per Subprozess-Worker (app.workers.inpaint_worker).

    JSON-Body: ``dilate`` (int, Default ``10``), ``feather`` (int, Default
    ``4``), ``max_side`` (int, Default ``PROFILE.max_work_px``), ``device``
    (Default ``PROFILE.interactive_device``), ``target`` (``"work"`` |
    ``"stage"``, Default ``"work"``). ``target="stage"`` nutzt für den
    Inpaint-Eingang die höher auflösende ``stage.png``; fehlt sie, wird auf
    ``work.png`` zurückgefallen. Danach wird ``assets.bg_clean =
    "bg_clean.png"`` in project.json gesetzt.
    """
    project_dir = _project_dir(project_id)
    input_path = project_dir / "work.png"
    mask_path = project_dir / "mask.png"
    if not input_path.is_file():
        raise HTTPException(status_code=404, detail="work.png fehlt – kein Arbeitsbild im Projekt.")
    if not mask_path.is_file():
        raise HTTPException(status_code=404, detail="mask.png fehlt – zuerst /segment ausführen.")

    if payload is None:
        payload = {}

    quality = str(payload.get("quality") or "standard").lower().strip()
    if quality not in ("standard", "hq"):
        raise HTTPException(status_code=400, detail="quality muss 'standard' oder 'hq' sein.")

    raw_target = payload.get("target")
    target = str(raw_target or ("stage" if quality == "hq" else "work")).lower().strip()
    if target not in ("work", "stage"):
        raise HTTPException(status_code=400, detail="target muss 'work' oder 'stage' sein.")
    if target == "stage":
        stage_path = project_dir / "stage.png"
        if stage_path.is_file():
            input_path = stage_path

    def _int_field(name: str, default: int) -> int:
        try:
            return int(payload.get(name, default))
        except (TypeError, ValueError) as exc:
            raise HTTPException(status_code=400, detail=f"{name} muss eine Ganzzahl sein.") from exc

    dilate = _int_field("dilate", 10)
    feather = _int_field("feather", 4)
    default_max_side = (
        min(PROFILE.max_stage_px, max(PROFILE.max_work_px, 2048))
        if quality == "hq"
        else PROFILE.max_work_px
    )
    max_side = _int_field("max_side", default_max_side)
    backend = str(payload.get("backend") or "auto").lower().strip()
    if backend not in ("auto", "mat", "lama_onnx", "lama_ts", "opencv"):
        raise HTTPException(
            status_code=400,
            detail="backend muss auto, mat, lama_onnx, lama_ts oder opencv sein.",
        )

    if quality == "hq" and backend == "auto" and PROFILE.inpaint_hq_backend == "mat":
        from app.workers.inpaint_worker import mat_available  # noqa: PLC0415

        if mat_available():
            backend = "mat"

    # Dual-GPU-Routing: High-Res-/HQ-Inpaint nutzt batch_device (cuda:1 auf Workstation).
    default_dev = (
        PROFILE.batch_device
        if (target == "stage" or quality == "hq")
        else PROFILE.interactive_device
    )
    device = _resolve_job_device(payload, default_device=default_dev)

    mid_mask_path = project_dir / "mask_mid.png"
    has_mid = mid_mask_path.is_file()
    output_path = project_dir / "bg_clean.png"
    mid_clean_path = project_dir / "mid_clean.png"

    async def _run_inpaint_pass(in_p: Path, m_p: Path, out_p: Path, lbl: str) -> dict[str, Any]:
        cmd_p = [
            sys.executable, "-m", "app.workers.inpaint_worker",
            "--input", str(in_p),
            "--mask", str(m_p),
            "--output", str(out_p),
            "--device", device,
            "--dilate", str(dilate),
            "--feather", str(feather),
            "--max-side", str(max_side),
            "--backend", backend,
        ]
        return await _run_ai_job(
            kind="inpaint",
            device=device,
            cmd=cmd_p,
            kwargs={
                "input_path": str(in_p),
                "mask_path": str(m_p),
                "output_path": str(out_p),
                "device": device,
                "dilate": dilate,
                "feather": feather,
                "max_side": max_side,
                "backend": backend,
            },
            label=lbl,
        )

    if not has_mid:
        result = await _run_inpaint_pass(input_path, mask_path, output_path, "inpaint_worker")
        mid_clean_path.unlink(missing_ok=True)
        with _project_lock(project_id):
            meta = _read_project_json(project_dir)
            assets = meta.get("assets")
            if not isinstance(assets, dict):
                assets = {}
            assets["bg_clean"] = "bg_clean.png"
            assets.pop("mid_clean", None)
            meta["assets"] = assets
            _atomic_write_json(project_dir / "project.json", meta)
        result["bg_clean_asset"] = "bg_clean.png"
        result["quality"] = quality
        result["cascaded"] = False
        return result

    # Kaskadiertes 3-Ebenen-Inpainting (13.1):
    # 1. Vordergrund (mask.png) aus input_path entfernen -> sauberer Mittelgrund mid_clean.png
    # 2. Vereinigung (mask.png ∪ mask_mid.png) aus input_path entfernen -> sauberer Hintergrund bg_clean.png
    await _run_inpaint_pass(input_path, mask_path, mid_clean_path, "inpaint_worker_mid")

    tmp_union_dir = Path(tempfile.mkdtemp(prefix="dm_union_"))
    try:
        import cv2
        import numpy as np

        fg_m = cv2.imread(str(mask_path), cv2.IMREAD_GRAYSCALE)
        mid_m = cv2.imread(str(mid_mask_path), cv2.IMREAD_GRAYSCALE)
        if fg_m is None or mid_m is None:
            raise HTTPException(status_code=500, detail="Masken konnten für kaskadiertes Inpainting nicht gelesen werden.")
        if mid_m.shape[:2] != fg_m.shape[:2]:
            mid_m = cv2.resize(mid_m, (fg_m.shape[1], fg_m.shape[0]), interpolation=cv2.INTER_NEAREST)
        union_m = np.maximum(fg_m, mid_m)
        union_path = tmp_union_dir / "mask_union.png"
        cv2.imwrite(str(union_path), union_m)

        result = await _run_inpaint_pass(input_path, union_path, output_path, "inpaint_worker_bg")
    finally:
        shutil.rmtree(tmp_union_dir, ignore_errors=True)

    with _project_lock(project_id):
        meta = _read_project_json(project_dir)
        assets = meta.get("assets")
        if not isinstance(assets, dict):
            assets = {}
        assets["mid_clean"] = "mid_clean.png"
        assets["bg_clean"] = "bg_clean.png"
        meta["assets"] = assets
        _atomic_write_json(project_dir / "project.json", meta)

    result["bg_clean_asset"] = "bg_clean.png"
    result["mid_clean_asset"] = "mid_clean.png"
    result["quality"] = quality
    result["cascaded"] = True
    return result


@app.post("/api/projects/{project_id}/batch-prepare")
async def project_batch_prepare(
    project_id: str,
    payload: dict[str, Any] | None = Body(default=None),
) -> dict[str, Any]:
    """Stapel-Vorbereitung eines Projekts auf ``PROFILE.batch_device`` (z. B. ``cuda:1``).

    Führt nacheinander die gewünschten KI-Schritte aus (im ``museum``-Profil
    jeweils als isolierter Subprozess ohne VRAM-Leak):
      - ``run_depth`` (bool, Default ``True``) + ``depth_backend`` (Default ``"auto"``)
      - ``run_auto_segment`` (bool, Default ``False``)
      - ``run_inpaint`` (bool, Default ``False``; nur wenn eine Maske vorliegt)
        + ``inpaint_backend`` (Default ``"auto"``)
      - ``device`` (optional, Default ``PROFILE.batch_device``)
    """
    project_dir = _project_dir(project_id)
    req = payload if isinstance(payload, dict) else {}
    device = _resolve_job_device(req, default_device=PROFILE.batch_device)

    run_depth = bool(req.get("run_depth", True))
    depth_backend = str(req.get("depth_backend") or "auto").lower().strip()
    run_auto_segment = bool(req.get("run_auto_segment", False))
    run_inpaint = bool(req.get("run_inpaint", False))
    inpaint_backend = str(req.get("inpaint_backend") or "auto").lower().strip()

    steps: dict[str, Any] = {}
    if run_depth:
        steps["depth"] = await project_depth(
            project_id,
            backend=depth_backend,
            payload={"backend": depth_backend, "device": device},
        )
    if run_auto_segment:
        steps["auto_segment"] = await project_segment_auto(
            project_id,
            payload={"backend": "auto", "device": device},
        )
    if run_inpaint and (project_dir / "mask.png").is_file():
        steps["inpaint"] = await project_inpaint(
            project_id,
            payload={"backend": inpaint_backend, "device": device},
        )

    return {
        "project_id": project_id,
        "device": device,
        "execution_mode": PROFILE.execution_mode,
        "steps": steps,
        "project": _read_project_json(project_dir),
    }


@app.post("/api/projects/{project_id}/upscale")
async def project_upscale(
    project_id: str,
    payload: dict[str, Any] | None = Body(default=None),
) -> dict[str, Any]:
    """Optionaler Archiv-Upscaler (2x ONNX mit Tiling + Lanczos-Fallback).

    Erzeugt eine hochskalierte ``stage.png`` aus ``original.*`` (oder als
    Fallback aus ``work.png``), ohne das Original anzutasten.

    Optionaler JSON-Body: ``scale`` (float, 1.0..4.0, Default ``2.0``),
    ``backend`` (``"auto"`` | ``"onnx"`` | ``"lanczos"``), ``max_side``
    (Default ``PROFILE.max_stage_px``), ``device`` (Default ``PROFILE.batch_device``).
    """
    project_dir = _project_dir(project_id)
    meta = _read_project_json(project_dir)
    assets = meta.get("assets") if isinstance(meta.get("assets"), dict) else {}

    # Immer von original.* ausgehen, damit mehrfache Aufrufe nicht doppelt hochskalieren.
    input_path: Optional[Path] = None
    orig_name = assets.get("original")
    if isinstance(orig_name, str) and orig_name:
        cand = project_dir / Path(orig_name).name
        if cand.is_file():
            input_path = cand
    if input_path is None:
        for cand in sorted(project_dir.glob("original.*")):
            if cand.is_file():
                input_path = cand
                break
    if input_path is None:
        work_path = project_dir / "work.png"
        if work_path.is_file():
            input_path = work_path
    if input_path is None:
        raise HTTPException(status_code=404, detail="Kein Quellbild (original.*/work.png) im Projekt gefunden.")

    req = payload if isinstance(payload, dict) else {}
    try:
        scale = float(req.get("scale", 2.0))
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"Ungültiger scale-Wert: {exc}") from exc
    if not (1.0 <= scale <= 4.0):
        raise HTTPException(status_code=400, detail="scale muss zwischen 1.0 und 4.0 liegen.")

    backend = str(req.get("backend") or "auto").lower().strip()
    if backend not in ("auto", "onnx", "lanczos"):
        raise HTTPException(status_code=400, detail="backend muss auto, onnx oder lanczos sein.")

    try:
        max_side = int(req.get("max_side", PROFILE.max_stage_px))
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"Ungültiger max_side-Wert: {exc}") from exc
    max_side = max(256, min(PROFILE.max_stage_px, max_side))

    device = _resolve_job_device(req, default_device=PROFILE.batch_device)
    output_path = project_dir / "stage.png"

    cmd = [
        sys.executable, "-m", "app.workers.upscale_worker",
        "--input", str(input_path),
        "--output", str(output_path),
        "--scale", str(scale),
        "--max-side", str(max_side),
        "--backend", backend,
        "--device", device,
    ]

    result = await _run_ai_job(
        kind="upscale",
        device=device,
        cmd=cmd,
        kwargs={
            "input_path": str(input_path),
            "output_path": str(output_path),
            "scale": scale,
            "max_side": max_side,
            "backend": backend,
            "device": device,
        },
        label="upscale_worker",
    )

    with _project_lock(project_id):
        meta = _read_project_json(project_dir)
        cur_assets = meta.get("assets")
        if not isinstance(cur_assets, dict):
            cur_assets = {}
        cur_assets["stage"] = "stage.png"
        meta["assets"] = cur_assets
        _atomic_write_json(project_dir / "project.json", meta)

    result["stage_asset"] = "stage.png"
    return result


@app.post("/api/projects/{project_id}/handwriting")
async def project_handwriting(
    project_id: str,
    payload: dict[str, Any] | None = Body(default=None),
) -> dict[str, Any]:
    """Tinte-/Papier-Trennung & Schreibfluss-Zeitkarte (Phase 9.1, 0 MB VRAM).

    Erzeugt ``ink_mask.png``, ``paper_clean.png`` und ``reveal_map.png`` über
    ``app.workers.handwriting_worker`` und trägt die relativen Asset-Pfade in
    ``project.json`` ein.

    JSON-Body (alle optional):
    - ``roi``: ``[x, y, w, h]`` oder ``{"x", "y", "w", "h"}`` (normalisiert 0..1)
    - ``sensitivity``: float 0.0..1.0 (Default ``0.5``)
    - ``angle``: float -45.0..45.0 (Default ``15.0``)
    - ``dilate``: int 1..15 (Default ``3``)
    - ``inpaint_backend``: ``"opencv"`` | ``"lama"`` | ``"mat"`` (Default ``"opencv"``)
    - ``target``: ``"stage"`` | ``"work"`` (Default ``"stage"`` mit Fallback auf ``work.png``)
    - ``use_mask_override``: bool (nutzt ``mask.png`` aus Pinsel-Korrektur als Tintenmaske)
    """
    project_dir = _project_dir(project_id)
    req = payload if isinstance(payload, dict) else {}

    target = str(req.get("target") or "stage").lower().strip()
    if target not in ("stage", "work"):
        raise HTTPException(status_code=400, detail="target muss 'stage' oder 'work' sein.")

    input_path: Optional[Path] = None
    if target == "stage" and (project_dir / "stage.png").is_file():
        input_path = project_dir / "stage.png"
    elif (project_dir / "work.png").is_file():
        input_path = project_dir / "work.png"
    elif (project_dir / "stage.png").is_file():
        input_path = project_dir / "stage.png"
    if input_path is None:
        raise HTTPException(status_code=404, detail="Kein Arbeitsbild (stage.png / work.png) im Projekt gefunden.")

    try:
        sensitivity = float(req.get("sensitivity", 0.5))
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"Ungültiger sensitivity-Wert: {exc}") from exc
    if not (0.0 <= sensitivity <= 1.0):
        raise HTTPException(status_code=400, detail="sensitivity muss zwischen 0.0 und 1.0 liegen.")

    try:
        angle = float(req.get("angle", 15.0))
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"Ungültiger angle-Wert: {exc}") from exc
    if not (-45.0 <= angle <= 45.0):
        raise HTTPException(status_code=400, detail="angle muss zwischen -45.0 und 45.0 liegen.")

    try:
        dilate = int(req.get("dilate", 3))
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"Ungültiger dilate-Wert: {exc}") from exc
    dilate = max(1, min(15, dilate))

    inpaint_backend = str(req.get("inpaint_backend") or "opencv").lower().strip()
    if inpaint_backend not in ("opencv", "lama", "mat"):
        raise HTTPException(status_code=400, detail="inpaint_backend muss opencv, lama oder mat sein.")

    roi_arg: Optional[str] = None
    roi_raw = req.get("roi")
    if roi_raw is not None:
        if isinstance(roi_raw, dict):
            roi_vals = [roi_raw.get("x"), roi_raw.get("y"), roi_raw.get("w"), roi_raw.get("h")]
        elif isinstance(roi_raw, (list, tuple)) and len(roi_raw) == 4:
            roi_vals = list(roi_raw)
        else:
            raise HTTPException(status_code=400, detail="roi muss [x, y, w, h] oder {x, y, w, h} sein.")
        try:
            roi_floats = [float(v) for v in roi_vals]
        except (TypeError, ValueError) as exc:
            raise HTTPException(status_code=400, detail=f"Ungültige roi-Koordinaten: {exc}") from exc
        if any(v < 0.0 or v > 1.0 for v in roi_floats) or roi_floats[2] <= 0.01 or roi_floats[3] <= 0.01:
            raise HTTPException(status_code=400, detail="roi-Werte müssen in 0..1 liegen und eine Fläche > 1 % haben.")
        roi_arg = ",".join(f"{v:.5f}" for v in roi_floats)

    cmd = [
        sys.executable, "-m", "app.workers.handwriting_worker",
        "--input", str(input_path),
        "--output-dir", str(project_dir),
        "--sensitivity", str(sensitivity),
        "--angle", str(angle),
        "--dilate", str(dilate),
        "--inpaint-backend", inpaint_backend,
    ]
    if roi_arg is not None:
        cmd.extend(["--roi", roi_arg])

    if bool(req.get("use_mask_override", False)):
        override_path = project_dir / "mask.png"
        if not override_path.is_file():
            raise HTTPException(status_code=404, detail="mask.png fehlt für use_mask_override.")
        cmd.extend(["--ink-mask-override", str(override_path)])

    stdout, _stderr = await _run_worker_subprocess(cmd, "cpu", "handwriting_worker")
    result = _parse_worker_stdout_json(stdout)

    with _project_lock(project_id):
        meta = _read_project_json(project_dir)
        cur_assets = meta.get("assets")
        if not isinstance(cur_assets, dict):
            cur_assets = {}
        cur_assets["ink_mask"] = "ink_mask.png"
        cur_assets["paper_clean"] = "paper_clean.png"
        cur_assets["reveal_map"] = "reveal_map.png"
        meta["assets"] = cur_assets
        meta["handwriting"] = {
            "sensitivity": result.get("sensitivity", sensitivity),
            "angle": result.get("angle", angle),
            "roi": result.get("roi"),
            "lines_detected": result.get("lines_detected", 0),
        }
        _atomic_write_json(project_dir / "project.json", meta)

    return result


@app.post("/api/projects/{project_id}/compare")
async def project_compare_upload(
    project_id: str,
    file: UploadFile = File(...),
) -> dict[str, Any]:
    """Zweites Vergleichsbild („Damals & Heute“) als compare.png speichern."""
    project_dir = _project_dir(project_id)
    if not file.filename:
        raise HTTPException(status_code=400, detail="Keine Datei übermittelt.")

    chunks: list[bytes] = []
    total_bytes = 0
    while True:
        chunk = await file.read(1024 * 1024)
        if not chunk:
            break
        total_bytes += len(chunk)
        if total_bytes > _MAX_UPLOAD_BYTES:
            limit_mb = _MAX_UPLOAD_BYTES // (1024 * 1024)
            raise HTTPException(
                status_code=413,
                detail=f"Datei zu groß (Limit: {limit_mb} MB).",
            )
        chunks.append(chunk)
    raw = b"".join(chunks)
    if not raw:
        raise HTTPException(status_code=400, detail="Leere Datei.")

    try:
        probe = Image.open(BytesIO(raw))
        probe.verify()
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"Kein gültiges Bild: {exc}") from exc

    try:
        img = Image.open(BytesIO(raw))
        img = ImageOps.exif_transpose(img)
        out = _fit_longest_edge(img, PROFILE.max_stage_px)
        buf = BytesIO()
        out.save(buf, format="PNG")
        _atomic_write_bytes(project_dir / "compare.png", buf.getvalue())
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"Bild konnte nicht verarbeitet werden: {exc}") from exc

    with _project_lock(project_id):
        meta = _read_project_json(project_dir)
        cur_assets = meta.get("assets")
        if not isinstance(cur_assets, dict):
            cur_assets = {}
        cur_assets["compare"] = "compare.png"
        meta["assets"] = cur_assets
        _atomic_write_json(project_dir / "project.json", meta)

    return {
        "id": project_id,
        "asset": "compare.png",
        "width": out.width,
        "height": out.height,
        "project": meta,
    }


@app.delete("/api/projects/{project_id}/compare")
def project_compare_delete(project_id: str) -> dict[str, Any]:
    """Vergleichsbild (compare.png) aus dem Projekt entfernen."""
    project_dir = _project_dir(project_id)
    (project_dir / "compare.png").unlink(missing_ok=True)

    with _project_lock(project_id):
        meta = _read_project_json(project_dir)
        cur_assets = meta.get("assets")
        if isinstance(cur_assets, dict):
            cur_assets["compare"] = None
            meta["assets"] = cur_assets
        cmp_cfg = meta.get("compare")
        if isinstance(cmp_cfg, dict):
            cmp_cfg["enabled"] = False
            meta["compare"] = cmp_cfg
        _atomic_write_json(project_dir / "project.json", meta)

    return {"id": project_id, "removed": True, "project": meta}


@app.post("/api/projects/{project_id}/export-selftest")
async def project_export_selftest(project_id: str) -> dict[str, Any]:
    """Aktiven Video-Encoder kurz testen (5 synthetische Frames -> mp4).

    Nutzt ``app.render_export.encode_frame_dir``; die temporären Dateien
    werden nach Abschluss wieder gelöscht.
    """
    project_dir = _project_dir(project_id)
    meta = _read_project_json(project_dir)
    try:
        fps = int(meta.get("fps") or 25)
    except (TypeError, ValueError):
        fps = 25

    tmp_dir = project_dir / "_selftest_tmp"
    frames_dir = tmp_dir / "frames"
    output_path = tmp_dir / "selftest.mp4"
    shutil.rmtree(tmp_dir, ignore_errors=True)
    frames_dir.mkdir(parents=True)

    try:
        # Kleine synthetische Frames (bewegender Balken) als PNG ablegen.
        for i in range(5):
            img = Image.new("RGB", (320, 180), (24, 24, 24))
            draw = ImageDraw.Draw(img)
            x = 20 + i * 56
            draw.rectangle([x, 60, x + 40, 120], fill=(220, 180, 40))
            img.save(frames_dir / f"frame_{i:04d}.png")

        try:
            result = encode_frame_dir(frames_dir, output_path, fps=fps)
        except (RuntimeError, FileNotFoundError, OSError) as exc:
            raise HTTPException(
                status_code=500,
                detail=f"Export-Selftest fehlgeschlagen: {exc}",
            ) from exc

        size = output_path.stat().st_size if output_path.is_file() else 0
        result["output_size_bytes"] = size
        result["cleaned_up"] = True
        return result
    finally:
        # Temporäre Dateien nach Abschluss immer entfernen.
        shutil.rmtree(tmp_dir, ignore_errors=True)


# ---------------------------------------------------------------------------
# Video-Export: PNG-Frames hochladen -> ffmpeg (NVENC->libx264) -> EXPORTS_DIR
# ---------------------------------------------------------------------------
_PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
_MAX_FRAME_BYTES = 32 * 1024 * 1024  # 32 MB pro Frame
MAX_EXPORT_OUTPUT_FRAMES = 18000  # Schutz gegen versehentliche Riesen-Exports
_ALLOWED_LOOP_MODES = ("none", "pingpong", "crossfade")


def _validate_export_id(export_id: str) -> str:
    """Export-ID strikt prüfen: nur Hex [a-f0-9], 16..32 Zeichen."""
    if not _EXPORT_ID_RE.match(export_id):
        raise HTTPException(status_code=400, detail="Ungültige Export-ID.")
    return export_id


def _require_export_dir(project_id: str, export_id: str) -> Path:
    """Export-Arbeitsordner validieren und zurückgeben (404, falls fehlt).

    Projekt-ID und Export-ID werden strikt geprüft; die aufgelöste Pfadprüfung
    gegen Path-Traversal sitzt zusätzlich in ``_validate_project_id`` bzw.
    hier implizit über ``export_dir.parent``.
    """
    project_dir = _project_dir(project_id)
    _validate_export_id(export_id)
    export_dir = (project_dir / f"_export_{export_id}").resolve()
    # Doppelte Absicherung: aufgelöster Pfad muss direkt im Projektordner liegen.
    if export_dir.parent != project_dir.resolve():
        raise HTTPException(status_code=400, detail="Ungültiger Export-Pfad.")
    if not export_dir.is_dir():
        raise HTTPException(status_code=404, detail="Export nicht gefunden.")
    return export_dir


def _checked_int(value: Any, name: str, lo: int, hi: int, even: bool = False) -> int:
    """Body-Zahl prüfen: ganzzahlig, Bereichs- und ggf. Grad-Check."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise HTTPException(status_code=400, detail=f"{name} muss eine Zahl sein.")
    num = float(value)
    if num != int(num):
        raise HTTPException(status_code=400, detail=f"{name} muss ganzzahlig sein.")
    num = int(num)
    if not (lo <= num <= hi) or (even and num % 2 != 0):
        kind = "gerade Zahl" if even else "Zahl"
        raise HTTPException(
            status_code=400,
            detail=f"{name} muss eine {kind} zwischen {lo} und {hi} sein.",
        )
    return num


@app.post("/api/projects/{project_id}/export/start")
async def export_start(
    project_id: str,
    payload: dict[str, Any] | None = Body(default=None),
) -> dict[str, Any]:
    """Export-Lauf eröffnen: Frame-Ordner + meta.json anlegen.

    Body: ``{fps: float = 25, width: int = 1920, height: int = 1080,
    encoder: str | None = None, crf_or_cq: int = 20}`` mit Limits
    ``fps`` 1..60, ``width``/``height`` gerade 256..3840.
    """
    project_dir = _project_dir(project_id)
    body = payload if isinstance(payload, dict) else {}

    # --- Limits prüfen --------------------------------------------------
    try:
        fps = float(body.get("fps", 25))
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="fps muss eine Zahl sein (1..60).")
    if not (1.0 <= fps <= 60.0):
        raise HTTPException(status_code=400, detail="fps muss zwischen 1 und 60 liegen.")

    width = _checked_int(body.get("width", 1920), "width", 256, 3840, even=True)
    height = _checked_int(body.get("height", 1080), "height", 256, 3840, even=True)

    crf_or_cq = body.get("crf_or_cq", 20)
    if isinstance(crf_or_cq, bool) or not isinstance(crf_or_cq, int):
        raise HTTPException(status_code=400, detail="crf_or_cq muss eine ganze Zahl sein.")

    # --- Loop-Parameter (optional; Defaults -> volle Abwärtskompatibilität) --
    loop_mode = body.get("loop_mode", "none")
    if not isinstance(loop_mode, str) or loop_mode not in _ALLOWED_LOOP_MODES:
        raise HTTPException(
            status_code=400,
            detail=f"loop_mode muss eine der Zeichenketten {', '.join(_ALLOWED_LOOP_MODES)} sein.",
        )

    loop_count = body.get("loop_count", 1)
    if (
        isinstance(loop_count, bool)
        or not isinstance(loop_count, int)
        or not (1 <= loop_count <= 10)
    ):
        raise HTTPException(status_code=400, detail="loop_count muss eine ganze Zahl in 1..10 sein.")

    loop_hold_sec = body.get("loop_hold_sec", 0.0)
    if (
        isinstance(loop_hold_sec, bool)
        or not isinstance(loop_hold_sec, (int, float))
        or not math.isfinite(float(loop_hold_sec))
        or not (0.0 <= float(loop_hold_sec) <= 5.0)
    ):
        raise HTTPException(status_code=400, detail="loop_hold_sec muss eine endliche Zahl in 0.0..5.0 sein.")

    loop_fade_sec = body.get("loop_fade_sec", 1.0)
    if (
        isinstance(loop_fade_sec, bool)
        or not isinstance(loop_fade_sec, (int, float))
        or not math.isfinite(float(loop_fade_sec))
        or not (0.1 <= float(loop_fade_sec) <= 5.0)
    ):
        raise HTTPException(status_code=400, detail="loop_fade_sec muss eine endliche Zahl in 0.1..5.0 sein.")

    loop_hold_sec = float(loop_hold_sec)
    loop_fade_sec = float(loop_fade_sec)

    # --- Optionaler Format-Tag & Thumbnail-Optionen (Abwärtskompatibel) ----
    format_tag_raw = body.get("format_tag")
    format_tag = ""
    if format_tag_raw is not None:
        ft = str(format_tag_raw).strip()
        if ft:
            if not _FORMAT_TAG_RE.match(ft):
                raise HTTPException(status_code=400, detail="format_tag darf nur Buchstaben, Ziffern, _ oder - enthalten (max. 16).")
            format_tag = ft

    thumb_fmt_raw = body.get("thumbnail_format", "none")
    thumb_fmt = str(thumb_fmt_raw or "none").lower().strip()
    if thumb_fmt not in ("none", "jpg", "png"):
        raise HTTPException(status_code=400, detail="thumbnail_format muss 'none', 'jpg' oder 'png' sein.")

    thumb_idx_raw = body.get("thumbnail_index")
    thumb_idx: int | None = None
    if thumb_idx_raw is not None:
        if isinstance(thumb_idx_raw, bool) or not isinstance(thumb_idx_raw, int) or thumb_idx_raw < 0 or thumb_idx_raw > 10000:
            raise HTTPException(status_code=400, detail="thumbnail_index muss eine ganze Zahl in 0..10000 sein.")
        thumb_idx = thumb_idx_raw

    # --- Encoder nur aus den im Profil verfügbaren Werten -------------------
    available = list(PROFILE.available_encoders or [])
    encoder_req = body.get("encoder")
    if encoder_req is not None:
        encoder_req = str(encoder_req).strip()
        if encoder_req not in available:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Encoder '{encoder_req}' nicht erlaubt. "
                    f"Verfügbar: {', '.join(available) or 'keine'}."
                ),
            )
    else:
        encoder_req = PROFILE.selected_encoder
        if not available or encoder_req not in available:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Kein verfügbarer Encoder (Profil-Default '{encoder_req}'). "
                    f"Verfügbar: {', '.join(available) or 'keine'}."
                ),
            )

    ext = ".mov" if encoder_req == "prores_ks" else ".mp4"

    # --- Arbeitsordner + meta.json anlegen ---------------------------------
    export_id = secrets.token_hex(12)
    export_dir = project_dir / f"_export_{export_id}"
    shutil.rmtree(export_dir, ignore_errors=True)  # idempotent
    frames_dir = export_dir / "frames"
    frames_dir.mkdir(parents=True)

    meta: dict[str, Any] = {
        "schema_version": 1,
        "project_id": project_id,
        "export_id": export_id,
        "created": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "fps": fps,
        "width": width,
        "height": height,
        "encoder_requested": encoder_req,
        "crf_or_cq": crf_or_cq,
        "extension": ext,
        "loop_mode": loop_mode,
        "loop_count": loop_count,
        "loop_hold_sec": loop_hold_sec,
        "loop_fade_sec": loop_fade_sec,
        "format_tag": format_tag,
        "thumbnail_format": thumb_fmt,
        "thumbnail_index": thumb_idx,
    }
    _atomic_write_json(export_dir / "meta.json", meta)

    return {"export_id": export_id, "encoder_requested": encoder_req, "extension": ext}


@app.post("/api/projects/{project_id}/export/{export_id}/frame/{index}")
async def export_frame(
    project_id: str,
    export_id: str,
    index: int,
    request: Request,
) -> dict[str, Any]:
    """Rohes PNG-Bytes als Frame entgegennehmen und ablegen.

    Prüft PNG-Magic-Header, max. 32 MB und ``index`` in 0..10000.
    """
    export_dir = _require_export_dir(project_id, export_id)
    if index < 0 or index > 10000:
        raise HTTPException(status_code=400, detail="index muss 0..10000 sein.")

    raw = await request.body()
    if not raw:
        raise HTTPException(status_code=400, detail="Leerer Frame-Body.")
    if len(raw) > _MAX_FRAME_BYTES:
        raise HTTPException(status_code=413, detail="Frame größer als 32 MB.")
    if not raw.startswith(_PNG_MAGIC):
        raise HTTPException(status_code=400, detail="Body ist kein PNG (Magic-Header fehlt).")

    frames_dir = export_dir / "frames"
    frames_dir.mkdir(parents=True, exist_ok=True)
    (frames_dir / f"frame_{index:06d}.png").write_bytes(raw)
    return {"index": index, "bytes": len(raw)}


@app.post("/api/projects/{project_id}/export/{export_id}/finish")
async def export_finish(project_id: str, export_id: str) -> dict[str, Any]:
    """Alle Frames zu einem Video encodieren (NVENC -> libx264-Fallback).

    Ruft ``encode_frame_dir`` über ``asyncio.to_thread`` auf und löscht den
    Arbeitsordner ``_export_<export_id>/`` im ``finally``-Block immer.
    """
    export_dir = _require_export_dir(project_id, export_id)

    meta_path = export_dir / "meta.json"
    if not meta_path.is_file():
        raise HTTPException(status_code=404, detail="meta.json fehlt – Export nicht gestartet.")
    try:
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError) as exc:
        raise HTTPException(status_code=500, detail=f"meta.json unlesbar: {exc}") from exc
    if not isinstance(meta, dict):
        raise HTTPException(status_code=500, detail="meta.json ist kein Objekt.")

    frames_dir = export_dir / "frames"
    frame_count = (
        len([p for p in frames_dir.iterdir() if p.is_file()]) if frames_dir.is_dir() else 0
    )
    if frame_count < 1:
        raise HTTPException(status_code=400, detail="Keine Frames übermittelt.")

    # Werte aus meta.json defensiv nachziehen (vom eigenen Start-Endpunkt geschrieben).
    try:
        fps = int(float(meta.get("fps") or 25))
    except (TypeError, ValueError):
        fps = 25
    try:
        crf_or_cq = int(meta.get("crf_or_cq", 20))
    except (TypeError, ValueError):
        crf_or_cq = 20
    encoder = meta.get("encoder_requested")

    # Loop-Werte defensiv aus meta.json nachziehen (Defaults = Abwärtskompatibilität).
    loop_mode = meta.get("loop_mode", "none")
    if not isinstance(loop_mode, str) or loop_mode not in _ALLOWED_LOOP_MODES:
        loop_mode = "none"
    loop_count = meta.get("loop_count", 1)
    if isinstance(loop_count, bool) or not isinstance(loop_count, int) or not (1 <= loop_count <= 10):
        loop_count = 1
    try:
        loop_hold_sec = float(meta.get("loop_hold_sec", 0.0))
    except (TypeError, ValueError):
        loop_hold_sec = 0.0
    if not math.isfinite(loop_hold_sec) or not (0.0 <= loop_hold_sec <= 5.0):
        loop_hold_sec = 0.0
    try:
        loop_fade_sec = float(meta.get("loop_fade_sec", 1.0))
    except (TypeError, ValueError):
        loop_fade_sec = 1.0
    if not math.isfinite(loop_fade_sec) or not (0.1 <= loop_fade_sec <= 5.0):
        loop_fade_sec = 1.0

    # Schutz gegen versehentliche Riesen-Exports (Output-Frame-Zahl berechnen).
    fps_check = int(fps) if fps and fps > 0 else 25
    estimated_frames = compute_loop_frame_count(
        frame_count, fps_check, loop_mode, loop_count, loop_hold_sec, loop_fade_sec
    )
    if estimated_frames > MAX_EXPORT_OUTPUT_FRAMES:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Loop-Export zu groß: geschätzte Ausgabe {estimated_frames} Frames "
                f"über Limit {MAX_EXPORT_OUTPUT_FRAMES}. loop_mode/loop_count reduzieren."
            ),
        )

    timestamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    ext = ".mov" if encoder == "prores_ks" else ".mp4"
    # Optionaler Format-Tag (z. B. 16x9, 9x16) für Multi-Format-Exports.
    raw_tag = meta.get("format_tag")
    format_tag = raw_tag if isinstance(raw_tag, str) and _FORMAT_TAG_RE.match(raw_tag) else ""
    tag_suffix = f"_{format_tag}" if format_tag else ""
    # Bei Loops einen kurzen Suffix anhängen (ohne die Bereinigung zu umgehen:
    # Suffix besteht nur aus zulässigen Datei-Zeichen).
    loop_suffix = ""
    if loop_mode != "none":
        loop_suffix = f"_{loop_mode}"
        if loop_count > 1:
            loop_suffix += f"_{loop_count}x"
    stem = f"{project_id}_{timestamp}_{export_id[:6]}{loop_suffix}{tag_suffix}"
    output_path = EXPORTS_DIR / f"{stem}{ext}"

    thumb_fmt = str(meta.get("thumbnail_format") or "none").lower().strip()
    if thumb_fmt not in ("none", "jpg", "png"):
        thumb_fmt = "none"
    thumb_idx_meta = meta.get("thumbnail_index")

    try:
        # encode_frame_dir ist blockierend (ffmpeg-Subprozess) -> Thread abseits
        # des Event-Loops. Enthält den NVENC->libx264-Fallback bereits selbst.
        result = await asyncio.to_thread(
            encode_frame_dir,
            frames_dir,
            output_path,
            fps=fps,
            encoder=encoder,
            crf_or_cq=crf_or_cq,
            loop_mode=loop_mode,
            loop_count=loop_count,
            loop_hold_sec=loop_hold_sec,
            loop_fade_sec=loop_fade_sec,
        )
        out_file = Path(result["output_path"])
        size_bytes = out_file.stat().st_size if out_file.is_file() else 0

        # Optionales Standbild/Thumbnail neben dem Video in EXPORTS_DIR ablegen.
        thumb_filename: str | None = None
        thumb_url: str | None = None
        if thumb_fmt in ("jpg", "png"):
            frame_files = sorted(p for p in frames_dir.iterdir() if p.is_file() and p.suffix.lower() == ".png")
            if frame_files:
                if isinstance(thumb_idx_meta, int) and not isinstance(thumb_idx_meta, bool):
                    chosen_idx = max(0, min(len(frame_files) - 1, thumb_idx_meta))
                else:
                    chosen_idx = len(frame_files) // 2
                src_frame = frame_files[chosen_idx]
                thumb_path = EXPORTS_DIR / f"{out_file.stem}_thumb.{thumb_fmt}"
                if thumb_fmt == "png":
                    _atomic_write_bytes(thumb_path, src_frame.read_bytes())
                else:
                    import cv2
                    img = cv2.imread(str(src_frame), cv2.IMREAD_COLOR)
                    if img is not None:
                        ok_jpg, enc_jpg = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), 92])
                        if ok_jpg:
                            _atomic_write_bytes(thumb_path, enc_jpg.tobytes())
                if thumb_path.is_file():
                    thumb_filename = thumb_path.name
                    thumb_url = f"/api/exports/{thumb_path.name}"

        resp: dict[str, Any] = {
            "filename": out_file.name,
            "download_url": f"/api/exports/{out_file.name}",
            "encoder_used": result["encoder_used"],
            "fallback_triggered": result["fallback_triggered"],
            "frames": result["frames"],
            "size_bytes": size_bytes,
            "loop_mode": loop_mode,
            "loop_count": loop_count,
            "duration_sec": round(result["frames"] / fps, 2) if fps > 0 else None,
        }
        if thumb_filename and thumb_url:
            resp["thumbnail_filename"] = thumb_filename
            resp["thumbnail_url"] = thumb_url
        return resp
    except (RuntimeError, FileNotFoundError, OSError) as exc:
        raise HTTPException(status_code=500, detail=f"Export fehlgeschlagen: {exc}") from exc
    finally:
        # Arbeitsordner nach Abschluss (Erfolg oder Fehler) immer entfernen.
        shutil.rmtree(export_dir, ignore_errors=True)


@app.delete("/api/projects/{project_id}/export/{export_id}")
async def export_delete(project_id: str, export_id: str) -> dict[str, Any]:
    """Export-Arbeitsordner verwerfen (Abbruch/Fehler) – idempotent."""
    project_dir = _project_dir(project_id)
    _validate_export_id(export_id)
    export_dir = (project_dir / f"_export_{export_id}").resolve()
    # Doppelte Absicherung: nur löschen, wenn der Pfad im Projektordner liegt.
    if export_dir.parent == project_dir.resolve():
        shutil.rmtree(export_dir, ignore_errors=True)
    return {"export_id": export_id, "deleted": True}


@app.get("/api/exports")
def list_exports() -> list[dict[str, Any]]:
    """Alle fertigen Export-Videos in EXPORTS_DIR auflisten (neueste zuerst)."""
    if not EXPORTS_DIR.is_dir():
        return []
    entries: list[tuple[float, dict[str, Any]]] = []
    for path in EXPORTS_DIR.iterdir():
        if not path.is_file() or not _EXPORT_FILE_RE.match(path.name):
            continue
        try:
            st = path.stat()
        except OSError:
            continue
        entries.append(
            (
                st.st_mtime,
                {
                    "filename": path.name,
                    "download_url": f"/api/exports/{path.name}",
                    "kind": "image" if path.suffix.lower() in (".jpg", ".png") else "video",
                    "size_bytes": st.st_size,
                    "modified": datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(
                        timespec="seconds"
                    ),
                },
            )
        )
    entries.sort(key=lambda item: item[0], reverse=True)
    return [item[1] for item in entries]


@app.post("/api/exports/sequence")
async def create_export_sequence(
    clips: str = Form(...),
    transition_sec: float = Form(0.8),
    transition_type: str = Form("fade"),
    audio_fade_in_sec: float = Form(1.0),
    audio_fade_out_sec: float = Form(1.5),
    audio_volume: float = Form(1.0),
    encoder: str | None = Form(None),
    crf: int = Form(20),
    title: str = Form("sequenz"),
    audio: UploadFile | None = File(None),
) -> dict[str, Any]:
    """2–6 exportierte Clips per FFmpeg xfade + optionalem Audio zu einer Sequenz verbinden."""
    try:
        clip_names = json.loads(clips)
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=400, detail="Ungültige Clip-Liste (JSON erwartet).") from exc

    if not isinstance(clip_names, list) or not (2 <= len(clip_names) <= 6):
        raise HTTPException(status_code=400, detail="Bitte zwischen 2 und 6 Video-Clips auswählen.")

    exports_root = EXPORTS_DIR.resolve()
    clip_paths: list[Path] = []
    for raw_name in clip_names:
        if not isinstance(raw_name, str) or not _EXPORT_FILE_RE.match(raw_name) or ".." in raw_name:
            raise HTTPException(status_code=400, detail=f"Ungültiger Clip-Dateiname: {raw_name!r}")
        if not raw_name.lower().endswith((".mp4", ".mov")):
            raise HTTPException(status_code=400, detail=f"Nur Video-Dateien (.mp4/.mov) erlaubt: {raw_name}")
        p = (EXPORTS_DIR / raw_name).resolve()
        if p.parent != exports_root or not p.is_file():
            raise HTTPException(status_code=404, detail=f"Export-Clip nicht gefunden: {raw_name}")
        clip_paths.append(p)

    t_type = (transition_type or "fade").strip().lower()
    if t_type not in ("cut", "none") and t_type not in SEQUENCE_TRANSITIONS:
        raise HTTPException(status_code=400, detail=f"Ungültiger Übergangstyp: {t_type}")

    if not math.isfinite(transition_sec) or not (0.0 <= transition_sec <= 3.0):
        transition_sec = max(0.0, min(3.0, transition_sec if math.isfinite(transition_sec) else 0.8))
    if not math.isfinite(audio_fade_in_sec) or audio_fade_in_sec < 0.0:
        audio_fade_in_sec = 1.0
    if not math.isfinite(audio_fade_out_sec) or audio_fade_out_sec < 0.0:
        audio_fade_out_sec = 1.5
    if not math.isfinite(audio_volume) or not (0.05 <= audio_volume <= 2.0):
        audio_volume = 1.0

    crf_val = max(14, min(30, int(crf)))
    enc_val = encoder.strip() if isinstance(encoder, str) and encoder.strip() else None
    if enc_val is not None and enc_val not in ("h264_nvenc", "hevc_nvenc", "av1_nvenc", "libx264", "prores_ks"):
        raise HTTPException(status_code=400, detail=f"Nicht unterstützter Encoder: {enc_val}")

    safe_title = re.sub(r"[^a-zA-Z0-9_-]+", "_", (title or "").strip()).strip("_-")[:32] or "sequenz"
    timestamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    ext = ".mov" if enc_val == "prores_ks" else ".mp4"
    EXPORTS_DIR.mkdir(parents=True, exist_ok=True)
    output_path = EXPORTS_DIR / f"{safe_title}_{timestamp}_{secrets.token_hex(3)}{ext}"

    tmp_dir: Path | None = None
    audio_tmp_path: Path | None = None
    try:
        if audio is not None and audio.filename:
            audio_ext = Path(audio.filename).suffix.lower()
            if audio_ext not in _ALLOWED_AUDIO_EXTS:
                raise HTTPException(
                    status_code=400,
                    detail=f"Nicht unterstütztes Audioformat '{audio_ext}'. Erlaubt: mp3, wav, m4a, ogg, aac, flac.",
                )
            audio_bytes = await audio.read(_MAX_AUDIO_UPLOAD_BYTES + 1)
            if len(audio_bytes) > _MAX_AUDIO_UPLOAD_BYTES:
                raise HTTPException(status_code=413, detail="Audiodatei überschreitet das Limit von 50 MB.")
            if audio_bytes:
                tmp_dir = Path(tempfile.mkdtemp(prefix="dm_seq_"))
                audio_tmp_path = tmp_dir / f"track{audio_ext}"
                audio_tmp_path.write_bytes(audio_bytes)

        result = await asyncio.to_thread(
            build_video_sequence,
            clip_paths,
            output_path,
            transition_sec=transition_sec,
            transition_type=t_type,
            audio_path=audio_tmp_path,
            audio_fade_in_sec=audio_fade_in_sec,
            audio_fade_out_sec=audio_fade_out_sec,
            audio_volume=audio_volume,
            encoder=enc_val,
            crf_or_cq=crf_val,
        )
        out_file = Path(result["output_path"])
        size_bytes = out_file.stat().st_size if out_file.is_file() else 0
        return {
            "filename": out_file.name,
            "download_url": f"/api/exports/{out_file.name}",
            "encoder_used": result["encoder_used"],
            "fallback_triggered": result["fallback_triggered"],
            "duration_sec": result["duration_sec"],
            "clips_count": result["clips_count"],
            "transition_sec": result["transition_sec"],
            "transition_type": result["transition_type"],
            "has_audio": result["has_audio"],
            "width": result["width"],
            "height": result["height"],
            "fps": result["fps"],
            "size_bytes": size_bytes,
        }
    except HTTPException:
        raise
    except (ValueError, FileNotFoundError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except (RuntimeError, OSError) as exc:
        raise HTTPException(status_code=500, detail=f"Sequenz-Export fehlgeschlagen: {exc}") from exc
    finally:
        if tmp_dir is not None:
            shutil.rmtree(tmp_dir, ignore_errors=True)


@app.get("/api/exports/{filename}")
def get_export_file(filename: str) -> FileResponse:
    """Fertiges Export-Video als Download ausliefern (nur .mp4/.mov)."""
    if not _EXPORT_FILE_RE.match(filename) or ".." in filename:
        raise HTTPException(status_code=400, detail="Ungültiger Dateiname.")
    file_path = (EXPORTS_DIR / filename).resolve()
    # Doppelte Absicherung: aufgelöster Pfad muss innerhalb von EXPORTS_DIR liegen.
    if file_path.parent != EXPORTS_DIR.resolve() or not file_path.is_file():
        raise HTTPException(status_code=404, detail="Export nicht gefunden.")
    media_type = "video/quicktime" if file_path.suffix.lower() == ".mov" else "video/mp4"
    return FileResponse(file_path, media_type=media_type, filename=file_path.name)


@app.delete("/api/exports/{filename}")
def delete_export_file(filename: str) -> dict[str, Any]:
    """Fertiges Export-Video löschen (nur .mp4/.mov, pfadgesichert)."""
    if not _EXPORT_FILE_RE.match(filename) or ".." in filename:
        raise HTTPException(status_code=400, detail="Ungültiger Dateiname.")
    file_path = (EXPORTS_DIR / filename).resolve()
    if file_path.parent != EXPORTS_DIR.resolve() or not file_path.is_file():
        raise HTTPException(status_code=404, detail="Export nicht gefunden.")
    file_path.unlink()
    return {"filename": filename, "deleted": True}


# ---------------------------------------------------------------------------
# Lokalisierungsdateien (locales/*.json) unter "/locales" mounten.
# ---------------------------------------------------------------------------
_LOCALES_DIR = REPO_ROOT / "locales"
if _LOCALES_DIR.is_dir():
    app.mount("/locales", StaticFiles(directory=str(_LOCALES_DIR)), name="locales")

# ---------------------------------------------------------------------------
# Statisches Frontend: web/ unter "/" mounten – NACH allen /api-Routen.
# ---------------------------------------------------------------------------
_WEB_DIR = REPO_ROOT / "web"
if _WEB_DIR.is_dir():
    app.mount("/", StaticFiles(directory=str(_WEB_DIR), html=True), name="web")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8091)
