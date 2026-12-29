"""Tiefen-Schätzer (Depth Worker) für docu-motion.

Ausführbar sowohl als importierbares Modul (``run_depth_job(...)``) als auch
als eigenständiger Subprozess:

    .venv/bin/python -m app.workers.depth_worker \
        --input <bild> --output <depth_16bit.png> \
        --backend auto|dummy|da3 [--device <cuda:0|cpu>] [--model-path <pfad>] \
        [--invert]

Ausgabe-Konvention (passend zu ``web/app.js``): 16-Bit-Einzelkanal-PNG,
``np.uint16`` mit Wertebereich 0..65535, **hinten = dunkel (0), vorne = hell
(65535)**.

Keine externen Downloads: Bei fehlendem DA3-Modell/Runtime bricht ``da3`` mit
Exit-Code 2 ab; ``auto`` warnt auf stderr und fällt auf ``dummy`` zurück.
"""

from __future__ import annotations

import argparse
import contextlib
import json
import os
import sys
from pathlib import Path
from typing import Any, Optional

REPO_ROOT = Path(__file__).resolve().parent.parent.parent

# Exit-Codes
EXIT_OK = 0
EXIT_ERROR = 1
EXIT_BACKEND_MISSING = 2

# Prozess-lokaler Modell-Cache (aktiv im warm_worker-Modus; im subprocess-Modus mit Prozessende frei).
_DA3_MODEL_CACHE: dict[tuple[str, str, str], Any] = {}


def _log(msg: str) -> None:
    """Kurze Statusmeldung auf stderr (stdout bleibt für JSON reserviert)."""
    print(msg, file=sys.stderr)


def _resolve_dtype_name(device: str, profile_dtype: str) -> str:
    """dtype dynamisch aus dem Profil ableiten: float16 auf CUDA, float32 auf CPU.

    Kein festes bf16/fp8 – die Profil-Auflösung in ``app.hardware`` hat
    bfloat16/float8 bereits auf float16 zurückgestuft, sofern die GPU-Architektur
    dies nicht zulässt.
    """
    if device.startswith("cuda"):
        return "float16" if profile_dtype in ("float16", "bfloat16", "float8") else profile_dtype
    return "float32"


def _import_da3():
    """Lazy-Import von ``DepthAnything3`` (nur bei Bedarf, nicht auf Modulebene).

    Registriert vorab minimale Stubs für ``depth_anything_3.utils.export`` und
    ``depth_anything_3.utils.pose_align``, falls diese Module fehlen – so bleibt
    der Import von ``depth_anything_3.api`` auch dann möglich, wenn die
    zugehörigen Utils nicht vorinstalliert sind. Die Stubs werfen beim
    unerwarteten Aufruf eine ``RuntimeError`` (wir rufen ``export``/
    ``align_poses_umeyama`` bewusst nicht auf: ``export_dir=None`` bzw.
    ``extrinsics=None``).
    """
    import types

    for mod_name, attr_name in (
        ("depth_anything_3.utils.export", "export"),
        ("depth_anything_3.utils.pose_align", "align_poses_umeyama"),
    ):
        if mod_name not in sys.modules:
            stub = types.ModuleType(mod_name)

            def _make_stub(name: str):
                def _stub_fn(*_args, **_kwargs):
                    raise RuntimeError(
                        f"'{name}' wurde als leerer Stub registriert und darf nicht "
                        "aufgerufen werden (export_dir=None / extrinsics=None erwartet)."
                    )

                return _stub_fn

            setattr(stub, attr_name, _make_stub(attr_name))
            sys.modules.setdefault(mod_name, stub)

    from depth_anything_3.api import DepthAnything3  # noqa: PLC0415

    return DepthAnything3


