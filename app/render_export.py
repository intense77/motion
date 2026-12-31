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

# Erlaubte xfade-Übergänge für den Mini-Sequenz-Builder (12.4)
SEQUENCE_TRANSITIONS = (
    "fade",
    "dissolve",
    "fadeblack",
    "wipeleft",
    "wiperight",
    "slideleft",
    "slideright",
    "smoothleft",
    "smoothright",
)


def _build_video_encoder_args(encoder: str, crf_or_cq: int) -> list[str]:
    """Encoder-spezifische ffmpeg-Video-Argumente sauber abbilden."""
    if encoder in _NVENC_ENCODERS:
        return [
            "-c:v", encoder,
            "-pix_fmt", "yuv420p",
            "-movflags", "+faststart",
            "-preset", "p4",
            "-cq", str(int(crf_or_cq)),
        ]
    if encoder == "libx264":
        return [
            "-c:v", "libx264",
            "-pix_fmt", "yuv420p",
            "-movflags", "+faststart",
            "-preset", "medium",
            "-crf", str(int(crf_or_cq)),
        ]
    if encoder == "prores_ks":
        # prores_ks kennt kein -crf/-cq; -q:v ist das entsprechende Qualitätsargument.
        return [
            "-c:v", "prores_ks",
            "-profile:v", "3",
            "-pix_fmt", "yuv422p10le",
            "-q:v", str(int(crf_or_cq)),
        ]
    raise ValueError(
        f"Nicht unterstützter Encoder '{encoder}'. "
        f"Erlaubt: h264_nvenc, hevc_nvenc, av1_nvenc, libx264, prores_ks."
    )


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
        return _build_video_encoder_args(encoder, self.crf_or_cq)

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


# ------------------------------------------------------- Sequenz-Builder (12.4)

def _parse_rate(rate_str: str) -> float:
    """ffprobe-Framerate wie '25/1' oder '30000/1001' sicher in float umrechnen."""
    if not rate_str or rate_str == "0/0":
        return 0.0
    if "/" in rate_str:
        num_s, den_s = rate_str.split("/", 1)
        try:
            num, den = float(num_s), float(den_s)
            return num / den if den > 0 else 0.0
        except ValueError:
            return 0.0
    try:
        return float(rate_str)
    except ValueError:
        return 0.0


def _probe_media_info(path: Path) -> dict[str, Any]:
    """Dauer, Auflösung, FPS und Stream-Typen per ffprobe auslesen."""
    cmd = [
        "ffprobe", "-v", "error",
        "-print_format", "json",
        "-show_format", "-show_streams",
        str(path),
    ]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
    except FileNotFoundError as exc:
        raise RuntimeError("ffprobe nicht gefunden – bitte ffmpeg installieren.") from exc
    if proc.returncode != 0:
        raise RuntimeError(f"ffprobe fehlgeschlagen für '{path.name}': {proc.stderr.strip()}")
    try:
        data = json.loads(proc.stdout or "{}")
    except json.JSONDecodeError as exc:
        raise RuntimeError(f"Ungültige ffprobe-Ausgabe für '{path.name}'.") from exc

    streams = data.get("streams") or []
    fmt = data.get("format") or {}
    v_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    a_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)

    def _float_or_zero(val: Any) -> float:
        try:
            v = float(val)
            return v if v > 0 else 0.0
        except (TypeError, ValueError):
            return 0.0

    dur = 0.0
    if v_stream is not None:
        dur = _float_or_zero(v_stream.get("duration"))
    if dur <= 0.0 and a_stream is not None:
        dur = _float_or_zero(a_stream.get("duration"))
    if dur <= 0.0:
        dur = _float_or_zero(fmt.get("duration"))

    width = int(v_stream.get("width") or 0) if v_stream else 0
    height = int(v_stream.get("height") or 0) if v_stream else 0
    fps = 0.0
    if v_stream is not None:
        fps = _parse_rate(str(v_stream.get("avg_frame_rate") or ""))
        if fps <= 0.0:
            fps = _parse_rate(str(v_stream.get("r_frame_rate") or ""))

    return {
        "duration": dur,
        "width": width,
        "height": height,
        "fps": fps,
        "has_video": v_stream is not None,
        "has_audio": a_stream is not None,
    }


