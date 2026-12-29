"""SAM-2.1-Segmentierungs-Worker für docu-motion.

Ausführbar sowohl als importierbares Modul (``run_sam_job(...)``) als auch
als eigenständiger Subprozess:

    .venv/bin/python -m app.workers.sam_worker \
        --input <bild> --output <maske_8bit.png> \
        [--points '[[x, y, 1], ...]'] [--box 'x1,y1,x2,y2'] \
        [--model-path <ckpt>] [--config <hydra-config>] [--device cuda:0|cpu] \
        [--multimask] [--candidates-dir <ordner>] [--feather <px>] \
        [--min-speckle-ratio <0..1>] [--min-hole-ratio <0..1>] [--close-px <px>]

Ausgabe-Konvention (passend zu ``web/app.js`` und LaMa-Inpainting):
8-Bit-Einzelkanal-PNG, ``0`` = Hintergrund, ``255`` = Motiv. Standard ist
eine harte binäre Maske; ``--feather > 0`` erzeugt eine optionale
Gaussian-Alpha-Blende am Rand.

Keine externen Downloads: Fehlt ``sam2``/``torch`` oder der Checkpoint,
bricht der Worker mit Exit-Code 2 (``EXIT_BACKEND_MISSING``) ab. ``stdout``
bleibt strikt der einzelnen JSON-Zeile vorbehalten.
"""

from __future__ import annotations

import argparse
import contextlib
import json
import math
import os
import sys
from pathlib import Path
from typing import Any, Optional

REPO_ROOT = Path(__file__).resolve().parent.parent.parent

# Exit-Codes (konsistent zu app/workers/depth_worker.py)
EXIT_OK = 0
EXIT_ERROR = 1
EXIT_BACKEND_MISSING = 2

# Präferenzreihenfolge bei automatischer Modellsuche in models/sam2.1/
_MODEL_PREFERENCE = ("base_plus", "large", "small", "tiny")

# Checkpoint-Variante -> Hydra-Config-Name (relativ zum Config-Verzeichnis des
# sam2-Pakets). ``sam2/__init__.py`` registriert per ``initialize_config_module``
# das Config-Modul "sam2", daher löst ``compose(config_name=...)`` diese
# Pfadangaben direkt auf (verifiziert).
_CONFIG_BY_VARIANT = {
    "tiny": "configs/sam2.1/sam2.1_hiera_t.yaml",
    "small": "configs/sam2.1/sam2.1_hiera_s.yaml",
    "base_plus": "configs/sam2.1/sam2.1_hiera_b+.yaml",
    "b+": "configs/sam2.1/sam2.1_hiera_b+.yaml",
    "large": "configs/sam2.1/sam2.1_hiera_l.yaml",
}

# Prozess-lokaler Modell- & Embedding-Cache (aktiv im warm_worker-Modus; im subprocess-Modus mit Prozessende frei).
_SAM_PREDICTOR_CACHE: dict[tuple[str, str, str], Any] = {}
_SAM_IMAGE_STATE: dict[tuple[str, str, str], tuple[str, int, int]] = {}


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


def _variant_from_name(name: str) -> Optional[str]:
    """Variante (tiny/small/base_plus/b+/large) aus einem Dateinamen ableiten."""
    low = name.lower()
    for variant in ("base_plus", "b+", "large", "small", "tiny"):
        if variant in low:
            return variant
    return None


def _resolve_variant_preference() -> tuple[str, ...]:
    """SAM-Varianten-Präferenz aus app.hardware auflösen (Fallback: _MODEL_PREFERENCE)."""
    try:
        from app.hardware import resolve_profile

        raw = getattr(resolve_profile(), "sam_variant_preference", None) or ()
        ordered: list[str] = []
        for item in raw:
            norm = "base_plus" if str(item).strip().lower() == "b+" else str(item).strip().lower()
            if norm in _MODEL_PREFERENCE and norm not in ordered:
                ordered.append(norm)
        for fallback in _MODEL_PREFERENCE:
            if fallback not in ordered:
                ordered.append(fallback)
        return tuple(ordered)
    except Exception:  # noqa: BLE001
        return _MODEL_PREFERENCE


