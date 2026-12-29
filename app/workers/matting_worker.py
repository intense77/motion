"""BiRefNet-ONNX-Matting-Worker für docu-motion (1-Klick-Freistellung mit weichem Alpha).

Ausführbar sowohl als importierbares Modul (``run_matting_job(...)``) als auch
als eigenständiger Subprozess:

    .venv/bin/python -m app.workers.matting_worker \
        --input <bild> --output <maske_8bit.png> \
        [--model-path <birefnet.onnx>] [--device cuda:0|cpu] \
        [--input-size 1024] [--binary] [--feather 0]

Ausgabe-Konvention (passend zu ``web/app.js`` und LaMa-Inpainting):
8-Bit-Einzelkanal-PNG, ``0`` = Hintergrund, ``255`` = Motiv, mit weichen
Alpha-Übergängen an feinen Kanten (Haare, Bäume, Rauch).

Keine externen Downloads: Fehlt ``onnxruntime`` oder das lokale ONNX-Modell
unter ``models/birefnet/``, bricht der Worker mit Exit-Code 2
(``EXIT_BACKEND_MISSING``) ab. ``stdout`` bleibt strikt der einzelnen
JSON-Zeile vorbehalten.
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

# Exit-Codes (konsistent zu depth_worker / sam_worker / inpaint_worker)
EXIT_OK = 0
EXIT_ERROR = 1
EXIT_BACKEND_MISSING = 2

# Prozess-lokaler ONNX-Session-Cache (aktiv im warm_worker-Modus; im subprocess-Modus mit Prozessende frei).
_BIREFNET_SESSION_CACHE: dict[tuple[str, str], Any] = {}

_IMAGENET_MEAN = (0.485, 0.456, 0.406)
_IMAGENET_STD = (0.229, 0.224, 0.225)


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


def find_birefnet_model(models_dir: Optional[Path] = None) -> Optional[Path]:
    """Lokales BiRefNet-ONNX-Modell unter ``<models_dir>/birefnet/`` suchen (offline).

    Bevorzugt Dateinamen mit ``matting``, dann ``hr``, dann ``general``, sonst
    alphabetisch erstes ``*.onnx``.
    """
    biref_dir = (models_dir if models_dir is not None else _resolve_models_dir()) / "birefnet"
    if not biref_dir.is_dir():
        return None
    candidates = sorted(p for p in biref_dir.glob("**/*.onnx") if p.is_file())
    if not candidates:
        return None
    for keyword in ("matting", "hr", "general"):
        for cand in candidates:
            if keyword in cand.name.lower():
                return cand
    return candidates[0]


def birefnet_available(models_dir: Optional[Path] = None) -> bool:
    """Schneller, importfreier Check, ob BiRefNet-ONNX lokal lauffähig ist."""
    if importlib.util.find_spec("onnxruntime") is None:
        return False
    return find_birefnet_model(models_dir) is not None


def _resolve_device(device: Optional[str]) -> str:
    if device:
        return device
    try:
        from app.hardware import resolve_profile

        return resolve_profile().interactive_device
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


def _resolve_input_hw(input_shape: Any, fallback_size: int) -> tuple[int, int]:
    """Zielauflösung (H, W) aus der ONNX-Input-Shape ableiten (oder Vielfaches von 32)."""
    if isinstance(input_shape, (list, tuple)) and len(input_shape) >= 4:
        h_dim, w_dim = input_shape[2], input_shape[3]
        if isinstance(h_dim, int) and h_dim > 0 and isinstance(w_dim, int) and w_dim > 0:
            return h_dim, w_dim
    size = max(256, int(round(fallback_size / 32.0)) * 32)
    return size, size


def _preprocess_rgb(rgb_u8: Any, target_h: int, target_w: int, use_fp16: bool) -> Any:
    """RGB-uint8 -> NCHW ImageNet-normalisierter Tensor für BiRefNet."""
    import cv2
    import numpy as np

    resized = cv2.resize(rgb_u8, (target_w, target_h), interpolation=cv2.INTER_AREA)
    arr = resized.astype(np.float32) / 255.0
    mean = np.asarray(_IMAGENET_MEAN, dtype=np.float32).reshape(1, 1, 3)
    std = np.asarray(_IMAGENET_STD, dtype=np.float32).reshape(1, 1, 3)
    arr = (arr - mean) / std
    nchw = np.ascontiguousarray(arr.transpose(2, 0, 1))[None]
    return nchw.astype(np.float16 if use_fp16 else np.float32)


def _postprocess_alpha(
    raw_out: Any,
    orig_w: int,
    orig_h: int,
    *,
    binary: bool = False,
    feather: int = 0,
) -> Any:
    """ONNX-Ausgabe (Logits oder Wahrscheinlichkeiten) -> 8-Bit-Alpha-Maske (H, W)."""
    import cv2
    import numpy as np

    arr = np.asarray(raw_out, dtype=np.float32)
    arr = np.squeeze(arr)
    if arr.ndim == 3:
        arr = arr[0]
    if arr.ndim != 2:
        raise RuntimeError(f"Unerwartete BiRefNet-Ausgabeform: {arr.shape}")

    finite = np.isfinite(arr)
    if not finite.any():
        raise RuntimeError("BiRefNet-Ausgabe enthält ausschließlich NaN/Inf.")
    if not finite.all():
        arr = np.where(finite, arr, 0.0)

    amin = float(arr.min())
    amax = float(arr.max())
    if amin < -0.01 or amax > 1.01:
        # Roh-Logits -> numerisch stabile Sigmoid-Aktivierung.
        prob = 1.0 / (1.0 + np.exp(-np.clip(arr, -60.0, 60.0)))
    else:
        prob = np.clip(arr, 0.0, 1.0)

    if prob.shape != (orig_h, orig_w):
        prob = cv2.resize(prob, (orig_w, orig_h), interpolation=cv2.INTER_LINEAR)
        prob = np.clip(prob, 0.0, 1.0)

    if binary:
        mask_u8 = (prob >= 0.5).astype(np.uint8) * 255
    else:
        mask_u8 = np.round(prob * 255.0).astype(np.uint8)

    if feather and feather > 0:
        ksize = int(feather) * 2 + 1
        mask_u8 = cv2.GaussianBlur(mask_u8, (ksize, ksize), 0)

    return mask_u8


def run_matting_job(
    input_path: str | Path,
    output_path: str | Path,
    model_path: Optional[str | Path] = None,
    device: Optional[str] = None,
    input_size: int = 1024,
    binary: bool = False,
    feather: int = 0,
) -> dict[str, Any]:
    """BiRefNet-ONNX-Matting ausführen. Gibt ein Ergebnis-Dictionary zurück."""
    os.environ.setdefault("HF_HUB_OFFLINE", "1")

    input_path = Path(input_path)
    output_path = Path(output_path)
    if not input_path.is_file():
        raise FileNotFoundError(f"Eingabebild nicht gefunden: {input_path}")
    output_path.parent.mkdir(parents=True, exist_ok=True)

    resolved_model = Path(model_path) if model_path else find_birefnet_model()
    if resolved_model is None or not resolved_model.is_file():
        _log(
            "[matting_worker] FEHLER: Kein lokales BiRefNet-ONNX-Modell unter "
            f"{_resolve_models_dir() / 'birefnet'} gefunden."
        )
        sys.exit(EXIT_BACKEND_MISSING)

    try:
        import onnxruntime as ort  # type: ignore  # noqa: PLC0415
    except ImportError:
        _log("[matting_worker] FEHLER: onnxruntime fehlt für BiRefNet-Matting.")
        sys.exit(EXIT_BACKEND_MISSING)

    import cv2
    import numpy as np

    img = cv2.imread(str(input_path), cv2.IMREAD_UNCHANGED)
    if img is None:
        _log(f"[matting_worker] FEHLER: Eingabebild konnte nicht geladen werden: {input_path}")
        sys.exit(EXIT_ERROR)
    if img.ndim == 2:
        rgb = cv2.cvtColor(img, cv2.COLOR_GRAY2RGB)
    elif img.ndim == 3 and img.shape[2] == 4:
        rgb = cv2.cvtColor(img, cv2.COLOR_BGRA2RGB)
    elif img.ndim == 3 and img.shape[2] == 3:
        rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
    else:
        _log(f"[matting_worker] FEHLER: Unerwartetes Bildformat: {img.shape}")
        sys.exit(EXIT_ERROR)
    orig_h, orig_w = rgb.shape[:2]

    use_device = _resolve_device(device)
    cache_key = (str(resolved_model.resolve()), use_device)

    try:
        with contextlib.redirect_stdout(sys.stderr):
            session = _BIREFNET_SESSION_CACHE.get(cache_key)
            if session is None:
                session = ort.InferenceSession(
                    str(resolved_model),
                    providers=_ort_providers(use_device),
                )
                _BIREFNET_SESSION_CACHE[cache_key] = session

            inp = session.get_inputs()[0]
            target_h, target_w = _resolve_input_hw(inp.shape, input_size)
            use_fp16 = "float16" in str(inp.type).lower()
            tensor = _preprocess_rgb(rgb, target_h, target_w, use_fp16=use_fp16)
            outs = session.run(None, {inp.name: tensor})
    except SystemExit:
        raise
    except Exception as exc:  # noqa: BLE001
        _log(f"[matting_worker] FEHLER: BiRefNet-Inferenz fehlgeschlagen: {exc}")
        sys.exit(EXIT_ERROR)

    if not outs:
        _log("[matting_worker] FEHLER: Leere Ausgabe von BiRefNet erhalten.")
        sys.exit(EXIT_ERROR)

    mask_u8 = _postprocess_alpha(
        outs[-1],
        orig_w,
        orig_h,
        binary=bool(binary),
        feather=max(0, int(feather)),
    )
    cv2.imwrite(str(output_path), mask_u8)

    active_providers = list(session.get_providers()) if hasattr(session, "get_providers") else []
    actual_device = (
        use_device
        if (use_device.startswith("cuda") and "CUDAExecutionProvider" in active_providers)
        else "cpu"
    )
    mask_pixels = int(np.count_nonzero(mask_u8 > 127))
    mask_ratio = mask_pixels / float(orig_w * orig_h) if (orig_w * orig_h) else 0.0

    result = {
        "backend_used": "birefnet_onnx",
        "model": str(resolved_model),
        "device": actual_device,
        "dtype": "float16" if use_fp16 else "float32",
        "input_hw": [target_h, target_w],
        "width": orig_w,
        "height": orig_h,
        "soft_alpha": not bool(binary),
        "mask_pixels": mask_pixels,
        "mask_ratio": mask_ratio,
        "output": str(output_path),
    }
    print(json.dumps(result, ensure_ascii=False))
    return result


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="app.workers.matting_worker",
        description="BiRefNet-ONNX-Matting (8-Bit-Alpha-Maske: 0=Hintergrund, 255=Motiv).",
    )
    parser.add_argument("--input", required=True, help="Eingabebild (Pfad).")
    parser.add_argument("--output", required=True, help="Ausgabe: 8-Bit-Alpha-PNG.")
    parser.add_argument(
        "--model-path",
        default=None,
        help="Expliziter Pfad zum BiRefNet-ONNX-Modell (Default: Suche in models/birefnet/).",
    )
    parser.add_argument(
        "--device",
        default=None,
        help="Gerät (z. B. cuda:0 oder cpu). Default: profile.interactive_device.",
    )
    parser.add_argument(
        "--input-size",
        type=int,
        default=1024,
        help="Zielgröße bei dynamischer ONNX-Shape (Vielfaches von 32, Default: 1024).",
    )
    parser.add_argument(
        "--binary",
        action="store_true",
        help="Harte Binärmaske (0/255) statt weichem 8-Bit-Alpha ausgeben.",
    )
    parser.add_argument(
        "--feather",
        type=int,
        default=0,
        help="Zusätzliche Gaussian-Alpha-Blende am Rand in Pixeln (Default: 0).",
    )
    return parser


def main(argv: Optional[list[str]] = None) -> int:
    args = _build_parser().parse_args(argv)
    try:
        run_matting_job(
            input_path=args.input,
            output_path=args.output,
            model_path=args.model_path,
            device=args.device,
            input_size=args.input_size,
            binary=args.binary,
            feather=args.feather,
        )
    except FileNotFoundError as exc:
        _log(f"[matting_worker] FEHLER: {exc}")
        return EXIT_ERROR
    except SystemExit as exc:
        code = exc.code if isinstance(exc.code, int) else EXIT_ERROR
        return code
    except Exception as exc:  # noqa: BLE001
        _log(f"[matting_worker] FEHLER: {exc}")
        return EXIT_ERROR
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