def _find_da3_model(models_dir: Path) -> Optional[Path]:
    """Lokales DA3-Modell unter ``models/`` suchen (ohne Internet-Download).

    Erkennt sowohl einzelne Gewichtsdateien (``.onnx``/``.pt``/``.pth``/
    ``.safetensors``) als auch lokale Hugging-Face-Modellordner, die eine
    ``config.json`` und mindestens eine Gewichtsdatei enthalten. Ordner mit
    ``da3`` (case-insensitive) im Namen werden bevorzugt.
    """
    if not models_dir.is_dir():
        return None
    weight_suffixes = (".safetensors", ".bin", ".pt", ".pth")
    da3_dirs: list[Path] = []
    other_dirs: list[Path] = []
    da3_files: list[Path] = []
    other_files: list[Path] = []
    for path in sorted(models_dir.glob("**/*")):
        if path.is_dir():
            if not (path / "config.json").is_file():
                continue
            if not any(path.glob(f"*{suffix}") for suffix in weight_suffixes):
                continue
            (da3_dirs if "da3" in path.name.lower() else other_dirs).append(path)
        elif path.is_file() and path.suffix.lower() in (".onnx", ".pt", ".pth", ".safetensors"):
            (da3_files if "da3" in path.name.lower() else other_files).append(path)
    for group in (da3_dirs, other_dirs, da3_files, other_files):
        if group:
            return group[0]
    return None


def _da3_available(models_dir: Path) -> tuple[bool, str, Optional[Path]]:
    """Prüft, ob DA3 lokal lauffähig wäre.

    Gibt ``(verfügbar, Begründung/Runtime, Modellpfad)`` zurück. Der Runtime-Check
    folgt dem gefundenen Modelltyp: Ordner bzw. PyTorch-Gewichte brauchen ``torch``
    + DA3-Paket, ``.onnx`` braucht ``onnxruntime``.
    """
    model_path = _find_da3_model(models_dir)
    if model_path is None:
        return False, f"Keine lokale DA3-Modelldatei unter {models_dir} gefunden.", None

    runtime: Optional[str] = None
    if model_path.is_dir() or model_path.suffix.lower() in (".safetensors", ".pt", ".pth"):
        try:
            import torch  # type: ignore  # noqa: F401
            _import_da3()
            runtime = "torch"
        except ImportError as exc:
            _log(f"[depth_worker] torch/DA3-Import fehlgeschlagen: {exc}")
    elif model_path.suffix.lower() == ".onnx":
        try:
            import onnxruntime  # type: ignore  # noqa: F401
            runtime = "onnxruntime"
        except ImportError:
            pass
    if runtime is None:
        return False, f"Benötigter Runtime fehlt für {model_path}.", model_path

    _log(f"[depth_worker] DA3-Backend verfügbar (Runtime: {runtime}, Modell: {model_path}).")
    return True, runtime, model_path


