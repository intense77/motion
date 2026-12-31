"""Inpaint-Worker (LaMa) für docu-motion.

Führt das lokale big-lama TorchScript-Modell aus, um maskierte Bildbereiche
zu füllen. Ausführbar sowohl als importierbares Modul
(``run_inpaint_job(...)``) als auch als eigenständiger Subprozess:

    .venv/bin/python -m app.workers.inpaint_worker \
        --input <bild> --mask <maske> --output <ausgabe.png> \
        [--model-path <pfad>] [--device <cuda:0|cpu>] \
        [--dilate 8] [--feather 4] [--max-side 1536]

Modell-Vertrag (bereits lokal verifiziert): Eingabe/Ausgabe in ``float32``
(kein fp16-Autocast wegen FFT/FFC-Stabilität):
  - ``img``:  (1, 3, H, W), RGB, Wertebereich [0.0, 1.0]
  - ``mask``: (1, 1, H, W), binär {0.0, 1.0} (1.0 = Bereich zum Auffüllen)
  - Output:   (1, 3, H, W), RGB, Wertebereich [0.0, 1.0]

stdout bleibt strikt der einzelnen JSON-Zeile vorbehalten; alle Status- und
Fehlermeldungen laufen über stderr. ``torch`` wird erst innerhalb der
Inferenzfunktion importiert, damit ``--help`` schnell und torch-frei bleibt.
Bei fehlendem torch oder fehlender ``.pt``-Datei: Exit-Code 2 (kein
Internet-Download).
"""

from __future__ import annotations

import argparse
import contextlib
import importlib.util
import json
import shutil
import sys
from pathlib import Path
from typing import Any, Optional

REPO_ROOT = Path(__file__).resolve().parent.parent.parent

# Exit-Codes (passend zu app/workers/depth_worker.py)
EXIT_OK = 0
EXIT_ERROR = 1
EXIT_BACKEND_MISSING = 2

# Prozess-lokaler Modell-Cache (aktiv im warm_worker-Modus; im subprocess-Modus mit Prozessende frei).
_LAMA_MODEL_CACHE: dict[tuple[str, str, str], Any] = {}


def _resolve_models_dir() -> Path:
    """models_dir aus app.hardware auflösen (Fallback: REPO_ROOT/models)."""
    try:
        from app.hardware import resolve_profile

        raw = Path(resolve_profile().models_dir)
        return raw if raw.is_absolute() else (REPO_ROOT / raw)
    except Exception:  # noqa: BLE001
        return REPO_ROOT / "models"


def _log(msg: str) -> None:
    """Kurze Statusmeldung auf stderr (stdout bleibt für JSON reserviert)."""
    print(msg, file=sys.stderr)


def _resolve_device(device: Optional[str]) -> str:
    """Gerätewahl: ein explizites ``--device`` hat immer Vorrang.

    Default: ``cuda:0`` falls verfügbar, sonst ``cpu`` – bewusst OHNE
    torch-Import (torch-freie Heuristik über Präsenz des NVIDIA-Treibers),
    damit auch der Empty-Mask-Pfad schnell und torch-frei bleibt.
    """
    if device:
        return device
    if (
        importlib.util.find_spec("torch") is not None
        and Path("/proc/driver/nvidia/version").is_file()
    ):
        return "cuda:0"
    return "cpu"


def _ort_providers(use_device: str) -> list[Any]:
    """ONNX-Runtime-Provider inkl. expliziter CUDA-device_id (wichtig für cuda:1 auf Workstation)."""
    if use_device.startswith("cuda"):
        dev_id = 0
        if ":" in use_device:
            try:
                dev_id = int(use_device.split(":", 1)[1])
            except ValueError:
                dev_id = 0
        return [("CUDAExecutionProvider", {"device_id": dev_id}), "CPUExecutionProvider"]
    return ["CPUExecutionProvider"]


def _find_lama_onnx(lama_dir: Path) -> Optional[Path]:
    """Lokales LaMa-ONNX-Modell suchen (bevorzugt gegenüber Pickle/TorchScript)."""
    preferred = lama_dir / "big-lama.onnx"
    if preferred.is_file():
        return preferred
    if lama_dir.is_dir():
        candidates = sorted(lama_dir.glob("*.onnx"))
        if candidates:
            return candidates[0]
    return None