def build_video_sequence(
    clip_paths: Sequence[str | Path],
    output_path: str | Path,
    transition_sec: float = 0.8,
    transition_type: str = "fade",
    audio_path: Optional[str | Path] = None,
    audio_fade_in_sec: float = 1.0,
    audio_fade_out_sec: float = 1.5,
    audio_volume: float = 1.0,
    encoder: Optional[str] = None,
    crf_or_cq: int = 20,
    fallback_encoder: str = "libx264",
) -> dict[str, Any]:
    """2–6 exportierte Clips per FFmpeg xfade + optionalem Audio kombinieren.

    Clips mit unterschiedlicher Auflösung/Bildrate werden automatisch auf das
    Format des ersten Clips normalisiert (Letterbox/Pillarbox, einheitliche
    Timebase). Bei NVENC-Fehler greift ein einmaliger Fallback auf
    ``fallback_encoder``.
    """
    paths = [Path(p) for p in clip_paths]
    if not (2 <= len(paths) <= 6):
        raise ValueError("Sequenz benötigt zwischen 2 und 6 Clips.")

    t_sec = max(0.0, min(3.0, float(transition_sec)))
    t_type = str(transition_type or "fade").strip().lower()
    if t_type in ("cut", "none"):
        t_sec = 0.0
        t_type = "cut"
    elif t_type not in SEQUENCE_TRANSITIONS:
        raise ValueError(
            f"Unbekannter Übergang '{t_type}'. Erlaubt: cut, {', '.join(SEQUENCE_TRANSITIONS)}."
        )

    infos: list[dict[str, Any]] = []
    for p in paths:
        if not p.is_file():
            raise FileNotFoundError(f"Clip nicht gefunden: {p.name}")
        info = _probe_media_info(p)
        if not info["has_video"] or info["duration"] <= 0.0 or info["width"] <= 0 or info["height"] <= 0:
            raise ValueError(f"Ungültiger Video-Clip: {p.name}")
        infos.append(info)

    # Zielformat aus Clip 0 (gerade Pixelmaße für yuv420p sicherstellen)
    target_w = max(2, infos[0]["width"] - (infos[0]["width"] % 2))
    target_h = max(2, infos[0]["height"] - (infos[0]["height"] % 2))
    raw_fps = infos[0]["fps"] if infos[0]["fps"] > 0 else 25.0
    target_fps = max(10, min(60, int(round(raw_fps))))

    audio_file: Optional[Path] = None
    audio_dur = 0.0
    if audio_path is not None:
        audio_file = Path(audio_path)
        if not audio_file.is_file():
            raise FileNotFoundError(f"Audiodatei nicht gefunden: {audio_file.name}")
        a_info = _probe_media_info(audio_file)
        if not a_info["has_audio"] or a_info["duration"] <= 0.0:
            raise ValueError(f"Datei enthält keine gültige Audiospur: {audio_file.name}")
        audio_dur = a_info["duration"]

    # Filtergraph aufbauen
    filters: list[str] = []
    n = len(paths)
    for i in range(n):
        filters.append(
            f"[{i}:v]scale={target_w}:{target_h}:force_original_aspect_ratio=decrease,"
            f"pad={target_w}:{target_h}:(ow-iw)/2:(oh-ih)/2:black,"
            f"fps={target_fps},format=yuv420p,setsar=1,settb=AVTB,setpts=PTS-STARTPTS[v{i}]"
        )

    durations = [info["duration"] for info in infos]
    if t_sec <= 0.01:
        concat_in = "".join(f"[v{i}]" for i in range(n))
        filters.append(f"{concat_in}concat=n={n}:v=1:a=0[vout]")
        total_dur = sum(durations)
    else:
        prev_label = "v0"
        total_dur = durations[0]
        for i in range(1, n):
            t_eff = min(t_sec, durations[i - 1] * 0.45, durations[i] * 0.45)
            t_eff = max(0.05, t_eff)
            offset = max(0.0, total_dur - t_eff)
            out_label = "vout" if i == n - 1 else f"x{i}"
            filters.append(
                f"[{prev_label}][v{i}]xfade=transition={t_type}:"
                f"duration={t_eff:.3f}:offset={offset:.3f}[{out_label}]"
            )
            total_dur = offset + durations[i]
            prev_label = out_label

    if audio_file is not None:
        eff_audio_dur = min(audio_dur, total_dur) if audio_dur > 0 else total_dur
        fi = min(max(0.0, float(audio_fade_in_sec)), eff_audio_dur * 0.4)
        fo = min(max(0.0, float(audio_fade_out_sec)), eff_audio_dur * 0.4)
        fo_start = max(0.0, eff_audio_dur - fo)
        vol = max(0.05, min(2.0, float(audio_volume)))

        a_chain = [
            f"[{n}:a]atrim=0:{total_dur:.3f}",
            "asetpts=PTS-STARTPTS",
        ]
        if abs(vol - 1.0) > 0.01:
            a_chain.append(f"volume={vol:.3f}")
        if fi > 0.01:
            a_chain.append(f"afade=t=in:st=0:d={fi:.3f}")
        if fo > 0.01:
            a_chain.append(f"afade=t=out:st={fo_start:.3f}:d={fo:.3f}")
        filters.append(",".join(a_chain) + "[aout]")

    filter_complex = ";".join(filters)
    requested = encoder if encoder else _default_encoder()
    out_base = Path(output_path)
    out_base.parent.mkdir(parents=True, exist_ok=True)

    def _run_seq(enc: str) -> Path:
        out_file = out_base.with_suffix(".mov" if enc == "prores_ks" else ".mp4")
        cmd: list[str] = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y"]
        for p in paths:
            cmd.extend(["-i", str(p)])
        if audio_file is not None:
            cmd.extend(["-i", str(audio_file)])
        cmd.extend(["-filter_complex", filter_complex, "-map", "[vout]"])
        if audio_file is not None:
            cmd.extend(["-map", "[aout]"])
        else:
            cmd.append("-an")
        cmd.extend(_build_video_encoder_args(enc, crf_or_cq))
        if audio_file is not None:
            if enc == "prores_ks":
                cmd.extend(["-c:a", "pcm_s16le"])
            else:
                cmd.extend(["-c:a", "aac", "-b:a", "192k"])
        cmd.append(str(out_file))

        try:
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=600)
        except FileNotFoundError as exc:
            raise RuntimeError("ffmpeg nicht gefunden – bitte installieren.") from exc
        except subprocess.TimeoutExpired as exc:
            raise RuntimeError("ffmpeg-Sequenz-Export hat das Timeout überschritten.") from exc
        if proc.returncode != 0:
            raise RuntimeError(
                f"ffmpeg-Sequenz (Encoder '{enc}') endete mit Code {proc.returncode}: "
                f"{proc.stderr.strip()}"
            )
        return out_file

    fallback_triggered = False
    try:
        out_file = _run_seq(requested)
        encoder_used = requested
    except RuntimeError:
        if requested == fallback_encoder:
            raise
        fallback_triggered = True
        print(
            f"[render_export] WARNUNG: Sequenz-Encoder '{requested}' fehlgeschlagen – "
            f"Fallback auf '{fallback_encoder}'.",
            file=sys.stderr,
        )
        out_file = _run_seq(fallback_encoder)
        encoder_used = fallback_encoder

    return {
        "encoder_used": encoder_used,
        "fallback_triggered": fallback_triggered,
        "output_path": str(out_file),
        "duration_sec": round(total_dur, 2),
        "clips_count": n,
        "transition_sec": round(t_sec, 2),
        "transition_type": t_type,
        "has_audio": audio_file is not None,
        "width": target_w,
        "height": target_h,
        "fps": target_fps,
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
