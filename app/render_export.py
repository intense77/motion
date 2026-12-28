"""Frame-Video-Export für docu-motion.

Streamt PNG-/JPEG-Frame-Bytes per ``stdin`` (``-f image2pipe``) direkt an
``ffmpeg`` – ohne intermediäre Frame-Dateien auf der Platte.

CLI:
    .venv/bin/python -m app.render_export --selftest --output /tmp/dm_selftest.mp4 [--encoder h264_nvenc]
    .venv/bin/python -m app.render_export --input-dir <ordner> --output <datei> [--fps 25] [--encoder ...]
"""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any, Optional, Sequence

# Erlaubte Encoder-Ziele (siehe app.hardware.INTERESTING_ENCODERS)
_NVENC_ENCODERS = ("h264_nvenc", "hevc_nvenc", "av1_nvenc")


def _default_encoder() -> str:
    """Standard-Encoder aus dem aufgelösten Profil (fallback_encoder als Safety-Netz)."""
    from app.hardware import resolve_profile

    profile = resolve_profile()
    encoders = profile.available_encoders or []
    if encoders:
        return encoders[0]
    return profile.selected_encoder if profile.selected_encoder != "none" else "libx264"


class FrameVideoExporter:
    """Context Manager, der Frame-Bytes per stdin an ffmpeg streamt.

    Beispiel:
        with FrameVideoExporter("out.mp4", fps=25) as exp:
            for png_bytes in frames:
                exp.write_frame(png_bytes)
    """

    def __init__(
        self,
        output_path: str | Path,
        fps: int = 25,
        encoder: Optional[str] = None,
        input_codec: str = "png",
        crf_or_cq: int = 20,
        fallback_encoder: str = "libx264",
    ) -> None:
        self.output_path = Path(output_path)
        self.fps = int(fps)
        self.encoder = encoder if encoder else _default_encoder()
        self.input_codec = input_codec
        self.crf_or_cq = int(crf_or_cq)
        self.fallback_encoder = fallback_encoder
        self._proc: Optional[subprocess.Popen[bytes]] = None
        self.frames_written = 0
        self.encoder_used: Optional[str] = None

    # ------------------------------------------------------------------ args

    def _encoder_args(self, encoder: str) -> list[str]:
        """Encoder-spezifische ffmpeg-Argumente sauber abbilden."""
        if encoder in _NVENC_ENCODERS:
            return [
                "-c:v", encoder,
                "-pix_fmt", "yuv420p",
                "-movflags", "+faststart",
                "-preset", "p4",
                "-cq", str(self.crf_or_cq),
            ]
        if encoder == "libx264":
            return [
                "-c:v", "libx264",
                "-pix_fmt", "yuv420p",
                "-movflags", "+faststart",
                "-preset", "medium",
                "-crf", str(self.crf_or_cq),
            ]
        if encoder == "prores_ks":
            # prores_ks kennt kein -crf/-cq; -q:v ist das entsprechende Qualitätsargument.
            return [
                "-c:v", "prores_ks",
                "-profile:v", "3",
                "-pix_fmt", "yuv422p10le",
                "-q:v", str(self.crf_or_cq),
            ]
        raise ValueError(
            f"Nicht unterstützter Encoder '{encoder}'. "
            f"Erlaubt: h264_nvenc, hevc_nvenc, av1_nvenc, libx264, prores_ks."
        )

    def _output_container(self, encoder: str) -> Path:
        """MOV für ProRes, MP4 für alle anderen Encoder."""
        if encoder == "prores_ks":
            return self.output_path.with_suffix(".mov")
        return self.output_path.with_suffix(".mp4")

    def _ffmpeg_cmd(self, encoder: str) -> list[str]:
        out = self._output_container(encoder)
        return [
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
            "-f", "image2pipe",
            "-framerate", str(self.fps),
            "-c:v", self.input_codec,
            "-i", "pipe:0",
            *self._encoder_args(encoder),
            str(out),
        ]

    # ------------------------------------------------------------- lifecycle

    def start(self, encoder: Optional[str] = None) -> "FrameVideoExporter":
        """ffmpeg-Subprozess starten (Encoder ggf. überschreiben, z. B. für Fallback)."""
        if self._proc is not None:
            raise RuntimeError("Exporter läuft bereits.")
        enc = encoder if encoder else self.encoder
        cmd = self._ffmpeg_cmd(enc)
        self.output_path.parent.mkdir(parents=True, exist_ok=True)
        try:
            self._proc = subprocess.Popen(
                cmd,
                stdin=subprocess.PIPE,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.PIPE,
            )
        except FileNotFoundError as exc:
            raise RuntimeError("ffmpeg nicht gefunden – bitte installieren.") from exc
        self.encoder_used = enc
        return self

    def write_frame(self, data: bytes) -> None:
        """Ein Frame (PNG/JPEG-Bytes) an ffmpeg streamen."""
        if self._proc is None or self._proc.stdin is None:
            raise RuntimeError("Exporter ist nicht gestartet (start() fehlt).")
        try:
            self._proc.stdin.write(data)
        except BrokenPipeError as exc:
            stderr = self._drain_stderr()
            raise RuntimeError(
                f"ffmpeg-Subprozess abgebrochen (Encoder '{self.encoder_used}'): {stderr}"
            ) from exc
        self.frames_written += 1

    def _drain_stderr(self) -> str:
        if self._proc is None or self._proc.stderr is None:
            return ""
        try:
            return self._proc.stderr.read().decode("utf-8", errors="replace").strip()
        except Exception:  # noqa: BLE001
            return ""

    def close(self) -> Path:
        """stdin schließen, ffmpeg beenden, Ausgabepfad zurückgeben."""
        if self._proc is None:
            return self._output_container(self.encoder or "libx264")
        try:
            if self._proc.stdin is not None:
                self._proc.stdin.close()
            stderr = self._drain_stderr()
            rc = self._proc.wait(timeout=600)
        except subprocess.TimeoutExpired:
            self._proc.kill()
            raise RuntimeError("ffmpeg-Lauf hat das Timeout überschritten.")
        self._proc = None
        if rc != 0:
            raise RuntimeError(
                f"ffmpeg (Encoder '{self.encoder_used}') endete mit Code {rc}: {stderr}"
            )
        return self._output_container(self.encoder_used or self.encoder or "libx264")

    def __enter__(self) -> "FrameVideoExporter":
        return self.start()

    def __exit__(self, exc_type, exc, tb) -> None:
        # Bei Exception: Subprozess aufräumen, ohne Fehler zu verschlucken.
        if exc_type is None:
            self.close()
        elif self._proc is not None:
            try:
                if self._proc.stdin is not None:
                    self._proc.stdin.close()
            except Exception:  # noqa: BLE001
                pass
            try:
                self._proc.kill()
                self._proc.wait(timeout=10)
            except Exception:  # noqa: BLE001
                pass
            self._proc = None