def _run_da3(
    input_path: Path,
    output_path: Path,
    device: str,
    model_path: Optional[Path],
    dtype_name: str,
    invert: bool,
    process_res: int = 504,
) -> tuple[int, int]:
    """Lokales DA3MONO-LARGE ausführen (ONNX oder DA3-API/PyTorch).

    Bricht mit Exit-Code 2 ab, wenn Runtime oder Modell fehlen (kein
    automatischer Internet-Download). PyTorch-Wege laufen über
    ``DepthAnything3.from_pretrained(..., local_files_only=True)``;
    stdout bleibt strikt der einzelnen JSON-Zeile vorbehalten.
    """
    if model_path is None:
        _log("[depth_worker] FEHLER: Keine lokale DA3-Modelldatei angegeben oder gefunden.")
        _log("[depth_worker] Bitte DA3MONO-LARGE-Checkpoint (ONNX/PT) oder Modellordner unter models/ ablegen.")
        sys.exit(EXIT_BACKEND_MISSING)

    if not model_path.exists():
        _log(f"[depth_worker] FEHLER: Modelldatei/Ordner existiert nicht: {model_path}")
        sys.exit(EXIT_BACKEND_MISSING)

    import cv2
    import numpy as np

    img = cv2.imread(str(input_path), cv2.IMREAD_COLOR)
    if img is None:
        _log(f"[depth_worker] FEHLER: Eingabebild konnte nicht geladen werden: {input_path}")
        sys.exit(EXIT_ERROR)
    h, w = img.shape[:2]

    # Vorverarbeitung: RGB -> normalisiertes float-Array (H, W, 3)
    rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
    arr = rgb.astype(np.float32) / 255.0

    depth: Optional[np.ndarray] = None
    suffix = model_path.suffix.lower()

    if suffix == ".onnx":
        try:
            import onnxruntime as ort
        except ImportError:
            _log("[depth_worker] FEHLER: onnxruntime fehlt für ONNX-Modell.")
            sys.exit(EXIT_BACKEND_MISSING)
        providers = (
            ["CUDAExecutionProvider", "CPUExecutionProvider"]
            if device.startswith("cuda")
            else ["CPUExecutionProvider"]
        )
        try:
            cache_key = ("onnx", str(model_path), device)
            session = _DA3_MODEL_CACHE.get(cache_key)
            if session is None:
                session = ort.InferenceSession(str(model_path), providers=providers)
                _DA3_MODEL_CACHE[cache_key] = session
        except Exception as exc:  # noqa: BLE001
            _log(f"[depth_worker] FEHLER: ONNX-Session konnte nicht erstellt werden: {exc}")
            sys.exit(EXIT_ERROR)
        inp = session.get_inputs()[0]
        # Erwartet (N,C,H,W); dtype je nach Modell float16/float32
        want_fp16 = dtype_name == "float16"
        x = arr.transpose(2, 0, 1)[None]
        x = x.astype(np.float16 if want_fp16 else np.float32)
        feeds = {inp.name: x}
        try:
            out = session.run(None, feeds)[0]
        except Exception as exc:  # noqa: BLE001
            _log(f"[depth_worker] FEHLER: ONNX-Inferenz fehlgeschlagen: {exc}")
            sys.exit(EXIT_ERROR)
        depth = np.squeeze(out).astype(np.float32)
    elif suffix in (".pt", ".pth", ".safetensors") or model_path.is_dir():
        # Echte DA3-Inferenz über das offizielle API (offline, ohne Export).
        # Ladeverzeichnis bestimmen: Ordner selbst oder weight-Datei mit
        # benachbarter config.json.
        if model_path.is_dir():
            load_dir = model_path
        elif (model_path.parent / "config.json").is_file():
            load_dir = model_path.parent
        else:
            _log(
                "[depth_worker] FEHLER: Gewichtsdatei ohne benachbarte config.json kann nicht "
                f"als DA3-Modellordner geladen werden: {model_path}"
            )
            sys.exit(EXIT_BACKEND_MISSING)
        if not (load_dir / "config.json").is_file():
            _log(f"[depth_worker] FEHLER: Modellordner ohne config.json: {load_dir}")
            sys.exit(EXIT_BACKEND_MISSING)

        try:
            import torch  # type: ignore
        except ImportError:
            _log("[depth_worker] FEHLER: torch fehlt für DA3-Modell.")
            sys.exit(EXIT_BACKEND_MISSING)

        torch_device = torch.device(device if device.startswith("cuda") else "cpu")
        try:
            # stdout strikt für die JSON-Zeile reservieren: DA3/torch-Ausgaben
            # (Progress, Warnungen) laufen über stderr.
            with contextlib.redirect_stdout(sys.stderr):
                cache_key = ("torch", str(load_dir), str(torch_device))
                model = _DA3_MODEL_CACHE.get(cache_key)
                if model is None:
                    DepthAnything3 = _import_da3()
                    model = DepthAnything3.from_pretrained(
                        str(load_dir), local_files_only=True
                    )
                    model = model.to(torch_device).eval()
                    _DA3_MODEL_CACHE[cache_key] = model
                with torch.inference_mode():
                    if torch_device.type == "cuda" and dtype_name == "float16":
                        # Kein bf16 auf sm_75 (Turing): nur float16-Autocast.
                        with torch.amp.autocast("cuda", dtype=torch.float16):
                            prediction = model.inference(
                                image=[str(input_path)],
                                process_res=process_res,
                                export_dir=None,
                                export_format="",
                            )
                    else:
                        prediction = model.inference(
                            image=[str(input_path)],
                            process_res=process_res,
                            export_dir=None,
                            export_format="",
                        )
        except SystemExit:
            raise
        except Exception as exc:  # noqa: BLE001
            _log(f"[depth_worker] FEHLER: DA3-Inferenz fehlgeschlagen: {exc}")
            sys.exit(EXIT_ERROR)

        # prediction.depth: (N, H, W) – bei Mono-Modellen können
        # conf/extrinsics/intrinsics None sein, daher nicht anfassen.
        raw_depth = prediction.depth
        if isinstance(raw_depth, torch.Tensor):
            depth = raw_depth[0].detach().to(torch.float32).cpu().numpy()
        else:
            depth = np.asarray(raw_depth[0], dtype=np.float32)
    else:
        _log(f"[depth_worker] FEHLER: Unbekanntes Modellformat '{suffix}': {model_path}")
        sys.exit(EXIT_BACKEND_MISSING)

    if depth is None:
        _log("[depth_worker] FEHLER: Leere Tiefenkarte vom Modell erhalten.")
        sys.exit(EXIT_ERROR)

    depth = np.asarray(depth, dtype=np.float32)
    if depth.shape != (h, w):
        depth = cv2.resize(depth, (w, h), interpolation=cv2.INTER_LINEAR)

    # Normalisierung auf 0..65535, Konvention: hinten=dunkel(0), vorne=hell(65535).
    # NaN/Inf absichern: dmin/dmax nur aus finiten Werten; nicht-finite Pixel -> dmin.
    finite = np.isfinite(depth)
    if not finite.any():
        _log("[depth_worker] FEHLER: Tiefenkarte enthält ausschließlich NaN/Inf.")
        sys.exit(EXIT_ERROR)
    dmin = float(depth[finite].min())
    dmax = float(depth[finite].max())
    if dmax > dmin:
        norm = (depth - dmin) / (dmax - dmin)
    else:
        norm = np.zeros_like(depth)
    # DA3MONO liefert rohe Tiefen-/Disparity-Werte mit umgekehrter Polarität
    # (groß = weit weg). 1.0 - norm dreht die Karte, damit der Default ohne
    # --invert der Konvention entspricht: hinten = 0 (dunkel), vorne = 65535 (hell).
    norm = 1.0 - norm
    norm[~finite] = 0.0
    out16 = (norm * 65535.0).astype(np.uint16)
    if invert:
        out16 = 65535 - out16

    cv2.imwrite(str(output_path), out16)
    return h, w


