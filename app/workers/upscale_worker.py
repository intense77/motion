"""Offline-Archiv-Upscaler (2x ONNX mit Tiling + Lanczos-Fallback) für docu-motion.

Skaliert kleine historische Scans (z. B. < 1600 px) auf eine schärfere
``stage.png`` hoch, ohne ``original.*`` zu verändern. Tiling begrenzt den
VRAM-/RAM-Bedarf zuverlässig im ``museum``-Profil (16 GB RAM).

Ausführbar sowohl als importierbares Modul (``run_upscale_job(...)``) als auch
als eigenständiger Subprozess:

    .venv/bin/python -m app.workers.upscale_worker \
        --input <original.jpg> --output <stage.png> \
        [--scale 2] [--max-side 4096] [--backend auto|onnx|lanczos] \
        [--tile-size 512] [--tile-overlap 32] [--device cuda:0|cpu]

Keine externen Downloads: Fehlt bei explizitem ``--backend onnx`` das lokale
Modell unter ``models/upscale/`` oder ``onnxruntime``, bricht der Worker mit
Exit-Code 2 (``EXIT_BACKEND_MISSING``) ab. ``stdout`` bleibt strikt der
einzelnen JSON-Zeile vorbehalten.
"""

from __future__ import annotations

import argparse
import contextlib
import importlib.util
import json
import os
import sys
from pathlib import Path
from typing import Any, Optional

REPO_ROOT = Path(__file__).resolve().parent.parent.parent

# Exit-Codes (konsistent zu depth_worker / sam_worker / inpaint_worker / matting_worker)
EXIT_OK = 0
EXIT_ERROR = 1
EXIT_BACKEND_MISSING = 2

# Prozess-lokaler ONNX-Session-Cache (aktiv im warm_worker-Modus).
_UPSCALE_SESSION_CACHE: dict[tuple[str, str], Any] = {}


def _log(msg: str) -> None:
    """Kurze Statusmeldung auf stderr (stdout bleibt für JSON reserviert)."""
    print(msg, file=sys.stderr)


def _resolve_models_dir() -> Path:
    """models_dir aus app.hardware auflösen (Fallback: REPO_ROOT/models)."""
    try:
        from app.hardware import resolve_profile

        raw = Path(resolve_profile().models_dir)
        return raw if raw.is_absolute() else (REPO_ROOT / raw)
    except Exception:  # noqa: BLE001
        return REPO_ROOT / "models"


def find_upscale_model(models_dir: Optional[Path] = None) -> Optional[Path]:
    """Lokales Upscale-ONNX-Modell unter ``<models_dir>/upscale/`` suchen (offline).

    Bevorzugt 2x-Modelle (``x2``, ``2x``, ``realesrgan``, ``swinir``), sonst
    alphabetisch erstes ``*.onnx``.
    """
    up_dir = (models_dir if models_dir is not None else _resolve_models_dir()) / "upscale"
    if not up_dir.is_dir():
        return None
    candidates = sorted(p for p in up_dir.glob("**/*.onnx") if p.is_file())
    if not candidates:
        return None
    for keyword in ("x2", "2x", "realesrgan", "swinir"):
        for cand in candidates:
            if keyword in cand.name.lower():
                return cand
    return candidates[0]


def upscale_onnx_available(models_dir: Optional[Path] = None) -> bool:
    """Schneller, importfreier Check, ob ein lokales Upscale-ONNX-Modell lauffähig ist."""
    if importlib.util.find_spec("onnxruntime") is None:
        return False
    return find_upscale_model(models_dir) is not None


def _resolve_device(device: Optional[str]) -> str:
    if device:
        return device
    try:
        from app.hardware import resolve_profile

        return resolve_profile().batch_device
    except Exception:  # noqa: BLE001
        return "cuda:0" if Path("/proc/driver/nvidia/version").is_file() else "cpu"


def _ort_providers(device: str) -> list[Any]:
    if device.startswith("cuda"):
        dev_id = 0
        if ":" in device:
            try:
                dev_id = int(device.split(":", 1)[1])
            except ValueError:
                dev_id = 0
        return [("CUDAExecutionProvider", {"device_id": dev_id}), "CPUExecutionProvider"]
    return ["CPUExecutionProvider"]