def _find_sam_model(
    models_dir: Path,
    preference: Optional[tuple[str, ...] | list[str]] = None,
) -> Optional[Path]:
    """Lokales SAM-2.1-Checkpoint unter ``models/sam2.1/`` suchen (offline).

    Nutzt die übergebene Präferenzreihenfolge (Default: ``_MODEL_PREFERENCE``).
    """
    if not models_dir.is_dir():
        return None
    order: list[str] = []
    for item in (preference or _MODEL_PREFERENCE):
        norm = "base_plus" if str(item).strip().lower() == "b+" else str(item).strip().lower()
        if norm in _MODEL_PREFERENCE and norm not in order:
            order.append(norm)
    for fallback in _MODEL_PREFERENCE:
        if fallback not in order:
            order.append(fallback)

    found: dict[str, list[Path]] = {v: [] for v in _MODEL_PREFERENCE}
    for path in sorted(models_dir.glob("**/*")):
        if not path.is_file():
            continue
        if path.suffix.lower() not in (".pt", ".pth", ".ckpt"):
            continue
        variant = _variant_from_name(path.name)
        if variant == "b+":
            variant = "base_plus"
        if variant in found:
            found[variant].append(path)
    for variant in order:
        if found[variant]:
            return found[variant][0]
    return None


def _parse_points(raw: str) -> tuple[list[list[float]], list[int]]:
    """``--points`` parsen: JSON-String ``[[x, y, label], ...]``.

    ``label``: 1 = positiv (Motiv), 0 = negativ (Hintergrund). Koordinaten
    werden hier noch NICHT geclippt (dafür werden die Bildmaße gebraucht).
    """
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise ValueError(f"--points ist kein gültiges JSON: {exc}") from exc
    if not isinstance(data, list) or not data:
        raise ValueError("--points erwartet eine nicht-leere Liste [[x, y, label], ...].")
    coords: list[list[float]] = []
    labels: list[int] = []
    for item in data:
        if not isinstance(item, (list, tuple)) or len(item) != 3:
            raise ValueError(f"--points: ungültiger Eintrag {item!r} (erwartet [x, y, label]).")
        try:
            coords.append([float(item[0]), float(item[1])])
        except (TypeError, ValueError) as exc:
            raise ValueError(f"--points: Koordinaten müssen numerisch sein: {item!r}") from exc
        try:
            label = int(item[2])
        except (TypeError, ValueError) as exc:
            raise ValueError(f"--points: label muss ganzzahlig sein (0/1): {item!r}") from exc
        if label not in (0, 1):
            raise ValueError(f"--points: label muss 0 (negativ) oder 1 (positiv) sein, nicht {item[2]!r}.")
        labels.append(label)
    return coords, labels


def _parse_box(raw: str) -> list[float]:
    """``--box`` parsen: JSON ``[x1, y1, x2, y2]`` oder kommagetrennt."""
    box: Optional[list[float]] = None
    try:
        data = json.loads(raw)
        if isinstance(data, (list, tuple)) and len(data) == 4:
            box = [float(v) for v in data]
    except (json.JSONDecodeError, TypeError, ValueError):
        box = None
    if box is None:
        parts = [p.strip() for p in raw.split(",") if p.strip()]
        if len(parts) != 4:
            raise ValueError("--box erwartet [x1, y1, x2, y2] (als JSON oder kommagetrennt).")
        try:
            box = [float(p) for p in parts]
        except ValueError as exc:
            raise ValueError(f"--box: Koordinaten müssen numerisch sein: {raw!r}") from exc
    if not all(math.isfinite(v) for v in box):
        raise ValueError(f"--box: Koordinaten müssen endlich sein: {raw!r}")
    return box