def _run_dummy(
    input_path: Path,
    output_path: Path,
    invert: bool,
) -> tuple[int, int]:
    """Deterministischer, glatter Tiefenverlauf aus Luminanz + vertikalem Gradient.

    Bewusst ohne KI-Bibliotheken (außer numpy/cv2), damit die Pipeline offline
    und ohne VRAM-Konflikt testbar ist.
    """
    import cv2
    import numpy as np

    img = cv2.imread(str(input_path), cv2.IMREAD_GRAYSCALE)
    if img is None:
        _log(f"[depth_worker] FEHLER: Eingabebild konnte nicht geladen werden: {input_path}")
        sys.exit(EXIT_ERROR)
    h, w = img.shape[:2]

    # Luminanz (0..1) als Basis, vertikaler Gradient (oben=0, unten=1) als Glätte
    lum = img.astype(np.float32) / 255.0
    vertical = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
    depth = 0.6 * lum + 0.4 * vertical

    # Sanfter Glättungs-Übergang (deterministisch)
    depth = cv2.GaussianBlur(depth, (0, 0), sigmaX=max(1.0, w / 64.0), sigmaY=max(1.0, h / 64.0))

    dmin, dmax = float(depth.min()), float(depth.max())
    if dmax > dmin:
        norm = (depth - dmin) / (dmax - dmin)
    else:
        norm = np.zeros_like(depth)
    out16 = (norm * 65535.0).astype(np.uint16)
    if invert:
        out16 = 65535 - out16

    cv2.imwrite(str(output_path), out16)
    return h, w