def find_mat_onnx(models_dir: Optional[Path] = None) -> Optional[Path]:
    """Lokales MAT-ONNX-Modell (Mask-Aware Transformer) unter ``<models_dir>/mat/`` suchen."""
    mat_dir = (models_dir if models_dir is not None else _resolve_models_dir()) / "mat"
    if not mat_dir.is_dir():
        return None
    for name in ("mat.onnx", "mat_places512.onnx"):
        cand = mat_dir / name
        if cand.is_file():
            return cand
    candidates = sorted(p for p in mat_dir.glob("**/*.onnx") if p.is_file())
    return candidates[0] if candidates else None


def find_mat_safetensors(models_dir: Optional[Path] = None) -> Optional[Path]:
    """Lokales MAT-Safetensors-Modell (z. B. ``MAT_Places512_G_fp16.safetensors``) suchen."""
    mat_dir = (models_dir if models_dir is not None else _resolve_models_dir()) / "mat"
    if not mat_dir.is_dir():
        return None
    candidates = sorted(p for p in mat_dir.glob("**/*.safetensors") if p.is_file())
    if not candidates:
        return None
    for keyword in ("mat_places", "mat", "places"):
        for cand in candidates:
            if keyword in cand.name.lower():
                return cand
    return candidates[0]


def _spandrel_mat_runtime_available() -> bool:
    return (
        importlib.util.find_spec("torch") is not None
        and importlib.util.find_spec("spandrel") is not None
        and importlib.util.find_spec("spandrel_extra_arches") is not None
    )


def find_mat_model(models_dir: Optional[Path] = None) -> Optional[Path]:
    """Bevorzugtes verfügbares MAT-Modell suchen (Safetensors/Spandrel oder ONNX)."""
    st = find_mat_safetensors(models_dir)
    if st is not None and _spandrel_mat_runtime_available():
        return st
    ox = find_mat_onnx(models_dir)
    if ox is not None and importlib.util.find_spec("onnxruntime") is not None:
        return ox
    return st or ox


def mat_available(models_dir: Optional[Path] = None) -> bool:
    """Schneller, importfreier Check, ob MAT (Safetensors/Spandrel oder ONNX) lokal lauffähig ist."""
    if _spandrel_mat_runtime_available() and find_mat_safetensors(models_dir) is not None:
        return True
    if importlib.util.find_spec("onnxruntime") is not None and find_mat_onnx(models_dir) is not None:
        return True
    return False


def _find_lama_ts(lama_dir: Path) -> Optional[Path]:
    """Lokales big-lama TorchScript-Modell suchen (ohne Internet-Download)."""
    preferred = lama_dir / "big-lama.pt"
    if preferred.is_file():
        return preferred
    if lama_dir.is_dir():
        candidates = sorted(lama_dir.glob("*.pt"))
        if candidates:
            return candidates[0]
    return None


def _find_lama_model() -> Optional[Path]:
    """Rückwärtskompatible Suche: bevorzugt ONNX, sonst TorchScript."""
    lama_dir = _resolve_models_dir() / "lama"
    return _find_lama_onnx(lama_dir) or _find_lama_ts(lama_dir)