def _load_rgb_exif(input_path: Path) -> Any:
    """Bild EXIF-korrigiert als 3-Kanal-RGB-uint8 laden."""
    import numpy as np
    from PIL import Image, ImageOps

    with Image.open(input_path) as im:
        im = ImageOps.exif_transpose(im)
        if im.mode != "RGB":
            im = im.convert("RGB")
        return np.asarray(im, dtype=np.uint8)


def _compute_tile_slices(length: int, tile_size: int, overlap: int) -> list[tuple[int, int, int, int]]:
    """Berechnet ``(in_start, in_end, keep_start, keep_end)`` für nahtloses Tiling.

    Jede Kachel wird mit ``overlap`` überlappt inferiert; beim Zusammensetzen
    wird nur der innere, artefaktfreie Bereich ``[keep_start, keep_end)``
    übernommen (lückenlos über ``0..length``).
    """
    if length <= tile_size:
        return [(0, length, 0, length)]
    step = max(1, tile_size - 2 * overlap)
    slices: list[tuple[int, int, int, int]] = []
    keep_start = 0
    while keep_start < length:
        keep_end = min(length, keep_start + step)
        in_start = max(0, keep_start - overlap)
        in_end = min(length, keep_end + overlap)
        slices.append((in_start, in_end, keep_start, keep_end))
        if keep_end >= length:
            break
        keep_start = keep_end
    return slices


def _run_upscale_onnx(
    model_file: Path,
    rgb_u8: Any,
    use_device: str,
    tile_size: int = 512,
    tile_overlap: int = 32,
) -> tuple[Any, str, str, float]:
    """Gekachelte ONNX-Super-Resolution (Real-ESRGAN / SwinIR / etc.)."""
    import numpy as np
    import onnxruntime as ort  # type: ignore  # noqa: PLC0415

    cache_key = (str(model_file.resolve()), use_device)
    session = _UPSCALE_SESSION_CACHE.get(cache_key)
    if session is None:
        session = ort.InferenceSession(str(model_file), providers=_ort_providers(use_device))
        _UPSCALE_SESSION_CACHE[cache_key] = session

    inp = session.get_inputs()[0]
    use_fp16 = "float16" in str(inp.type).lower()
    h, w = rgb_u8.shape[:2]

    y_slices = _compute_tile_slices(h, tile_size, tile_overlap)
    x_slices = _compute_tile_slices(w, tile_size, tile_overlap)

    out_canvas: Optional[np.ndarray] = None
    model_scale = 2.0

    for y_in0, y_in1, y_keep0, y_keep1 in y_slices:
        for x_in0, x_in1, x_keep0, x_keep1 in x_slices:
            patch = rgb_u8[y_in0:y_in1, x_in0:x_in1]
            arr = patch.astype(np.float32) / 255.0
            tensor = np.ascontiguousarray(arr.transpose(2, 0, 1))[None]
            if use_fp16:
                tensor = tensor.astype(np.float16)

            raw = np.asarray(session.run(None, {inp.name: tensor})[0], dtype=np.float32)
            if raw.ndim == 4 and raw.shape[0] == 1:
                raw = raw[0]
            if raw.ndim != 3 or raw.shape[0] < 3:
                raise RuntimeError(f"Unerwartete Upscaler-Ausgabeform: {raw.shape}")
            out_hwc = np.ascontiguousarray(raw[:3].transpose(1, 2, 0))
            if out_hwc.size and float(np.nanmax(out_hwc)) > 1.5:
                out_hwc = out_hwc / 255.0
            np.clip(out_hwc, 0.0, 1.0, out=out_hwc)
            out_u8 = np.round(out_hwc * 255.0).astype(np.uint8)

            in_h = y_in1 - y_in0
            in_w = x_in1 - x_in0
            if out_canvas is None:
                model_scale = out_u8.shape[0] / float(in_h)
                out_h_total = int(round(h * model_scale))
                out_w_total = int(round(w * model_scale))
                out_canvas = np.zeros((out_h_total, out_w_total, 3), dtype=np.uint8)

            sy = out_u8.shape[0] / float(in_h)
            sx = out_u8.shape[1] / float(in_w)
            crop_y0 = int(round((y_keep0 - y_in0) * sy))
            crop_y1 = int(round((y_keep1 - y_in0) * sy))
            crop_x0 = int(round((x_keep0 - x_in0) * sx))
            crop_x1 = int(round((x_keep1 - x_in0) * sx))

            dst_y0 = int(round(y_keep0 * model_scale))
            dst_x0 = int(round(x_keep0 * model_scale))
            cropped = out_u8[crop_y0:crop_y1, crop_x0:crop_x1]
            dst_y1 = min(out_canvas.shape[0], dst_y0 + cropped.shape[0])
            dst_x1 = min(out_canvas.shape[1], dst_x0 + cropped.shape[1])
            out_canvas[dst_y0:dst_y1, dst_x0:dst_x1] = cropped[: dst_y1 - dst_y0, : dst_x1 - dst_x0]

    assert out_canvas is not None
    active_providers = list(session.get_providers()) if hasattr(session, "get_providers") else []
    actual_device = (
        use_device
        if (use_device.startswith("cuda") and "CUDAExecutionProvider" in active_providers)
        else "cpu"
    )
    return out_canvas, actual_device, ("float16" if use_fp16 else "float32"), model_scale