def run_depth_job(
    input_path: str | Path,
    output_path: str | Path,
    backend: str = "auto",
    device: Optional[str] = None,
    model_path: Optional[str | Path] = None,
    invert: bool = False,
    process_res: Optional[int] = None,
) -> dict[str, Any]:
    """Tiefen-Schätzung ausführen. Gibt ein Ergebnis-Dictionary zurück.

    Backend-Werte: ``auto``, ``dummy``, ``da3``.
    """
    from app.hardware import resolve_profile

    profile = resolve_profile()

    if profile.hf_offline:
        os.environ.setdefault("HF_HUB_OFFLINE", "1")

    input_path = Path(input_path)
    output_path = Path(output_path)
    if not input_path.is_file():
        raise FileNotFoundError(f"Eingabebild nicht gefunden: {input_path}")
    output_path.parent.mkdir(parents=True, exist_ok=True)

    # Default-Device und Inferenz-Auflösung aus dem Profil; CLI-Parameter überschreiben sie.
    use_device = device if device else profile.interactive_device
    dtype_name = _resolve_dtype_name(use_device, profile.dtype)
    effective_process_res = (
        max(224, int(process_res))
        if process_res is not None
        else max(224, int(getattr(profile, "depth_process_res", 504)))
    )

    models_dir = Path(profile.models_dir)
    if not models_dir.is_absolute():
        models_dir = REPO_ROOT / models_dir
    explicit_model = Path(model_path) if model_path else None

    backend = backend.lower().strip()
    if backend not in ("auto", "dummy", "da3"):
        raise ValueError(f"Unbekanntes Backend '{backend}'. Erlaubt: auto, dummy, da3.")

    backend_used = backend
    height = width = 0

    if backend == "da3":
        # Explizites --model-path hat Vorrang; sonst lokal suchen statt sofort
        # mit Exit-Code 2 abzubrechen.
        model = explicit_model if explicit_model is not None else _find_da3_model(models_dir)
        height, width = _run_da3(
            input_path,
            output_path,
            use_device,
            model,
            dtype_name,
            invert,
            process_res=effective_process_res,
        )
    elif backend == "dummy":
        height, width = _run_dummy(input_path, output_path, invert)
    else:  # auto
        available, reason, found_model = _da3_available(models_dir)
        if available:
            backend_used = "da3"
            model = explicit_model if explicit_model is not None else found_model
            height, width = _run_da3(
                input_path,
                output_path,
                use_device,
                model,
                dtype_name,
                invert,
                process_res=effective_process_res,
            )
        else:
            _log(f"[depth_worker] WARNUNG: DA3 nicht verfügbar ({reason}) – Fallback auf 'dummy'.")
            backend_used = "dummy"
            height, width = _run_dummy(input_path, output_path, invert)

    result = {
        "backend_used": backend_used,
        "device": use_device,
        "dtype": dtype_name,
        "process_res": effective_process_res,
        "width": width,
        "height": height,
        "output": str(output_path),
    }
    print(json.dumps(result, ensure_ascii=False))
    return result


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="app.workers.depth_worker",
        description="Tiefen-Schätzung (16-Bit-PNG, hinten=dunkel, vorne=hell).",
    )
    parser.add_argument("--input", required=True, help="Eingabebild (Pfad).")
    parser.add_argument("--output", required=True, help="Ausgabe: 16-Bit-Einzelkanal-PNG.")
    parser.add_argument(
        "--backend",
        default="auto",
        choices=["auto", "dummy", "da3"],
        help="Backend-Wahl (Default: auto).",
    )
    parser.add_argument(
        "--device",
        default=None,
        help="Gerät (z. B. cuda:0 oder cpu). Default: profile.interactive_device.",
    )
    parser.add_argument(
        "--model-path",
        default=None,
        help="Expliziter Pfad zum DA3-Modell (ONNX/PT).",
    )
    parser.add_argument(
        "--invert",
        action="store_true",
        help="Tiefenkarte umkehren (vorne=dunkel, hinten=hell).",
    )
    parser.add_argument(
        "--process-res",
        type=int,
        default=None,
        help="Interne DA3-Inferenzauflösung (Default: profile.depth_process_res, z. B. 504 oder 756).",
    )
    return parser


def main(argv: Optional[list[str]] = None) -> int:
    args = _build_parser().parse_args(argv)
    try:
        run_depth_job(
            input_path=args.input,
            output_path=args.output,
            backend=args.backend,
            device=args.device,
            model_path=args.model_path,
            invert=args.invert,
            process_res=args.process_res,
        )
    except FileNotFoundError as exc:
        _log(f"[depth_worker] FEHLER: {exc}")
        return EXIT_ERROR
    except SystemExit as exc:
        code = exc.code if isinstance(exc.code, int) else EXIT_ERROR
        return code
    except Exception as exc:  # noqa: BLE001
        _log(f"[depth_worker] FEHLER: {exc}")
        return EXIT_ERROR
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