def _clip_box(box: list[float], width: int, height: int) -> list[float]:
    """Box auf [0, width-1] / [0, height-1] clippen und x1<x2 / y1<y2 prüfen."""
    x1, y1, x2, y2 = box
    x1 = min(max(x1, 0.0), float(width - 1))
    x2 = min(max(x2, 0.0), float(width - 1))
    y1 = min(max(y1, 0.0), float(height - 1))
    y2 = min(max(y2, 0.0), float(height - 1))
    if not (x1 < x2 and y1 < y2):
        raise ValueError(
            f"--box ungültig: nach dem Clipping gilt nicht x1<x2 und y1<y2 "
            f"(x1={x1}, y1={y1}, x2={x2}, y2={y2}; Bild {width}x{height})."
        )
    return [x1, y1, x2, y2]


def _clean_binary_mask(
    mask_u8: Any,
    *,
    min_speckle_ratio: float = 0.0003,
    min_hole_ratio: float = 0.003,
    close_px: int = 5,
) -> Any:
    """Bereinigt eine 8-Bit-Binärmaske (0/255): Sprenkel -> innere Löcher -> Closing.

    Lazy-Imports halten ``--help`` frei von cv2/numpy. Jeder Schritt lässt sich
    einzeln mit ``0`` deaktivieren.
    """
    import cv2
    import numpy as np

    binary = (np.asarray(mask_u8) > 127).astype(np.uint8) * 255
    total = binary.size
    if total == 0 or not np.any(binary):
        return binary

    # 1. Isolierte weiße Sprenkel entfernen (Maske niemals komplett leeren).
    min_speckle_px = int(round(total * min_speckle_ratio)) if min_speckle_ratio > 0 else 0
    if min_speckle_px > 0:
        num, labels, stats, _ = cv2.connectedComponentsWithStats(binary, connectivity=8)
        if num > 1:
            keep = np.zeros(num, dtype=np.uint8)
            for lbl in range(1, num):
                if stats[lbl, cv2.CC_STAT_AREA] >= min_speckle_px:
                    keep[lbl] = 255
            if np.any(keep):
                binary = keep[labels]

    # 2. Geschlossene innere Löcher bis min_hole_px füllen (Rand-Hintergrund bleibt offen).
    min_hole_px = int(round(total * min_hole_ratio)) if min_hole_ratio > 0 else 0
    if min_hole_px > 0:
        inv = 255 - binary
        num, labels, stats, _ = cv2.connectedComponentsWithStats(inv, connectivity=8)
        if num > 1:
            border = np.concatenate([labels[0, :], labels[-1, :], labels[:, 0], labels[:, -1]])
            border_labels = set(np.unique(border).tolist())
            fill = np.zeros(num, dtype=bool)
            for lbl in range(1, num):
                if lbl not in border_labels and stats[lbl, cv2.CC_STAT_AREA] <= min_hole_px:
                    fill[lbl] = True
            binary[fill[labels]] = 255

    # 3. Dezentes Schließen kleiner Kerben und Kantenrisse.
    if close_px > 0:
        k = close_px if close_px % 2 == 1 else close_px + 1
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
        binary = cv2.morphologyEx(binary, cv2.MORPH_CLOSE, kernel)

    return binary