def _run_upscale_lanczos(rgb_u8: Any, target_w: int, target_h: int) -> Any:
    """Klassischer Offline-Fallback: Lanczos4 + dezente Unscharf-Maskierung."""
    import cv2
    import numpy as np

    up = cv2.resize(rgb_u8, (target_w, target_h), interpolation=cv2.INTER_LANCZOS4)
    blur = cv2.GaussianBlur(up, (0, 0), sigmaX=1.0, sigmaY=1.0)
    sharpened = cv2.addWeighted(up, 1.25, blur, -0.25, 0)
    return np.clip(sharpened, 0, 255).astype(np.uint8)


def run_upscale_job(
    input_path: str | Path,
    output_path: str | Path,
    scale: float = 2.0,
    max_side: Optional[int] = None,
    backend: str = "auto",
    model_path: Optional[str | Path] = None,
    device: Optional[str] = None,
    tile_size: int = 512,
    tile_overlap: int = 32,
) -> dict[str, Any]:
    """Archiv-Bild hochskalieren (auto: ONNX -> Lanczos-Fallback)."""
    os.environ.setdefault("HF_HUB_OFFLINE", "1")

    backend = str(backend or "auto").lower().strip()
    if backend not in ("auto", "onnx", "lanczos"):
        raise ValueError(f"Unbekanntes Backend '{backend}'. Erlaubt: auto, onnx, lanczos.")

    input_path = Path(input_path)
    output_path = Path(output_path)
    if not input_path.is_file():
        raise FileNotFoundError(f"Eingabebild nicht gefunden: {input_path}")
    output_path.parent.mkdir(parents=True, exist_ok=True)

    scale = max(1.0, min(4.0, float(scale)))
    tile_size = max(128, int(tile_size))
    tile_overlap = max(0, min(tile_size // 4, int(tile_overlap)))

    if max_side is None:
        try:
            from app.hardware import resolve_profile

            max_side = int(resolve_profile().max_stage_px)
        except Exception:  # noqa: BLE001
            max_side = 4096
    max_side = max(256, int(max_side))

    import cv2

    rgb = _load_rgb_exif(input_path)
    orig_h, orig_w = rgb.shape[:2]

    # Zielmaße berechnen (auf max_side deckeln, niemals verkleinern).
    desired_w = int(round(orig_w * scale))
    desired_h = int(round(orig_h * scale))
    longest = max(desired_w, desired_h)
    if longest > max_side:
        cap_ratio = max_side / float(longest)
        desired_w = max(orig_w, int(round(desired_w * cap_ratio)))
        desired_h = max(orig_h, int(round(desired_h * cap_ratio)))

    explicit_model = Path(model_path) if model_path else None
    model_file: Optional[Path] = None
    backend_used = backend

    if backend == "lanczos":
        backend_used = "lanczos"
    elif backend == "onnx":
        model_file = explicit_model if explicit_model else find_upscale_model()
        if model_file is None or not model_file.is_file():
            _log(
                f"[upscale_worker] FEHLER: Kein lokales Upscale-ONNX-Modell unter "
                f"{_resolve_models_dir() / 'upscale'} gefunden."
            )
            sys.exit(EXIT_BACKEND_MISSING)
        if importlib.util.find_spec("onnxruntime") is None:
            _log("[upscale_worker] FEHLER: onnxruntime fehlt für ONNX-Upscaling.")
            sys.exit(EXIT_BACKEND_MISSING)
        backend_used = "onnx"
    else:  # auto
        cand = explicit_model if explicit_model else find_upscale_model()
        if cand and cand.is_file() and importlib.util.find_spec("onnxruntime") is not None:
            backend_used = "onnx"
            model_file = cand
        else:
            _log(
                f"[upscale_worker] WARNUNG: Kein lokales Upscale-ONNX-Modell unter "
                f"{_resolve_models_dir() / 'upscale'} – Fallback auf Lanczos4."
            )
            backend_used = "lanczos"

    actual_device = "cpu"
    dtype_name = "uint8"
    if backend_used == "onnx":
        use_device = _resolve_device(device)
        try:
            with contextlib.redirect_stdout(sys.stderr):
                assert model_file is not None
                out_rgb, actual_device, dtype_name, _model_scale = _run_upscale_onnx(
                    model_file,
                    rgb,
                    use_device=use_device,
                    tile_size=tile_size,
                    tile_overlap=tile_overlap,
                )
        except SystemExit:
            raise
        except Exception as exc:  # noqa: BLE001
            _log(f"[upscale_worker] FEHLER: ONNX-Upscaling fehlgeschlagen: {exc}")
            sys.exit(EXIT_ERROR)
        if out_rgb.shape[:2] != (desired_h, desired_w):
            interp = cv2.INTER_AREA if out_rgb.shape[0] > desired_h else cv2.INTER_CUBIC
            out_rgb = cv2.resize(out_rgb, (desired_w, desired_h), interpolation=interp)
    else:
        out_rgb = _run_upscale_lanczos(rgb, desired_w, desired_h)

    out_bgr = cv2.cvtColor(out_rgb, cv2.COLOR_RGB2BGR)
    tmp_path = output_path.with_name(f".{output_path.name}.tmp.{os.getpid()}.png")
    try:
        cv2.imwrite(str(tmp_path), out_bgr)
        os.replace(tmp_path, output_path)
    finally:
        if tmp_path.exists():
            tmp_path.unlink(missing_ok=True)

    result = {
        "backend_used": backend_used,
        "model": str(model_file) if model_file else None,
        "device": actual_device,
        "dtype": dtype_name,
        "orig_width": orig_w,
        "orig_height": orig_h,
        "width": desired_w,
        "height": desired_h,
        "scale_applied": round(desired_w / float(orig_w), 3) if orig_w else 1.0,
        "output": str(output_path),
    }
    print(json.dumps(result, ensure_ascii=False))
    return result


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="app.workers.upscale_worker",
        description="Offline-Archiv-Upscaler (2x ONNX mit Tiling + Lanczos-Fallback).",
    )
    parser.add_argument("--input", required=True, help="Eingabebild (z. B. original.jpg).")
    parser.add_argument("--output", required=True, help="Ausgabepfad (z. B. stage.png).")
    parser.add_argument("--scale", type=float, default=2.0, help="Zielfaktor (1.0..4.0, Default: 2.0).")
    parser.add_argument(
        "--max-side",
        type=int,
        default=None,
        help="Maximale Kantenlänge der Ausgabe (Default: profile.max_stage_px).",
    )
    parser.add_argument(
        "--backend",
        default="auto",
        choices=["auto", "onnx", "lanczos"],
        help="Backend-Wahl (Default: auto = ONNX -> Lanczos-Fallback).",
    )
    parser.add_argument(
        "--model-path",
        default=None,
        help="Expliziter Pfad zu einem Upscale-ONNX-Modell (Default: Suche in models/upscale/).",
    )
    parser.add_argument(
        "--device",
        default=None,
        help="Gerät (z. B. cuda:1, cuda:0, cpu). Default: profile.batch_device.",
    )
    parser.add_argument("--tile-size", type=int, default=512, help="Kachelgröße für ONNX (Default: 512).")
    parser.add_argument("--tile-overlap", type=int, default=32, help="Kachel-Überlappung (Default: 32).")
    return parser


def main(argv: Optional[list[str]] = None) -> int:
    args = _build_parser().parse_args(argv)
    try:
        run_upscale_job(
            input_path=args.input,
            output_path=args.output,
            scale=args.scale,
            max_side=args.max_side,
            backend=args.backend,
            model_path=args.model_path,
            device=args.device,
            tile_size=args.tile_size,
            tile_overlap=args.tile_overlap,
        )
    except FileNotFoundError as exc:
        _log(f"[upscale_worker] FEHLER: {exc}")
        return EXIT_ERROR
    except SystemExit as exc:
        code = exc.code if isinstance(exc.code, int) else EXIT_ERROR
        return code
    except Exception as exc:  # noqa: BLE001
        _log(f"[upscale_worker] FEHLER: {exc}")
        return EXIT_ERROR
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
