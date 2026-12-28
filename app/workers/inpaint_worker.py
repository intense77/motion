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


def _find_lama_model() -> Optional[Path]:
    """Lokales big-lama TorchScript-Modell suchen (ohne Internet-Download).

    Präferenz: ``models/lama/big-lama.pt``, sonst die erste ``*.pt``-Datei
    in ``models/lama/``.
    """
    lama_dir = REPO_ROOT / "models" / "lama"
    preferred = lama_dir / "big-lama.pt"
    if preferred.is_file():
        return preferred
    if lama_dir.is_dir():
        candidates = sorted(lama_dir.glob("*.pt"))
        if candidates:
            return candidates[0]
    return None


def run_inpaint_job(
    input_path: str | Path,
    mask_path: str | Path,
    output_path: str | Path,
    model_path: Optional[str | Path] = None,
    device: Optional[str] = None,
    dilate: int = 8,
    feather: int = 4,
    max_side: int = 1536,
) -> dict[str, Any]:
    """LaMa-Inpainting ausführen. Gibt ein Ergebnis-Dictionary zurück.

    Bricht mit Exit-Code 2 ab, wenn torch oder die ``.pt``-Datei fehlen (kein
    automatischer Internet-Download). stdout bleibt der einzelnen JSON-Zeile
    vorbehalten.
    """
    import cv2
    import numpy as np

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

    # Modellprüfung: fehlende .pt-Datei oder torch -> Exit-Code 2.
    model_file = Path(model_path) if model_path else _find_lama_model()
    if model_file is None or not model_file.is_file():
        _log("[inpaint_worker] FEHLER: Keine lokale big-lama TorchScript-Datei gefunden.")
        _log("[inpaint_worker] Bitte models/lama/big-lama.pt ablegen oder --model-path setzen.")
        sys.exit(EXIT_BACKEND_MISSING)

    try:
        import torch  # type: ignore  # noqa: PLC0415
    except ImportError:
        _log("[inpaint_worker] FEHLER: torch fehlt für das LaMa-Modell.")
        sys.exit(EXIT_BACKEND_MISSING)

    if use_device.startswith("cuda") and not torch.cuda.is_available():
        _log("[inpaint_worker] WARNUNG: CUDA nicht verfügbar – Fallback auf cpu.")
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

    # Auffüllen auf ein Vielfaches von 8 (rechts/unten) mit Randspiegelung.
    pad_bottom = (-work_height) % 8
    pad_right = (-work_width) % 8
    if pad_bottom or pad_right:
        img_work = cv2.copyMakeBorder(img_work, 0, pad_bottom, 0, pad_right, cv2.BORDER_REFLECT_101)
        mask_work = cv2.copyMakeBorder(mask_work, 0, pad_bottom, 0, pad_right, cv2.BORDER_REFLECT_101)

    # Alles, was torch-Ausgaben produzieren kann (Import, Laden, Inferenz),
    # läuft mit umgeleitetem stdout – stdout bleibt der JSON-Zeile vorbehalten.
    try:
        with contextlib.redirect_stdout(sys.stderr):
            model = torch.jit.load(str(model_file), map_location=use_device).eval()
            rgb = cv2.cvtColor(img_work, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
            img_t = torch.from_numpy(
                np.ascontiguousarray(rgb.transpose(2, 0, 1))
            ).unsqueeze(0).to(use_device)  # (1, 3, H, W), float32, [0, 1]
            mask_t = torch.from_numpy(
                mask_work.astype(np.float32)
            ).unsqueeze(0).unsqueeze(0).to(use_device)  # (1, 1, H, W), binär
            with torch.inference_mode():
                out = model(img_t, mask_t)
            out_np = out.detach().to(torch.float32).cpu().numpy()
    except SystemExit:
        raise
    except Exception as exc:  # noqa: BLE001
        _log(f"[inpaint_worker] FEHLER: LaMa-Inferenz fehlgeschlagen: {exc}")
        sys.exit(EXIT_ERROR)

    # Padding wegschneiden, auf [0, 1] clippen, in uint8-BGR zurückwandeln.
    if out_np.ndim == 4 and out_np.shape[0] == 1:
        out_np = out_np[0]
    out_np = np.ascontiguousarray(out_np[:3, :work_height, :work_width].transpose(1, 2, 0))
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
        "backend_used": "lama",
        "device": use_device,
        "dtype": "float32",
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