def _guided_refine_mask(
    mask_u8: Any,
    rgb_u8: Any,
    radius: int = 5,
    eps: float = 5e-4,
) -> Any:
    """Kanten-geführte Maskenverfeinerung (RGB-Guided Filter + Konturglättung).

    Glättet zuerst die groben 256×256-Treppenstufen des SAM-Decoders per
    Gaussian-Vorfilter und zieht die Maskenkante anschließend innerhalb eines
    schmalen Randbands über alle RGB-Kanäle (varianzgewichtet) an echte Farb-
    und Helligkeitskanten heran (0 MB VRAM).
    """
    import cv2
    import numpy as np

    if radius <= 0:
        return mask_u8
    binary = (np.asarray(mask_u8) > 127).astype(np.uint8) * 255
    if not np.any(binary) or np.all(binary == 255):
        return binary

    p_raw = binary.astype(np.float32) / 255.0
    p = cv2.GaussianBlur(p_raw, (0, 0), sigmaX=1.5)
    ksize = (2 * radius + 1, 2 * radius + 1)

    rgb_f = np.asarray(rgb_u8, dtype=np.float32) / 255.0
    if rgb_f.ndim == 2:
        channels = [rgb_f]
    else:
        channels = [rgb_f[:, :, c] for c in range(min(3, rgb_f.shape[2]))]

    mean_p = cv2.boxFilter(p, cv2.CV_32F, ksize)
    q_num = np.zeros_like(p, dtype=np.float32)
    q_den = np.zeros_like(p, dtype=np.float32)
    for guide in channels:
        mean_i = cv2.boxFilter(guide, cv2.CV_32F, ksize)
        corr_i = cv2.boxFilter(guide * guide, cv2.CV_32F, ksize)
        corr_ip = cv2.boxFilter(guide * p, cv2.CV_32F, ksize)
        var_i = np.maximum(corr_i - mean_i * mean_i, 0.0)
        cov_ip = corr_ip - mean_i * mean_p
        a = cov_ip / (var_i + eps)
        b = mean_p - a * mean_i
        mean_a = cv2.boxFilter(a, cv2.CV_32F, ksize)
        mean_b = cv2.boxFilter(b, cv2.CV_32F, ksize)
        q_c = np.clip(mean_a * guide + mean_b, 0.0, 1.0)
        w_c = var_i + 1e-4
        q_num += q_c * w_c
        q_den += w_c

    q = np.clip(q_num / np.maximum(q_den, 1e-6), 0.0, 1.0)

    # Nur im schmalen Kantenband anwenden -> Inneres bleibt 255, Außen bleibt 0.
    bk = 2 * (radius + 1) + 1
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (bk, bk))
    band = cv2.dilate(binary, kernel) - cv2.erode(binary, kernel)
    refined = np.where(band > 0, np.round(q * 255.0), binary).astype(np.uint8)
    return refined


