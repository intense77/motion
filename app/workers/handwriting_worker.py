"""Offline-Worker für Tinte-/Papier-Trennung & Schreibfluss-Zeitkarte (Phase 9.1).

Trennt auf historischen Briefen, Urkunden und Dokument-Scans die Tinte vom
Originalpapier (0 MB VRAM, rein OpenCV/NumPy; optional LaMa/MAT-Inpainting bei
starken Flecken/Falten) und erzeugt drei deckungsgleiche Assets:

- ``ink_mask.png``    : Graustufen-Tintenmaske (0 = Papier, 255 = Tinte)
- ``paper_clean.png`` : Authentisches leeres Originalpapier ohne Tinte
- ``reveal_map.png``  : Graustufen-Zeitkarte (10..245) für zeilen- und
                        wortweisen Schreibfluss mit schrägem Schreibwinkel

Ausführbar sowohl als importierbares Modul (``run_handwriting_job(...)``) als
auch als eigenständiger Subprozess:

    .venv/bin/python -m app.workers.handwriting_worker \
        --input <work.png> --output-dir <project_dir> \
        [--sensitivity 0.5] [--angle 15.0] [--roi 0.1,0.1,0.8,0.8] \
        [--inpaint-backend opencv|auto|lama]

``stdout`` bleibt strikt der einzelnen JSON-Zeile vorbehalten.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
import time
from pathlib import Path
from typing import Any, Optional, Sequence

import cv2
import numpy as np
from PIL import Image, ImageOps

EXIT_OK = 0
EXIT_ERROR = 1
EXIT_BACKEND_MISSING = 2


def _log(msg: str) -> None:
    """Kurze Statusmeldung auf stderr (stdout bleibt für JSON reserviert)."""
    print(msg, file=sys.stderr)


def _load_rgb_exif(input_path: Path) -> np.ndarray:
    """Bild EXIF-korrigiert als 3-Kanal-RGB-uint8 laden."""
    with Image.open(input_path) as im:
        im = ImageOps.exif_transpose(im)
        if im.mode != "RGB":
            im = im.convert("RGB")
        return np.asarray(im, dtype=np.uint8)


def _parse_roi(roi: Optional[Sequence[float]], width: int, height: int) -> Optional[tuple[int, int, int, int]]:
    """Normalisierte ROI [x, y, w, h] (0..1) in Pixel-Grenzen (x0, y0, x1, y1) umrechnen."""
    if roi is None:
        return None
    if len(roi) != 4:
        raise ValueError("roi muss genau 4 Werte [x, y, w, h] enthalten.")
    rx, ry, rw, rh = [float(v) for v in roi]
    rx = max(0.0, min(1.0, rx))
    ry = max(0.0, min(1.0, ry))
    rw = max(0.0, min(1.0 - rx, rw))
    rh = max(0.0, min(1.0 - ry, rh))
    x0 = int(round(rx * width))
    y0 = int(round(ry * height))
    x1 = int(round((rx + rw) * width))
    y1 = int(round((ry + rh) * height))
    if x1 <= x0 + 2 or y1 <= y0 + 2:
        raise ValueError("roi ist zu klein oder leer.")
    return (x0, y0, x1, y1)


def separate_ink_and_paper(
    rgb: np.ndarray,
    sensitivity: float = 0.5,
    roi_px: Optional[tuple[int, int, int, int]] = None,
) -> tuple[np.ndarray, np.ndarray, dict[str, Any]]:
    """Trennt Tinte vom Papier mittels lokaler Hintergrundschätzung im Lab-Raum.

    Returns:
        (ink_mask_u8, ink_binary_u8, stats)
        - ``ink_mask_u8``: weiche 8-Bit-Tintenmaske (0..255)
        - ``ink_binary_u8``: bereinigte binäre Maske (0 oder 255)
    """
    h, w = rgb.shape[:2]
    sens = float(np.clip(sensitivity, 0.0, 1.0))

    # Lab-Farbraum trennt Helligkeit (L) von Papiervergilbung (a, b).
    lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB)
    L = lab[:, :, 0]
    a = lab[:, :, 1]
    b = lab[:, :, 2]

    # Lokale Papier-Hintergrundschätzung: morphologisches Closing entfernt dunkle
    # Tintenstriche, bewahrt aber Lichtverläufe, Falten und Papiervergilbung.
    short_side = min(h, w)
    ksize = int(round(short_side * 0.028))
    ksize = max(15, min(61, ksize))
    if ksize % 2 == 0:
        ksize += 1
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (ksize, ksize))

    bg_L = cv2.morphologyEx(L, cv2.MORPH_CLOSE, kernel)
    bg_L = cv2.GaussianBlur(bg_L, (0, 0), sigmaX=max(2.0, ksize * 0.18))

    # Lokale Farbabweichung gegen geglättetes Papier (hilft bei blauer/roter/Sepia-Tinte)
    bg_a = cv2.GaussianBlur(a, (0, 0), sigmaX=max(3.0, ksize * 0.35))
    bg_b = cv2.GaussianBlur(b, (0, 0), sigmaX=max(3.0, ksize * 0.35))

    lum_diff = np.clip(bg_L.astype(np.float32) - L.astype(np.float32), 0.0, 255.0)
    chroma_diff = np.hypot(
        a.astype(np.float32) - bg_a.astype(np.float32),
        b.astype(np.float32) - bg_b.astype(np.float32),
    )
    ink_signal = np.clip(lum_diff + 0.30 * chroma_diff, 0.0, 255.0)

    # Schwellwert adaptiv innerhalb der ROI (oder Vollbild) bestimmen
    if roi_px is not None:
        x0, y0, x1, y1 = roi_px
        sample = ink_signal[y0:y1, x0:x1]
    else:
        sample = ink_signal

    sample_u8 = np.clip(sample, 0, 255).astype(np.uint8)
    otsu_val, _ = cv2.threshold(sample_u8, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    # Sensitivität verschiebt den Schwellwert:
    # 0.5 -> ~0.85 * Otsu, 1.0 -> empfindlicher (~0.45 * Otsu), 0.0 -> strenger (~1.45 * Otsu)
    scale = 1.45 - 1.0 * sens
    # Untergrenze schützt leeres Papier vor Rauschen
    p90 = float(np.percentile(sample, 90))
    noise_floor = max(9.0, min(22.0, p90 * 0.75 + 6.0))
    thresh = max(noise_floor, float(otsu_val) * scale)

    raw_bin = (ink_signal >= thresh).astype(np.uint8) * 255

    # ROI anwenden (außerhalb ROI keine Tinte animieren)
    if roi_px is not None:
        x0, y0, x1, y1 = roi_px
        roi_mask = np.zeros((h, w), dtype=np.uint8)
        roi_mask[y0:y1, x0:x1] = 255
        raw_bin = cv2.bitwise_and(raw_bin, roi_mask)

    # Winzige Staubpartikel entfernen (verbundene Komponenten < min_area)
    min_area = max(3, int(round((h * w) / 450_000.0)))
    num_labels, labels, stats_cc, _ = cv2.connectedComponentsWithStats(raw_bin, connectivity=8)
    clean_bin = np.zeros_like(raw_bin)
    kept_components = 0
    for idx in range(1, num_labels):
        if stats_cc[idx, cv2.CC_STAT_AREA] >= min_area:
            clean_bin[labels == idx] = 255
            kept_components += 1

    # Weiche Tintenmaske entlang der Strichränder (erhält Anti-Aliasing)
    dilated = cv2.dilate(clean_bin, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)))
    low_t = thresh * 0.55
    high_t = max(low_t + 6.0, thresh * 1.15)
    soft_alpha = np.clip((ink_signal - low_t) / (high_t - low_t), 0.0, 1.0)
    # Nur im unmittelbaren Bereich der erkannten Tinte weiche Übergänge zulassen
    soft_alpha = np.where(dilated > 0, soft_alpha, 0.0)
    soft_alpha = np.where(clean_bin > 0, np.maximum(soft_alpha, 0.85), soft_alpha)
    ink_mask_u8 = np.clip(np.round(soft_alpha * 255.0), 0, 255).astype(np.uint8)

    if roi_px is not None:
        x0, y0, x1, y1 = roi_px
        roi_mask = np.zeros((h, w), dtype=np.uint8)
        roi_mask[y0:y1, x0:x1] = 255
        ink_mask_u8 = cv2.bitwise_and(ink_mask_u8, roi_mask)

    ink_pixels = int(np.count_nonzero(clean_bin))
    roi_area = (
        (roi_px[2] - roi_px[0]) * (roi_px[3] - roi_px[1])
        if roi_px is not None
        else (h * w)
    )
    ink_ratio = float(ink_pixels) / float(max(1, roi_area))

    return ink_mask_u8, clean_bin, {
        "otsu_threshold": round(float(otsu_val), 2),
        "effective_threshold": round(float(thresh), 2),
        "ink_pixels": ink_pixels,
        "ink_ratio": round(ink_ratio, 5),
        "components": kept_components,
    }


def reconstruct_clean_paper(
    rgb: np.ndarray,
    ink_binary_u8: np.ndarray,
    dilate_px: int = 3,
    inpaint_backend: str = "opencv",
    input_path: Optional[Path] = None,
    output_path: Optional[Path] = None,
) -> tuple[np.ndarray, str]:
    """Erzeugt authentisches leeres Originalpapier ohne Tintenartefakte."""
    if np.count_nonzero(ink_binary_u8) == 0:
        return rgb.copy(), "noop"

    # Maske leicht erweitern, um Anti-Aliasing-Säume um die Tinte sauber mitzunehmen
    d_px = max(1, min(15, int(dilate_px)))
    k = d_px * 2 + 1
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
    inpaint_mask = cv2.dilate(ink_binary_u8, kernel)

    # Optionales KI-Inpainting (LaMa/MAT) nur wenn explizit angefordert
    if inpaint_backend in ("lama", "mat") and input_path is not None and output_path is not None:
        try:
            from app.workers.inpaint_worker import run_inpaint_job

            tmp_mask = output_path.parent / ".tmp_handwriting_inpaint_mask.png"
            try:
                Image.fromarray(inpaint_mask, mode="L").save(tmp_mask)
                res = run_inpaint_job(
                    input_path=input_path,
                    mask_path=tmp_mask,
                    output_path=output_path,
                    dilate=0,
                    feather=2,
                    backend="mat" if inpaint_backend == "mat" else "auto",
                )
                return _load_rgb_exif(output_path), str(res.get("backend") or inpaint_backend)
            finally:
                tmp_mask.unlink(missing_ok=True)
        except Exception as exc:  # noqa: BLE001
            _log(f"[handwriting] Fallback auf OpenCV-Papier-Rekonstruktion ({exc})")

    # Standard (0 MB VRAM, schnell & originalgetreu): OpenCV Telea-Inpainting
    bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    radius = max(3, min(12, d_px + 2))
    reconstructed_bgr = cv2.inpaint(bgr, inpaint_mask, inpaintRadius=radius, flags=cv2.INPAINT_TELEA)
    reconstructed_rgb = cv2.cvtColor(reconstructed_bgr, cv2.COLOR_BGR2RGB)

    # Dezente authentische Papierkörnung aus benachbarten Nicht-Tinten-Pixeln rekonstruieren,
    # damit die gefüllten Striche nicht unnatürlich glatt wirken (deterministisch via festem Seed).
    paper_only = inpaint_mask == 0
    if np.count_nonzero(paper_only) > 256:
        gray_orig = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32)
        gray_smooth = cv2.GaussianBlur(gray_orig, (5, 5), 0)
        high_freq = gray_orig - gray_smooth
        grain_std = float(np.std(high_freq[paper_only]))
        grain_std = min(6.5, max(0.0, grain_std * 0.75))
        if grain_std > 0.35:
            rng = np.random.default_rng(42)
            noise = rng.normal(0.0, grain_std, size=rgb.shape[:2]).astype(np.float32)
            # Weiche Masken-Überblendung für die Körnung
            blend = cv2.GaussianBlur((inpaint_mask > 0).astype(np.float32), (3, 3), 0)
            out_f = reconstructed_rgb.astype(np.float32)
            for ch in range(3):
                out_f[:, :, ch] = np.clip(out_f[:, :, ch] + noise * blend, 0.0, 255.0)
            reconstructed_rgb = out_f.astype(np.uint8)

    return reconstructed_rgb, "opencv_telea"


def _detect_text_lines(ink_binary_u8: np.ndarray) -> list[tuple[int, int]]:
    """Erkennt Textzeilen als (y_start, y_end)-Intervalle aus dem Horizontalprofil."""
    h, w = ink_binary_u8.shape[:2]
    row_counts = np.count_nonzero(ink_binary_u8, axis=1).astype(np.float32)
    if float(np.max(row_counts)) <= 0.0:
        return []

    # Leicht glätten, damit einzelne Zeilen-Unterbrechungen nicht zerreißen
    sigma = max(1.5, h * 0.0045)
    smooth = cv2.GaussianBlur(row_counts.reshape(-1, 1), (1, 0), sigmaX=0, sigmaY=sigma).ravel()

    nonzero = smooth[smooth > 0.5]
    if nonzero.size == 0:
        return []
    # Adaptiver Zeilenschwellwert (relativ zum typischen Zeilen-Peak)
    peak_ref = float(np.percentile(nonzero, 85))
    line_thresh = max(1.0, peak_ref * 0.14)

    active = smooth >= line_thresh
    raw_bands: list[tuple[int, int]] = []
    in_band = False
    start = 0
    for y in range(h):
        if active[y] and not in_band:
            in_band = True
            start = y
        elif not active[y] and in_band:
            in_band = False
            raw_bands.append((start, y - 1))
    if in_band:
        raw_bands.append((start, h - 1))

    if not raw_bands:
        ys = np.flatnonzero(row_counts > 0)
        return [(int(ys[0]), int(ys[-1]))]

    # Sehr kleine Fragmente (z. B. i-Punkte oder Akzente) mit der nächsten Zeile verschmelzen
    min_line_h = max(4, int(round(h * 0.008)))
    heights = [b[1] - b[0] + 1 for b in raw_bands]
    med_h = float(np.median(heights)) if heights else float(min_line_h)
    merge_gap = max(2, int(round(med_h * 0.30)))

    merged: list[tuple[int, int]] = [raw_bands[0]]
    for y0, y1 in raw_bands[1:]:
        prev_y0, prev_y1 = merged[-1]
        cur_h = y1 - y0 + 1
        prev_h = prev_y1 - prev_y0 + 1
        gap = y0 - prev_y1 - 1
        if gap <= merge_gap and (cur_h < min_line_h or prev_h < min_line_h):
            merged[-1] = (prev_y0, y1)
        else:
            merged.append((y0, y1))

    # Falls nur winzige Flecken übrig blieben, Fallback auf Gesamt-Bounding-Box
    lines = [b for b in merged if (b[1] - b[0] + 1) >= max(3, min_line_h // 2)]
    if not lines:
        ys = np.flatnonzero(row_counts > 0)
        return [(int(ys[0]), int(ys[-1]))]
    return lines


def compute_reveal_map(
    ink_binary_u8: np.ndarray,
    angle_deg: float = 15.0,
) -> tuple[np.ndarray, int]:
    """Berechnet eine Graustufen-Zeitkarte (10..245) für zeilen- & wortweisen Schreibfluss.

    - Zeilen werden von oben nach unten durchlaufen (Zeitanteil proportional zur
      Zeilenbreite, mit kurzer Zeilenumbruch-Pause).
    - Innerhalb jeder Zeile schreitet die Zeit von links nach rechts entlang des
      schrägen Schreibwinkels ``angle_deg`` fort.
    - Nicht-Tinten-Pixel im Randbereich übernehmen per Voronoi-Distanztransformation
      den Zeitwert des nächstgelegenen Tintenpixels, damit bilineare Shader-Filterung
      keine Rand-Artefakte erzeugt.
    """
    h, w = ink_binary_u8.shape[:2]
    if np.count_nonzero(ink_binary_u8) == 0:
        return np.full((h, w), 245, dtype=np.uint8), 0

    lines = _detect_text_lines(ink_binary_u8)
    n_lines = len(lines)
    if n_lines == 0:
        return np.full((h, w), 245, dtype=np.uint8), 0

    angle_clamped = float(np.clip(angle_deg, -45.0, 45.0))
    tan_a = math.tan(math.radians(angle_clamped))

    # Jede Zeile bekommt eine horizontale Spanne & Gewichtung
    ys_ink, xs_ink = np.nonzero(ink_binary_u8)
    centers = np.array([(y0 + y1) * 0.5 for (y0, y1) in lines], dtype=np.float32)

    # Jeden Tintenpixel seiner nächstgelegenen Zeile zuordnen (erhält Ober-/Unterlängen)
    # Distanz zur jeweiligen Zeilen-Mitte
    dist_to_lines = np.abs(ys_ink[:, None].astype(np.float32) - centers[None, :])
    line_ids = np.argmin(dist_to_lines, axis=1)

    line_spans: list[tuple[float, float, float]] = []
    weights: list[float] = []
    for li in range(n_lines):
        sel = line_ids == li
        if not np.any(sel):
            line_spans.append((0.0, 1.0, centers[li]))
            weights.append(0.0)
            continue
        lx = xs_ink[sel].astype(np.float32)
        ly = ys_ink[sel].astype(np.float32)
        yc = float(centers[li])
        # Schräger Schreibfluss: bei Rechtsneigung (+angle) liegt die Spitze oben rechts,
        # daher projizieren wir entlang x - (y - yc) * tan(angle).
        x_proj = lx - (ly - yc) * tan_a
        xmin = float(np.min(x_proj))
        xmax = float(np.max(x_proj))
        span = max(1.0, xmax - xmin)
        line_spans.append((xmin, xmax, yc))
        weights.append(span)

    total_weight = float(sum(weights))
    if total_weight <= 0.0:
        return np.full((h, w), 245, dtype=np.uint8), n_lines

    # Kurze Zeilenumbruch-Pause zwischen Zeilen (ca. 10 % der durchschnittlichen Zeilenzeit)
    active_lines = sum(1 for wt in weights if wt > 0.0)
    pause_weight = (total_weight / max(1, active_lines)) * 0.10 if active_lines > 1 else 0.0
    total_time_units = total_weight + pause_weight * max(0, active_lines - 1)

    # Zeitbereich 10..245 (0..9 und 246..255 als Sicherheitsmarge für sauberes t=0 und t=1)
    t_min_val = 10.0
    t_max_val = 245.0
    t_range = t_max_val - t_min_val

    reveal_ink = np.zeros((h, w), dtype=np.float32)
    cursor = 0.0
    seen_active = 0
    for li in range(n_lines):
        wt = weights[li]
        if wt <= 0.0:
            continue
        if seen_active > 0:
            cursor += pause_weight
        seen_active += 1

        t0 = t_min_val + (cursor / total_time_units) * t_range
        t1 = t_min_val + ((cursor + wt) / total_time_units) * t_range
        cursor += wt

        sel = line_ids == li
        lx = xs_ink[sel].astype(np.float32)
        ly = ys_ink[sel].astype(np.float32)
        xmin, xmax, yc = line_spans[li]
        span = max(1.0, xmax - xmin)
        x_proj = lx - (ly - yc) * tan_a
        u = np.clip((x_proj - xmin) / span, 0.0, 1.0)
        # Winziger Vertikal-Bias innerhalb desselben x-Spaltenbereichs (oben -> unten)
        y0, y1 = lines[li]
        line_h = max(1.0, float(y1 - y0))
        v_bias = np.clip((ly - float(y0)) / line_h, 0.0, 1.0) * (1.5 / max(10.0, span))
        u_final = np.clip(u + v_bias, 0.0, 1.0)

        reveal_ink[ys_ink[sel], xs_ink[sel]] = t0 + u_final * (t1 - t0)

    # Voronoi-Ausbreitung auf das gesamte Bild, damit Anti-Aliasing-Ränder der Tinte
    # beim WebGL-Sampling exakt den Zeitwert des nächsten Tintenpixels erhalten.
    inv_mask = (ink_binary_u8 == 0).astype(np.uint8)
    _dist, labels = cv2.distanceTransformWithLabels(
        inv_mask,
        distanceType=cv2.DIST_L2,
        maskSize=5,
        labelType=cv2.DIST_LABEL_PIXEL,
    )
    # OpenCV label-Index ist 1-basiert auf den Null-Pixeln von inv_mask (= Tintenpixel)
    # in zeilenweiser (C-order) Reihenfolge.
    ink_vals = reveal_ink[ys_ink, xs_ink]
    label_idx = np.clip(labels - 1, 0, max(0, ink_vals.size - 1))
    reveal_full = ink_vals[label_idx].reshape(h, w)

    # Sanft glätten für organische Kanten ohne Stufen
    reveal_full = cv2.GaussianBlur(reveal_full, (3, 3), 0.7)
    reveal_u8 = np.clip(np.round(reveal_full), 10, 245).astype(np.uint8)
    return reveal_u8, active_lines


def run_handwriting_job(
    input_path: str | Path,
    output_dir: str | Path,
    sensitivity: float = 0.5,
    angle: float = 15.0,
    roi: Optional[Sequence[float]] = None,
    dilate_px: int = 3,
    inpaint_backend: str = "opencv",
    ink_mask_override: Optional[str | Path] = None,
) -> dict[str, Any]:
    """Kompletter Offline-Lauf: erzeugt ink_mask.png, paper_clean.png & reveal_map.png."""
    t0 = time.perf_counter()
    in_path = Path(input_path)
    out_dir = Path(output_dir)
    if not in_path.is_file():
        raise FileNotFoundError(f"Eingabebild nicht gefunden: {in_path}")
    out_dir.mkdir(parents=True, exist_ok=True)

    rgb = _load_rgb_exif(in_path)
    h, w = rgb.shape[:2]
    roi_px = _parse_roi(roi, w, h)

    if ink_mask_override is not None and Path(ink_mask_override).is_file():
        with Image.open(ink_mask_override) as mim:
            if mim.size != (w, h):
                mim = mim.resize((w, h), Image.Resampling.BILINEAR)
            ink_mask_u8 = np.asarray(mim.convert("L"), dtype=np.uint8)
        ink_binary_u8 = (ink_mask_u8 >= 128).astype(np.uint8) * 255
        if roi_px is not None:
            x0, y0, x1, y1 = roi_px
            roi_mask = np.zeros((h, w), dtype=np.uint8)
            roi_mask[y0:y1, x0:x1] = 255
            ink_mask_u8 = cv2.bitwise_and(ink_mask_u8, roi_mask)
            ink_binary_u8 = cv2.bitwise_and(ink_binary_u8, roi_mask)
        sep_stats = {
            "source": "override_mask",
            "ink_pixels": int(np.count_nonzero(ink_binary_u8)),
            "ink_ratio": round(float(np.count_nonzero(ink_binary_u8)) / float(max(1, h * w)), 5),
        }
    else:
        ink_mask_u8, ink_binary_u8, sep_stats = separate_ink_and_paper(
            rgb,
            sensitivity=sensitivity,
            roi_px=roi_px,
        )

    ink_mask_path = out_dir / "ink_mask.png"
    paper_clean_path = out_dir / "paper_clean.png"
    reveal_map_path = out_dir / "reveal_map.png"

    paper_rgb, used_inpaint = reconstruct_clean_paper(
        rgb,
        ink_binary_u8,
        dilate_px=dilate_px,
        inpaint_backend=inpaint_backend,
        input_path=in_path,
        output_path=paper_clean_path,
    )
    reveal_u8, line_count = compute_reveal_map(ink_binary_u8, angle_deg=angle)

    Image.fromarray(ink_mask_u8, mode="L").save(ink_mask_path)
    Image.fromarray(paper_rgb, mode="RGB").save(paper_clean_path)
    Image.fromarray(reveal_u8, mode="L").save(reveal_map_path)

    elapsed_ms = int(round((time.perf_counter() - t0) * 1000.0))
    return {
        "ok": True,
        "width": w,
        "height": h,
        "lines_detected": line_count,
        "sensitivity": round(float(np.clip(sensitivity, 0.0, 1.0)), 3),
        "angle": round(float(np.clip(angle, -45.0, 45.0)), 2),
        "roi": [round(float(v), 4) for v in roi] if roi is not None else None,
        "inpaint_backend": used_inpaint,
        "elapsed_ms": elapsed_ms,
        "stats": sep_stats,
        "assets": {
            "ink_mask": "ink_mask.png",
            "paper_clean": "paper_clean.png",
            "reveal_map": "reveal_map.png",
        },
    }


def _parse_roi_cli(raw: Optional[str]) -> Optional[list[float]]:
    if not raw:
        return None
    parts = [p.strip() for p in raw.split(",") if p.strip()]
    if len(parts) != 4:
        raise ValueError("--roi erwartet genau 4 Komma-Werte: x,y,w,h (normalisiert 0..1)")
    return [float(p) for p in parts]


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Offline Tinte-/Papier-Trennung und Schreibfluss-Zeitkarte (Phase 9.1)."
    )
    parser.add_argument("--input", required=True, help="Pfad zum Eingabebild (z. B. work.png)")
    parser.add_argument("--output-dir", required=True, help="Zielordner für ink_mask/paper_clean/reveal_map")
    parser.add_argument("--sensitivity", type=float, default=0.5, help="Tinten-Empfindlichkeit (0.0..1.0)")
    parser.add_argument("--angle", type=float, default=15.0, help="Schreibwinkel in Grad (-45..45)")
    parser.add_argument("--roi", default=None, help="Optionaler Ausschnitt x,y,w,h (normalisiert 0..1)")
    parser.add_argument("--dilate", type=int, default=3, help="Masken-Erweiterung für Papier-Füllung (px)")
    parser.add_argument(
        "--inpaint-backend",
        default="opencv",
        choices=("opencv", "lama", "mat"),
        help="Backend für paper_clean (Standard: opencv, 0 MB VRAM)",
    )
    parser.add_argument(
        "--ink-mask-override",
        default=None,
        help="Optionaler Pfad zu einer manuell korrigierten Tintenmaske",
    )
    args = parser.parse_args(argv)

    try:
        roi = _parse_roi_cli(args.roi)
        result = run_handwriting_job(
            input_path=args.input,
            output_dir=args.output_dir,
            sensitivity=args.sensitivity,
            angle=args.angle,
            roi=roi,
            dilate_px=args.dilate,
            inpaint_backend=args.inpaint_backend,
            ink_mask_override=args.ink_mask_override,
        )
    except Exception as exc:  # noqa: BLE001
        _log(f"[handwriting_worker] Fehler: {exc}")
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False))
        return EXIT_ERROR

    print(json.dumps(result, ensure_ascii=False))
    return EXIT_OK


if __name__ == "__main__":
    raise SystemExit(main())