def _run_lama_onnx(
    model_file: Path,
    img_work: Any,
    mask_work: Any,
    use_device: str,
) -> Any:
    """LaMa-ONNX-Inferenz über onnxruntime (mit Prozess-Cache)."""
    import cv2
    import numpy as np
    import onnxruntime as ort  # type: ignore  # noqa: PLC0415

    providers = _ort_providers(use_device)
    cache_key = ("onnx", str(model_file), use_device)
    session = _LAMA_MODEL_CACHE.get(cache_key)
    if session is None:
        session = ort.InferenceSession(str(model_file), providers=providers)
        _LAMA_MODEL_CACHE[cache_key] = session

    rgb = cv2.cvtColor(img_work, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
    img_in = np.ascontiguousarray(rgb.transpose(2, 0, 1))[None]  # (1, 3, H, W)
    mask_in = mask_work.astype(np.float32)[None, None]  # (1, 1, H, W)
    inputs = session.get_inputs()
    feeds = {inputs[0].name: img_in, inputs[1].name: mask_in}
    out = session.run(None, feeds)[0]
    return np.asarray(out, dtype=np.float32)


def _run_mat_onnx(
    model_file: Path,
    img_work: Any,
    mask_work: Any,
    use_device: str,
) -> Any:
    """MAT-ONNX-Inferenz (Mask-Aware Transformer) über onnxruntime (mit Prozess-Cache).

    MAT-Konvention: ``image`` in ``[-1, 1]`` (NCHW), ``mask`` mit ``1.0`` = bekannt
    und ``0.0`` = aufzufüllende Lücke (invertiert gegenüber LaMa). Bei fester
    ONNX-Input-Shape (z. B. 512x512) wird temporär skaliert und das Ergebnis
    zurück auf ``(work_height, work_width)`` gebracht.
    """
    import cv2
    import numpy as np
    import onnxruntime as ort  # type: ignore  # noqa: PLC0415

    providers = _ort_providers(use_device)
    cache_key = ("mat_onnx", str(model_file), use_device)
    session = _LAMA_MODEL_CACHE.get(cache_key)
    if session is None:
        session = ort.InferenceSession(str(model_file), providers=providers)
        _LAMA_MODEL_CACHE[cache_key] = session

    inputs = session.get_inputs()
    inp_shape = inputs[0].shape
    orig_h, orig_w = img_work.shape[:2]
    target_h, target_w = orig_h, orig_w
    if isinstance(inp_shape, (list, tuple)) and len(inp_shape) >= 4:
        h_dim, w_dim = inp_shape[2], inp_shape[3]
        if isinstance(h_dim, int) and h_dim > 0 and isinstance(w_dim, int) and w_dim > 0:
            target_h, target_w = h_dim, w_dim

    img_in_bgr = (
        cv2.resize(img_work, (target_w, target_h), interpolation=cv2.INTER_AREA)
        if (target_h, target_w) != (orig_h, orig_w)
        else img_work
    )
    mask_in_bin = (
        cv2.resize(mask_work, (target_w, target_h), interpolation=cv2.INTER_NEAREST)
        if (target_h, target_w) != (orig_h, orig_w)
        else mask_work
    )

    rgb = cv2.cvtColor(img_in_bgr, cv2.COLOR_BGR2RGB).astype(np.float32) / 127.5 - 1.0
    img_tensor = np.ascontiguousarray(rgb.transpose(2, 0, 1))[None]  # (1, 3, H, W)
    # MAT-Konvention: 1 = gültiges Pixel, 0 = Lücke zum Auffüllen.
    mask_tensor = (1.0 - mask_in_bin.astype(np.float32))[None, None]  # (1, 1, H, W)
    if "float16" in str(inputs[0].type).lower():
        img_tensor = img_tensor.astype(np.float16)
    if len(inputs) > 1 and "float16" in str(inputs[1].type).lower():
        mask_tensor = mask_tensor.astype(np.float16)

    feeds = {inputs[0].name: img_tensor, inputs[1].name: mask_tensor}
    out = np.asarray(session.run(None, feeds)[0], dtype=np.float32)
    if out.ndim == 4 and out.shape[0] == 1:
        out = out[0]
    # Normalisierung auf [0, 1] (CHW), dann ggf. zurück auf (orig_h, orig_w).
    if out.size and float(np.nanmin(out)) < -0.1:
        out = (out + 1.0) * 0.5
    elif out.size and float(np.nanmax(out)) > 1.5:
        out = out / 255.0
    np.clip(out, 0.0, 1.0, out=out)
    if out.shape[1:] != (orig_h, orig_w):
        hwc = np.ascontiguousarray(out[:3].transpose(1, 2, 0))
        hwc = cv2.resize(hwc, (orig_w, orig_h), interpolation=cv2.INTER_CUBIC)
        out = np.ascontiguousarray(hwc.transpose(2, 0, 1))
    return out


def _run_mat_spandrel(
    model_file: Path,
    img_work: Any,
    mask_work: Any,
    use_device: str,
) -> tuple[Any, str]:
    """MAT-Safetensors-Inferenz via Spandrel + PyTorch (float16 auf CUDA, float32 auf CPU)."""
    import cv2
    import numpy as np
    import spandrel  # type: ignore  # noqa: PLC0415
    import spandrel_extra_arches  # type: ignore  # noqa: PLC0415
    import torch  # type: ignore  # noqa: PLC0415

    if use_device.startswith("cuda") and not torch.cuda.is_available():
        _log("[inpaint_worker] WARNUNG: CUDA nicht verfügbar – Fallback auf cpu.")
        use_device = "cpu"

    spandrel_extra_arches.install(ignore_duplicates=True)
    dev = torch.device(use_device)
    use_fp16 = dev.type == "cuda"

    cache_key = ("mat_spandrel", str(model_file), use_device, use_fp16)
    cached = _LAMA_MODEL_CACHE.get(cache_key)
    if cached is None:
        loader = spandrel.ModelLoader(device=dev)
        desc = loader.load_from_file(str(model_file))
        desc.eval()
        if use_fp16 and getattr(desc, "supports_half", False):
            desc.half()
            model_dtype = torch.float16
        else:
            desc.float()
            model_dtype = torch.float32
        cached = (desc, model_dtype)
        _LAMA_MODEL_CACHE[cache_key] = cached
    else:
        desc, model_dtype = cached

    rgb = cv2.cvtColor(img_work, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
    img_t = torch.from_numpy(
        np.ascontiguousarray(rgb.transpose(2, 0, 1))
    ).unsqueeze(0).to(device=dev, dtype=model_dtype)
    mask_t = torch.from_numpy(
        mask_work.astype(np.float32)
    ).unsqueeze(0).unsqueeze(0).to(device=dev, dtype=model_dtype)

    with torch.inference_mode():
        out = desc(img_t, mask_t)
    return out.detach().to(torch.float32).cpu().numpy(), use_device


def _run_lama_torchscript(
    model_file: Path,
    img_work: Any,
    mask_work: Any,
    use_device: str,
) -> tuple[Any, str]:
    """LaMa-TorchScript-Inferenz (float32, kein fp16-Autocast wegen FFT/FFC)."""
    import cv2
    import numpy as np
    import torch  # type: ignore  # noqa: PLC0415

    if use_device.startswith("cuda") and not torch.cuda.is_available():
        _log("[inpaint_worker] WARNUNG: CUDA nicht verfügbar – Fallback auf cpu.")
        use_device = "cpu"

    cache_key = ("ts", str(model_file), use_device)
    model = _LAMA_MODEL_CACHE.get(cache_key)
    if model is None:
        model = torch.jit.load(str(model_file), map_location=use_device).eval()
        _LAMA_MODEL_CACHE[cache_key] = model

    rgb = cv2.cvtColor(img_work, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
    img_t = torch.from_numpy(
        np.ascontiguousarray(rgb.transpose(2, 0, 1))
    ).unsqueeze(0).to(use_device)
    mask_t = torch.from_numpy(
        mask_work.astype(np.float32)
    ).unsqueeze(0).unsqueeze(0).to(use_device)
    with torch.inference_mode():
        out = model(img_t, mask_t)
    return out.detach().to(torch.float32).cpu().numpy(), use_device


def run_inpaint_job(
    input_path: str | Path,
    mask_path: str | Path,
    output_path: str | Path,
    model_path: Optional[str | Path] = None,
    device: Optional[str] = None,
    dilate: int = 8,
    feather: int = 4,
    max_side: int = 1536,
    backend: str = "auto",
) -> dict[str, Any]:
    """LaMa-Inpainting ausführen (auto: ONNX -> TorchScript -> OpenCV-Fallback).

    Bricht bei explizitem ``lama_onnx``/``lama_ts`` mit Exit-Code 2 ab, wenn
    Runtime oder Modell fehlen (kein automatischer Internet-Download).
    """
    import cv2
    import numpy as np

    backend = str(backend or "auto").lower().strip()
    if backend not in ("auto", "mat", "lama_onnx", "lama_ts", "opencv"):
        raise ValueError(
            f"Unbekanntes Backend '{backend}'. Erlaubt: auto, mat, lama_onnx, lama_ts, opencv."
        )

    input_path = Path(input_path)
    mask_path = Path(mask_path)
    output_path = Path(output_path)
    if not input_path.is_file():
        raise FileNotFoundError(f"Eingabebild nicht gefunden: {input_path}")
    if not mask_path.is_file():
        raise FileNotFoundError(f"Maskenbild nicht gefunden: {mask_path}")
    output_path.parent.mkdir(parents=True, exist_ok=True)

    dilate = max(0, int(dilate))
    feather = max(0, int(feather))
    max_side = max(0, int(max_side))

    use_device = _resolve_device(device)

    # Originalbild laden und auf BGR-3-Kanal normalisieren (RGB/RGBA/Grau).
    img = cv2.imread(str(input_path), cv2.IMREAD_UNCHANGED)
    if img is None:
        _log(f"[inpaint_worker] FEHLER: Eingabebild konnte nicht geladen werden: {input_path}")
        sys.exit(EXIT_ERROR)
    if img.ndim == 2:
        img = cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
    elif img.ndim == 3 and img.shape[2] == 4:
        img = cv2.cvtColor(img, cv2.COLOR_BGRA2BGR)
    elif img.ndim != 3 or img.shape[2] != 3:
        _log(f"[inpaint_worker] FEHLER: Unerwartetes Bildformat: {img.shape}")
        sys.exit(EXIT_ERROR)
    height, width = img.shape[:2]

    # Maske laden: Pixel > 127 = zum Auffüllen markiert. Bei abweichender
    # Größe per INTER_NEAREST auf die Originalgröße anpassen.
    mask = cv2.imread(str(mask_path), cv2.IMREAD_GRAYSCALE)
    if mask is None:
        _log(f"[inpaint_worker] FEHLER: Maskenbild konnte nicht geladen werden: {mask_path}")
        sys.exit(EXIT_ERROR)
    if mask.shape[:2] != (height, width):
        mask = cv2.resize(mask, (width, height), interpolation=cv2.INTER_NEAREST)
    mask_bin = (mask > 127).astype(np.uint8)

    # Optionale Dilation (elliptischer Kernel, Radius = dilate px -> Größe 2*dilate+1) gegen Objekt-Halos.
    if dilate > 0:
        k = 2 * dilate + 1
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
        mask_bin = cv2.dilate(mask_bin, kernel)

    inpainted_pixels = int(np.count_nonzero(mask_bin))

    # Leere Maske: Original unverändert durchreichen – ohne torch/Modell.
    if inpainted_pixels == 0:
        if input_path.resolve() != output_path.resolve():
            shutil.copyfile(input_path, output_path)
        result = {
            "backend_used": "lama",
            "device": use_device,
            "dtype": "float32",
            "width": width,
            "height": height,
            "work_width": width,
            "work_height": height,
            "dilate": dilate,
            "feather": feather,
            "inpainted_pixels": 0,
            "output": str(output_path),
        }
        print(json.dumps(result, ensure_ascii=False))
        return result

    # Backend + Modell auflösen (auto: ONNX -> TorchScript -> OpenCV-Fallback).
    lama_dir = _resolve_models_dir() / "lama"
    explicit_model = Path(model_path) if model_path else None
    backend_used = backend
    model_file: Optional[Path] = None

    if backend == "opencv":
        backend_used = "opencv"
        use_device = "cpu"
    elif backend == "mat":
        model_file = explicit_model if explicit_model else find_mat_model()
        if model_file is None or not model_file.is_file():
            _log(
                f"[inpaint_worker] FEHLER: Kein lokales MAT-Modell (.safetensors oder .onnx) unter "
                f"{_resolve_models_dir() / 'mat'} gefunden."
            )
            sys.exit(EXIT_BACKEND_MISSING)
        if model_file.suffix.lower() == ".safetensors":
            if not _spandrel_mat_runtime_available():
                _log("[inpaint_worker] FEHLER: torch + spandrel + spandrel-extra-arches fehlen für MAT-Safetensors.")
                sys.exit(EXIT_BACKEND_MISSING)
            backend_used = "mat_spandrel"
        else:
            if importlib.util.find_spec("onnxruntime") is None:
                _log("[inpaint_worker] FEHLER: onnxruntime fehlt für MAT-ONNX.")
                sys.exit(EXIT_BACKEND_MISSING)
            backend_used = "mat"
    elif backend == "lama_onnx":
        model_file = explicit_model if explicit_model else _find_lama_onnx(lama_dir)
        if model_file is None or not model_file.is_file():
            _log(f"[inpaint_worker] FEHLER: Kein lokales LaMa-ONNX-Modell unter {lama_dir} gefunden.")
            sys.exit(EXIT_BACKEND_MISSING)
        if importlib.util.find_spec("onnxruntime") is None:
            _log("[inpaint_worker] FEHLER: onnxruntime fehlt für LaMa-ONNX.")
            sys.exit(EXIT_BACKEND_MISSING)
    elif backend == "lama_ts":
        model_file = explicit_model if explicit_model else _find_lama_ts(lama_dir)
        if model_file is None or not model_file.is_file():
            _log(f"[inpaint_worker] FEHLER: Keine lokale big-lama TorchScript-Datei unter {lama_dir} gefunden.")
            sys.exit(EXIT_BACKEND_MISSING)
        if importlib.util.find_spec("torch") is None:
            _log("[inpaint_worker] FEHLER: torch fehlt für das LaMa-Modell.")
            sys.exit(EXIT_BACKEND_MISSING)
    else:  # auto
        onnx_cand = (
            explicit_model
            if (explicit_model and explicit_model.suffix.lower() == ".onnx")
            else _find_lama_onnx(lama_dir)
        )
        ts_cand = (
            explicit_model
            if (explicit_model and explicit_model.suffix.lower() != ".onnx")
            else _find_lama_ts(lama_dir)
        )
        if onnx_cand and onnx_cand.is_file() and importlib.util.find_spec("onnxruntime") is not None:
            backend_used = "lama_onnx"
            model_file = onnx_cand
        elif ts_cand and ts_cand.is_file() and importlib.util.find_spec("torch") is not None:
            backend_used = "lama_ts"
            model_file = ts_cand
        else:
            _log(
                f"[inpaint_worker] WARNUNG: Kein lokales LaMa-Modell/Runtime unter {lama_dir} – "
                "Fallback auf OpenCV (Telea)."
            )
            backend_used = "opencv"
            use_device = "cpu"

    # Inferenzgröße: proportional auf --max-side herunterskalieren (nie hoch).
    if max_side > 0:
        scale = min(1.0, max_side / float(max(height, width)))
    else:
        scale = 1.0
    work_height = max(1, int(round(height * scale)))
    work_width = max(1, int(round(width * scale)))

    img_work = img
    mask_work = mask_bin
    if (work_height, work_width) != (height, width):
        img_work = cv2.resize(img, (work_width, work_height), interpolation=cv2.INTER_AREA)
        mask_work = cv2.resize(mask_bin, (work_width, work_height), interpolation=cv2.INTER_NEAREST)

    if backend_used == "opencv":
        out_bgr = cv2.inpaint(img_work, (mask_work * 255).astype(np.uint8), 5, cv2.INPAINT_TELEA)
    else:
        # Auffüllen auf ein Vielfaches von 8 (rechts/unten) mit Randspiegelung.
        pad_bottom = (-work_height) % 8
        pad_right = (-work_width) % 8
        if pad_bottom or pad_right:
            img_work = cv2.copyMakeBorder(
                img_work, 0, pad_bottom, 0, pad_right, cv2.BORDER_REFLECT_101
            )
            mask_work = cv2.copyMakeBorder(
                mask_work, 0, pad_bottom, 0, pad_right, cv2.BORDER_REFLECT_101
            )

        try:
            with contextlib.redirect_stdout(sys.stderr):
                assert model_file is not None
                if backend_used == "mat_spandrel":
                    out_np, use_device = _run_mat_spandrel(
                        model_file, img_work, mask_work, use_device
                    )
                elif backend_used == "mat":
                    out_np = _run_mat_onnx(model_file, img_work, mask_work, use_device)
                elif backend_used == "lama_onnx":
                    out_np = _run_lama_onnx(model_file, img_work, mask_work, use_device)
                else:
                    out_np, use_device = _run_lama_torchscript(
                        model_file, img_work, mask_work, use_device
                    )
        except SystemExit:
            raise
        except Exception as exc:  # noqa: BLE001
            _log(f"[inpaint_worker] FEHLER: LaMa-Inferenz fehlgeschlagen: {exc}")
            sys.exit(EXIT_ERROR)

        # Padding wegschneiden, auf [0, 1] clippen, in uint8-BGR zurückwandeln.
        if out_np.ndim == 4 and out_np.shape[0] == 1:
            out_np = out_np[0]
        out_np = np.ascontiguousarray(out_np[:3, :work_height, :work_width].transpose(1, 2, 0))
        # ONNX-Exports liefern je nach Export [0..1] oder [0..255]
        if out_np.size and float(np.nanmax(out_np)) > 1.5:
            out_np = out_np / 255.0
        np.clip(out_np, 0.0, 1.0, out=out_np)
        out_u8 = np.round(out_np * 255.0).astype(np.uint8)
        out_bgr = cv2.cvtColor(out_u8, cv2.COLOR_RGB2BGR)

    # Falls für die Inferenz herunterskaliert wurde: auf Originalgröße hochskalieren.
    if out_bgr.shape[:2] != (height, width):
        out_bgr = cv2.resize(out_bgr, (width, height), interpolation=cv2.INTER_CUBIC)

    # Hochauflösendes Compositing: weiche Alpha-Maske aus der (dilatierten)
    # Maske in Originalgröße; unmaskierte Originalpixel bleiben unangetastet.
    alpha = mask_bin.astype(np.float32)
    if feather > 0:
        ksize = feather * 2 + 1
        alpha = cv2.GaussianBlur(alpha, (ksize, ksize), 0)
    alpha3 = alpha[:, :, None]
    final = img.astype(np.float32) * (1.0 - alpha3) + out_bgr.astype(np.float32) * alpha3
    final = np.clip(final, 0.0, 255.0).astype(np.uint8)

    cv2.imwrite(str(output_path), final)

    result = {
        "backend_used": backend_used,
        "device": use_device,
        "dtype": "uint8" if backend_used == "opencv" else "float32",
        "width": width,
        "height": height,
        "work_width": work_width,
        "work_height": work_height,
        "dilate": dilate,
        "feather": feather,
        "inpainted_pixels": inpainted_pixels,
        "output": str(output_path),
    }
    print(json.dumps(result, ensure_ascii=False))
    return result


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="app.workers.inpaint_worker",
        description="LaMa-Inpainting (big-lama TorchScript, float32, offline).",
    )
    parser.add_argument("--input", required=True, help="Original-/Arbeitsbild (RGB/RGBA/Graustufen).")
    parser.add_argument("--mask", required=True, help="Maskenbild (Pixel > 127 = auffüllen).")
    parser.add_argument("--output", required=True, help="Ausgabepfad: PNG/Bild in Originalgröße von --input.")
    parser.add_argument(
        "--model-path",
        default=None,
        help="Expliziter Pfad zu big-lama.pt (sonst Suche in models/lama/).",
    )
    parser.add_argument(
        "--device",
        default=None,
        help="Gerät (z. B. cuda:0 oder cpu). Default: cuda:0 falls verfügbar, sonst cpu.",
    )
    parser.add_argument(
        "--dilate",
        type=int,
        default=8,
        help="Elliptischer Kernel zur Maskenerweiterung gegen Objekt-Halos (0 = aus).",
    )
    parser.add_argument(
        "--feather",
        type=int,
        default=4,
        help="Weiche Gaussian-Alpha-Blende am Rand beim Compositing (0 = harte Kante).",
    )
    parser.add_argument(
        "--max-side",
        type=int,
        default=1536,
        help="Max. Seite nur für den LaMa-Inferenzschritt (proportional runterskalieren; 0 = Originalgröße).",
    )
    parser.add_argument(
        "--backend",
        default="auto",
        choices=["auto", "mat", "lama_onnx", "lama_ts", "opencv"],
        help="Backend-Wahl (Default: auto = LaMa ONNX -> TorchScript -> OpenCV; mat = MAT-ONNX).",
    )
    return parser


def main(argv: Optional[list[str]] = None) -> int:
    args = _build_parser().parse_args(argv)
    try:
        run_inpaint_job(
            input_path=args.input,
            mask_path=args.mask,
            output_path=args.output,
            model_path=args.model_path,
            device=args.device,
            dilate=args.dilate,
            feather=args.feather,
            max_side=args.max_side,
            backend=args.backend,
        )
    except FileNotFoundError as exc:
        _log(f"[inpaint_worker] FEHLER: {exc}")
        return EXIT_ERROR
    except SystemExit as exc:
        code = exc.code if isinstance(exc.code, int) else EXIT_ERROR
        return code
    except Exception as exc:  # noqa: BLE001
        _log(f"[inpaint_worker] FEHLER: {exc}")
        return EXIT_ERROR
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