def run_sam_job(
    input_path: str | Path,
    output_path: str | Path,
    model_path: Optional[str | Path] = None,
    config: Optional[str] = None,
    device: Optional[str] = None,
    points: Optional[str] = None,
    box: Optional[str] = None,
    multimask: bool = False,
    candidates_dir: Optional[str | Path] = None,
    feather: int = 0,
    min_speckle_ratio: float = 0.0003,
    min_hole_ratio: float = 0.003,
    close_px: int = 5,
    mask_input_path: Optional[str | Path] = None,
    logits_out_path: Optional[str | Path] = None,
    edge_refine: bool = True,
) -> dict[str, Any]:
    """SAM-2.1-Segmentierung ausführen. Gibt ein Ergebnis-Dictionary zurück.

    Druckt zusätzlich genau eine JSON-Zeile auf ``stdout`` (Konvention aus
    ``depth_worker``); alle Statusmeldungen laufen über ``stderr``.
    """
    # Offline-Sicherheit: niemals versehentlich nach Hugging Face laden.
    os.environ.setdefault("HF_HUB_OFFLINE", "1")

    # Validierung: Mindestens ein Prompt ist erforderlich.
    if not points and not box:
        _log("[sam_worker] FEHLER: Mindestens ein Prompt erforderlich: --points oder --box.")
        sys.exit(EXIT_BACKEND_MISSING)
    if not math.isfinite(min_speckle_ratio) or not (0.0 <= min_speckle_ratio <= 1.0):
        raise ValueError(f"--min-speckle-ratio muss zwischen 0 und 1 liegen, nicht {min_speckle_ratio!r}.")
    if not math.isfinite(min_hole_ratio) or not (0.0 <= min_hole_ratio <= 1.0):
        raise ValueError(f"--min-hole-ratio muss zwischen 0 und 1 liegen, nicht {min_hole_ratio!r}.")
    if close_px < 0:
        raise ValueError(f"--close-px darf nicht negativ sein, nicht {close_px!r}.")

    input_path = Path(input_path)
    output_path = Path(output_path)
    if not input_path.is_file():
        raise FileNotFoundError(f"Eingabebild nicht gefunden: {input_path}")
    output_path.parent.mkdir(parents=True, exist_ok=True)

    # Modellauflösung: expliziter --model-path hat Vorrang, sonst automatische
    # Suche in <models_dir>/sam2.1/ nach Profil-Präferenz (z. B. workstation: large, museum: base_plus).
    resolved_model: Optional[Path] = (
        Path(model_path)
        if model_path
        else _find_sam_model(_resolve_models_dir() / "sam2.1", preference=_resolve_variant_preference())
    )
    if resolved_model is None or not resolved_model.is_file():
        _log("[sam_worker] FEHLER: Kein SAM-2.1-Checkpoint gefunden.")
        _log("[sam_worker] Bitte --model-path setzen oder einen Checkpoint unter models/sam2.1/ ablegen.")
        sys.exit(EXIT_BACKEND_MISSING)

    # Config-Auflösung: expliziter --config hat Vorrang, sonst aus dem
    # Checkpoint-Dateinamen ableiten (tiny/small/base_plus/b+/large).
    config_name = config
    if not config_name:
        variant = _variant_from_name(resolved_model.name)
        config_name = _CONFIG_BY_VARIANT.get(variant) if variant else None
    if not config_name:
        _log(
            f"[sam_worker] FEHLER: Hydra-Config für {resolved_model.name} nicht ableitbar; "
            "bitte --config explizit setzen."
        )
        sys.exit(EXIT_BACKEND_MISSING)

    # Bild laden und Prompt-Koordinaten validieren (cv2/numpy lazy, damit
    # --help schnell und torch-frei bleibt).
    import cv2
    import numpy as np

    img = cv2.imread(str(input_path), cv2.IMREAD_COLOR)
    if img is None:
        _log(f"[sam_worker] FEHLER: Eingabebild konnte nicht geladen werden: {input_path}")
        sys.exit(EXIT_ERROR)
    h, w = img.shape[:2]
    # BGR -> RGB, 3-Kanal uint8 (HWC) – Format, das SAM2ImagePredictor.set_image erwartet.
    rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)

    point_coords: Optional[np.ndarray] = None
    point_labels: Optional[np.ndarray] = None
    if points:
        coords, labels = _parse_points(points)
        clipped = [
            [min(max(x, 0.0), float(w - 1)), min(max(y, 0.0), float(h - 1))]
            for x, y in coords
        ]
        point_coords = np.asarray(clipped, dtype=np.float32)
        point_labels = np.asarray(labels, dtype=np.int32)

    box_arr: Optional[np.ndarray] = None
    if box:
        box_arr = np.asarray(_clip_box(_parse_box(box), w, h), dtype=np.float32)

    # Optionale Low-Res-Logits (1, 256, 256) aus vorherigem Schritt für stabile Verfeinerung.
    mask_input_arr: Optional[np.ndarray] = None
    if mask_input_path:
        mp = Path(mask_input_path)
        if mp.is_file():
            try:
                loaded_logits = np.load(str(mp)).astype(np.float32)
                if loaded_logits.ndim == 2:
                    loaded_logits = loaded_logits[None, ...]
                if loaded_logits.shape == (1, 256, 256):
                    mask_input_arr = loaded_logits
            except Exception as exc:  # noqa: BLE001
                _log(f"[sam_worker] WARNUNG: mask_input konnte nicht geladen werden: {exc}")

    # Lazy-Import der schweren Backends (erst hier, nicht auf Modulebene).
    try:
        import torch  # type: ignore
    except ImportError:
        _log("[sam_worker] FEHLER: torch fehlt für SAM-2.1-Inferenz.")
        sys.exit(EXIT_BACKEND_MISSING)
    try:
        from sam2.build_sam import build_sam2  # noqa: PLC0415
        from sam2.sam2_image_predictor import SAM2ImagePredictor  # noqa: PLC0415
    except ImportError:
        _log("[sam_worker] FEHLER: sam2-Paket fehlt (siehe third_party/sam2).")
        sys.exit(EXIT_BACKEND_MISSING)

    # Device-Auflösung: Default cuda:0 falls verfügbar, sonst cpu.
    if device is None:
        device = "cuda:0" if torch.cuda.is_available() else "cpu"
    torch_device = torch.device(device)
    dtype_name = "float16" if torch_device.type == "cuda" else "float32"

    masks: Optional[np.ndarray] = None
    scores: Optional[np.ndarray] = None
    low_res_logits: Optional[np.ndarray] = None
    embedding_reused = False
    try:
        # stdout strikt für die JSON-Zeile reservieren: Modellaufbau,
        # set_image und predict (Hydra/torch/logging) laufen über stderr.
        with contextlib.redirect_stdout(sys.stderr):
            cache_key = (config_name, str(resolved_model), str(torch_device))
            predictor = _SAM_PREDICTOR_CACHE.get(cache_key)
            if predictor is None:
                sam_model = build_sam2(
                    config_file=config_name,
                    ckpt_path=str(resolved_model),
                    device=torch_device,
                    mode="eval",
                )
                predictor = SAM2ImagePredictor(sam_model)
                _SAM_PREDICTOR_CACHE[cache_key] = predictor
                _SAM_IMAGE_STATE.pop(cache_key, None)

            st = input_path.stat()
            img_sig = (str(input_path.resolve()), st.st_mtime_ns, st.st_size)
            if _SAM_IMAGE_STATE.get(cache_key) == img_sig:
                embedding_reused = True
            else:
                predictor.set_image(rgb)
                _SAM_IMAGE_STATE[cache_key] = img_sig

            with torch.inference_mode():
                if torch_device.type == "cuda":
                    # Kein bf16 auf sm_75 (Turing): nur float16-Autocast.
                    with torch.amp.autocast("cuda", dtype=torch.float16):
                        masks, scores, low_res_logits = predictor.predict(
                            point_coords=point_coords,
                            point_labels=point_labels,
                            box=box_arr,
                            mask_input=mask_input_arr,
                            multimask_output=multimask,
                            return_logits=False,
                            normalize_coords=True,
                        )
                else:
                    masks, scores, low_res_logits = predictor.predict(
                        point_coords=point_coords,
                        point_labels=point_labels,
                        box=box_arr,
                        mask_input=mask_input_arr,
                        multimask_output=multimask,
                        return_logits=False,
                        normalize_coords=True,
                    )
    except SystemExit:
        raise
    except Exception as exc:  # noqa: BLE001
        _log(f"[sam_worker] FEHLER: SAM-2.1-Inferenz fehlgeschlagen: {exc}")
        sys.exit(EXIT_ERROR)

    if masks is None or scores is None:
        _log("[sam_worker] FEHLER: Leere Masken/Scores vom Modell erhalten.")
        sys.exit(EXIT_ERROR)

    masks_np = np.asarray(masks)
    if masks_np.ndim == 2:
        masks_np = masks_np[None, ...]
    scores_np = np.asarray(scores, dtype=np.float32).reshape(-1)
    best_index = int(np.argmax(scores_np)) if scores_np.size else 0

    def _to_uint8(mask: np.ndarray) -> np.ndarray:
        # Sichere Thresholdierung: (mask > 0.5) -> uint8 mit 0/255.
        return (np.asarray(mask) > 0.5).astype(np.uint8) * 255

    def _apply_feather(mask_u8: np.ndarray) -> np.ndarray:
        # Optionale Gaussian-Alpha-Blende am Rand (feather=0 => harte binäre Maske).
        if feather is not None and feather > 0:
            ksize = int(feather) * 2 + 1
            return cv2.GaussianBlur(mask_u8, (ksize, ksize), 0)
        return mask_u8

    # Jeden Kandidaten bereinigen und optional kanten-geführt verfeinern (vor --feather).
    cleaned_masks = [
        _clean_binary_mask(
            _to_uint8(masks_np[i]),
            min_speckle_ratio=min_speckle_ratio,
            min_hole_ratio=min_hole_ratio,
            close_px=close_px,
        )
        for i in range(masks_np.shape[0])
    ]
    if edge_refine:
        cleaned_masks = [_guided_refine_mask(m_u8, rgb, radius=5, eps=5e-4) for m_u8 in cleaned_masks]

    # Kandidatenmasken bei --multimask zusätzlich ablegen (+ passende Low-Res-Logits).
    low_res_np = np.asarray(low_res_logits, dtype=np.float32) if low_res_logits is not None else None
    if low_res_np is not None and low_res_np.ndim == 2:
        low_res_np = low_res_np[None, ...]

    candidates: list[str] = []
    if candidates_dir is not None:
        cdir = Path(candidates_dir)
        cdir.mkdir(parents=True, exist_ok=True)
        for i, mask_u8 in enumerate(cleaned_masks):
            path = cdir / f"mask_{i}.png"
            cv2.imwrite(str(path), _apply_feather(mask_u8))
            candidates.append(str(path))
            if low_res_np is not None and i < low_res_np.shape[0]:
                np.save(str(cdir / f"mask_logits_{i}.npy"), low_res_np[i : i + 1])

    # Ausgewählte Maske (höchster Score) nach --output schreiben.
    final_mask = _apply_feather(cleaned_masks[best_index])
    cv2.imwrite(str(output_path), final_mask)

    if logits_out_path and low_res_np is not None and best_index < low_res_np.shape[0]:
        lop = Path(logits_out_path)
        lop.parent.mkdir(parents=True, exist_ok=True)
        np.save(str(lop), low_res_np[best_index : best_index + 1])

    mask_pixels = int(np.count_nonzero(final_mask))
    mask_ratio = mask_pixels / float(w * h) if w * h else 0.0

    result = {
        "backend_used": "sam2.1",
        "model": str(resolved_model),
        "config": config_name,
        "device": device,
        "dtype": dtype_name,
        "width": w,
        "height": h,
        "multimask": bool(multimask),
        "selected_index": best_index,
        "scores": [float(s) for s in scores_np],
        "mask_pixels": mask_pixels,
        "mask_ratio": mask_ratio,
        "embedding_reused": embedding_reused,
        "used_mask_input": mask_input_arr is not None,
        "output": str(output_path),
        "candidates": candidates,
        "cleanup": {
            "min_speckle_ratio": float(min_speckle_ratio),
            "min_hole_ratio": float(min_hole_ratio),
            "close_px": int(close_px),
        },
    }
    print(json.dumps(result, ensure_ascii=False))
    return result


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="app.workers.sam_worker",
        description="SAM-2.1-Segmentierung (8-Bit-Graustufenmaske: 0=Hintergrund, 255=Motiv).",
    )
    parser.add_argument("--input", required=True, help="Eingabebild (Pfad; BGR -> RGB 3-Kanal).")
    parser.add_argument("--output", required=True, help="Ausgabe: 8-Bit-Graustufenmaske (0/255).")
    parser.add_argument(
        "--model-path",
        default=None,
        help="Expliziter Pfad zum SAM-2.1-Checkpoint. Default: Suche in models/sam2.1/ "
        "(Präferenz base_plus -> large -> small -> tiny).",
    )
    parser.add_argument(
        "--config",
        default=None,
        help="Hydra-Config-Name (z. B. configs/sam2.1/sam2.1_hiera_l.yaml). "
        "Default: aus dem Checkpoint-Dateinamen ableiten.",
    )
    parser.add_argument(
        "--device",
        default=None,
        help="Gerät (z. B. cuda:0 oder cpu). Default: cuda:0 falls verfügbar, sonst cpu.",
    )
    parser.add_argument(
        "--points",
        default=None,
        help='JSON-String mit [[x, y, label], ...]; label 1=positiv, 0=negativ '
        "(Koordinaten in Originalbild-Pixeln).",
    )
    parser.add_argument(
        "--box",
        default=None,
        help='Box-Prompt [x1, y1, x2, y2] als JSON-String oder kommagetrennt '
        "(Koordinaten in Originalbild-Pixeln).",
    )
    parser.add_argument(
        "--multimask",
        action="store_true",
        help="Bis zu 3 Kandidatenmasken erzeugen; die Maske mit dem höchsten Score "
        "geht nach --output.",
    )
    parser.add_argument(
        "--candidates-dir",
        default=None,
        help="Ordner für zusätzliche Kandidatenmasken (mask_0.png, mask_1.png, ...) bei --multimask.",
    )
    parser.add_argument(
        "--feather",
        type=int,
        default=0,
        help="Gaussian-Alpha-Blende am Rand in Pixeln (Default 0 = harte binäre Maske).",
    )
    parser.add_argument(
        "--min-speckle-ratio",
        type=float,
        default=0.0003,
        help="Mindestfläche isolierter Maskeninseln als Bildanteil (Default 0.0003; 0 = aus).",
    )
    parser.add_argument(
        "--min-hole-ratio",
        type=float,
        default=0.003,
        help="Maximalfläche geschlossener innerer Löcher zum Füllen als Bildanteil (Default 0.003; 0 = aus).",
    )
    parser.add_argument(
        "--close-px",
        type=int,
        default=5,
        help="Elliptischer Kernel für MORPH_CLOSE gegen Kantenrisse in Pixeln (Default 5; 0 = aus).",
    )
    parser.add_argument(
        "--mask-input",
        default=None,
        help="Optionaler Pfad zu Low-Res-Logits (.npy, Form 1x256x256) für iterative Verfeinerung.",
    )
    parser.add_argument(
        "--logits-out",
        default=None,
        help="Optionaler Ausgabepfad (.npy) für die Low-Res-Logits der gewählten Maske.",
    )
    parser.add_argument(
        "--no-edge-refine",
        action="store_true",
        help="Guided-Filter-Kantenverfeinerung deaktivieren.",
    )
    return parser


def main(argv: Optional[list[str]] = None) -> int:
    args = _build_parser().parse_args(argv)
    try:
        run_sam_job(
            input_path=args.input,
            output_path=args.output,
            model_path=args.model_path,
            config=args.config,
            device=args.device,
            points=args.points,
            box=args.box,
            multimask=args.multimask,
            candidates_dir=args.candidates_dir,
            feather=args.feather,
            min_speckle_ratio=args.min_speckle_ratio,
            min_hole_ratio=args.min_hole_ratio,
            close_px=args.close_px,
            mask_input_path=args.mask_input,
            logits_out_path=args.logits_out,
            edge_refine=not args.no_edge_refine,
        )
    except FileNotFoundError as exc:
        _log(f"[sam_worker] FEHLER: {exc}")
        return EXIT_ERROR
    except SystemExit as exc:
        code = exc.code if isinstance(exc.code, int) else EXIT_ERROR
        return code
    except Exception as exc:  # noqa: BLE001
        _log(f"[sam_worker] FEHLER: {exc}")
        return EXIT_ERROR
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