# ------------------------------------------------------------- Loop-Helfer

def compute_loop_frame_count(
    n_frames: int,
    fps: int,
    loop_mode: str = "none",
    loop_count: int = 1,
    loop_hold_sec: float = 0.0,
    loop_fade_sec: float = 1.0,
) -> int:
    """Reine Berechnung: Anzahl der Output-Frames für einen Loop-Modus.

    ``loop_mode="none"`` ignoriert ``loop_count`` bewusst (einmaliger Durchlauf).
    """
    if loop_mode not in ("none", "pingpong", "crossfade"):
        raise ValueError(f"Unbekannter loop_mode: {loop_mode!r}")
    n_frames = int(n_frames)
    fps = int(fps)
    loop_count = max(1, int(loop_count))
    hold = max(0, int(round(max(0.0, float(loop_hold_sec)) * fps)))

    if loop_mode == "none" or n_frames <= 1:
        return n_frames
    if loop_mode == "pingpong":
        return loop_count * 2 * (n_frames - 1 + hold)
    # crossfade
    if n_frames < 4:
        return n_frames
    fade = max(1, min(int(round(max(0.0, float(loop_fade_sec)) * fps)), (n_frames - 1) // 2))
    return loop_count * (n_frames - fade)


def _blend_frame_bytes(tail_bytes: bytes, head_bytes: bytes, alpha: float, input_codec: str) -> bytes:
    """Zwei Frame-Bytes mit ``alpha`` überblenden und im Input-Codec zurückgeben."""
    import cv2
    import numpy as np

    tail_img = cv2.imdecode(np.frombuffer(tail_bytes, np.uint8), cv2.IMREAD_COLOR)
    head_img = cv2.imdecode(np.frombuffer(head_bytes, np.uint8), cv2.IMREAD_COLOR)
    if tail_img is None or head_img is None or tail_img.shape != head_img.shape:
        raise ValueError("Crossfade-Frame-Bytes sind ungültig oder haben unterschiedliche Größen.")

    blended = cv2.addWeighted(tail_img, 1.0 - alpha, head_img, alpha, 0.0)

    if input_codec.lower() == "png":
        ok, buf = cv2.imencode(".png", blended)
    else:
        ok, buf = cv2.imencode(".jpg", blended, [int(cv2.IMWRITE_JPEG_QUALITY), 95])
    if not ok:
        raise RuntimeError("Crossfade-Frame konnte nicht encodiert werden.")
    return buf.tobytes()


def _iter_loop_frames(
    frame_files: Sequence[Path],
    fps: int,
    input_codec: str,
    loop_mode: str,
    loop_count: int,
    loop_hold_sec: float,
    loop_fade_sec: float,
):
    """Generator: streamt Frame-Bytes gemäß Loop-Modus (kein doppelter RAM).

    Wird pro Encoder-Versuch frisch durchlaufen, da ``encode_frame_dir``
    den Generator bei jedem Aufruf von ``_run`` neu erzeugt.
    """
    n = len(frame_files)
    if loop_mode == "none" or n <= 1 or (loop_mode == "crossfade" and n < 4):
        for p in frame_files:
            yield p.read_bytes()
        return

    loop_count = max(1, int(loop_count))

    if loop_mode == "pingpong":
        hold = max(0, int(round(max(0.0, float(loop_hold_sec)) * fps)))
        for _ in range(loop_count):
            if hold > 0:
                first_bytes = frame_files[0].read_bytes()
                for _ in range(hold):
                    yield first_bytes
            for i in range(0, n - 1):
                yield frame_files[i].read_bytes()
            if hold > 0:
                last_bytes = frame_files[n - 1].read_bytes()
                for _ in range(hold):
                    yield last_bytes
            for i in range(n - 1, 0, -1):
                yield frame_files[i].read_bytes()
        return

    # crossfade
    fade = max(1, min(int(round(max(0.0, float(loop_fade_sec)) * fps)), (n - 1) // 2))
    for _ in range(loop_count):
        for i in range(fade, n - fade):
            yield frame_files[i].read_bytes()
        for k in range(fade):
            t = (k + 1) / (fade + 1)
            alpha = t * t * (3.0 - 2.0 * t)  # smoothstep
            yield _blend_frame_bytes(
                frame_files[n - fade + k].read_bytes(),
                frame_files[k].read_bytes(),
                alpha,
                input_codec,
            )


def encode_frame_dir(
    frames_dir: str | Path,
    output_path: str | Path,
    fps: int = 25,
    encoder: Optional[str] = None,
    input_codec: str = "png",
    crf_or_cq: int = 20,
    fallback_encoder: str = "libx264",
    loop_mode: str = "none",
    loop_count: int = 1,
    loop_hold_sec: float = 0.0,
    loop_fade_sec: float = 1.0,
) -> dict[str, Any]:
    """Sortierte PNGs aus ``frames_dir`` encodieren.

    Bei einem Runtime-Fehler des Hardware-Encoders (z. B. NVENC-Treiber-/
    API-Mismatch) wird automatisch **einmal** mit ``fallback_encoder``
    (Default: libx264) wiederholt.

    Loop-Parameter (abwärtskompatibel, Default ``"none"``):
    ``loop_mode`` ∈ {none, pingpong, crossfade}, ``loop_count``,
    ``loop_hold_sec`` (Ping-Pong-Halt), ``loop_fade_sec`` (Crossfade-Dauer).

    Rückgabe: ``{encoder_used, fallback_triggered, output_path, frames,
    loop_mode, loop_count}``.
    """
    frames_dir = Path(frames_dir)
    frame_files = sorted(
        p for p in frames_dir.iterdir()
        if p.is_file() and p.suffix.lower() in (".png", ".jpg", ".jpeg")
    )
    if not frame_files:
        raise FileNotFoundError(f"Keine PNG/JPEG-Frames in {frames_dir} gefunden.")

    requested = encoder if encoder else _default_encoder()
    fallback_triggered = False

    def _run(enc: str) -> tuple[str, int]:
        exporter = FrameVideoExporter(
            output_path,
            fps=fps,
            encoder=enc,
            input_codec=input_codec,
            crf_or_cq=crf_or_cq,
            fallback_encoder=fallback_encoder,
        )
        with exporter as exp:
            for frame_bytes in _iter_loop_frames(
                frame_files, fps, input_codec, loop_mode, loop_count,
                loop_hold_sec, loop_fade_sec,
            ):
                exp.write_frame(frame_bytes)
        actual = exp.encoder_used or enc
        return actual, exp.frames_written

    try:
        encoder_used, frames = _run(requested)
    except RuntimeError:
        # Ein einmaliger Fallback auf den Software-Encoder.
        if requested == fallback_encoder:
            raise
        fallback_triggered = True
        print(
            f"[render_export] WARNUNG: Encoder '{requested}' fehlgeschlagen – "
            f"Fallback auf '{fallback_encoder}'.",
            file=sys.stderr,
        )
        encoder_used, frames = _run(fallback_encoder)

    return {
        "encoder_used": encoder_used,
        "fallback_triggered": fallback_triggered,
        "output_path": str(Path(output_path).with_suffix(".mp4" if encoder_used != "prores_ks" else ".mov")),
        "frames": frames,
        "loop_mode": loop_mode,
        "loop_count": loop_count,
    }


# ---------------------------------------------------------------------- CLI

def _make_selftest_frames(frames_dir: Path, count: int = 25, w: int = 960, h: int = 540) -> None:
    """25 synthetische PNG-Frames (beweglicher Balken) erzeugen."""
    import cv2
    import numpy as np

    frames_dir.mkdir(parents=True, exist_ok=True)
    bar_w = w // 6
    for i in range(count):
        frame = np.zeros((h, w, 3), dtype=np.uint8)
        frame[:] = (40, 30, 25)  # dunkler Hintergrund (BGR)
        # Balken bewegt sich horizontal über die Frames
        x = int((w - bar_w) * i / max(1, count - 1))
        cv2.rectangle(frame, (x, h // 4), (x + bar_w, 3 * h // 4), (0, 200, 255), thickness=-1)
        cv2.putText(
            frame, f"frame {i:03d}", (20, 50),
            cv2.FONT_HERSHEY_SIMPLEX, 1.2, (255, 255, 255), 2,
        )
        cv2.imwrite(str(frames_dir / f"frame_{i:04d}.png"), frame)


def _selftest(output: Path, encoder: Optional[str]) -> int:
    with tempfile.TemporaryDirectory(prefix="dm_selftest_") as tmp:
        frames_dir = Path(tmp) / "frames"
        _make_selftest_frames(frames_dir)
        result = encode_frame_dir(frames_dir, output, fps=25, encoder=encoder)

        out_path = Path(result["output_path"])
        size_ok = out_path.is_file() and out_path.stat().st_size > 10 * 1024
        result["size_bytes"] = out_path.stat().st_size if out_path.is_file() else 0
        result["size_ok"] = size_ok
        print(json.dumps(result, ensure_ascii=False))
        if not size_ok:
            print("[render_export] FEHLER: Ausgabedatei <= 10 KB.", file=sys.stderr)
            return 1
    return 0


def _cli(argv: Optional[list[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        prog="app.render_export",
        description="Frame-Video-Export per ffmpeg image2pipe.",
    )
    parser.add_argument("--selftest", action="store_true", help="Synthetischen Testlauf ausführen.")
    parser.add_argument("--input-dir", type=Path, default=None, help="Ordner mit sortierten PNG-Frames.")
    parser.add_argument("--output", type=Path, default=None, help="Ausgabedatei (Video).")
    parser.add_argument("--fps", type=int, default=25, help="Bildrate (Default: 25).")
    parser.add_argument("--encoder", default=None, help="Encoder (z. B. h264_nvenc, libx264, prores_ks).")
    parser.add_argument("--crf", type=int, default=20, help="CRF/CQ-Qualität (Default: 20).")
    args = parser.parse_args(argv)

    if args.selftest:
        if args.output is None:
            print("[render_export] FEHLER: --selftest benötigt --output.", file=sys.stderr)
            return 1
        return _selftest(args.output, args.encoder)

    if args.input_dir is None or args.output is None:
        parser.error("Entweder --selftest oder --input-dir + --output angeben.")

    result = encode_frame_dir(
        args.input_dir, args.output, fps=args.fps, encoder=args.encoder, crf_or_cq=args.crf
    )
    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(_cli())
