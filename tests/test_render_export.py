"""Tests für Video-Export, Encoder-Argumente und Loop-Berechnung (app/render_export.py)."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import cv2
import numpy as np

from app.render_export import FrameVideoExporter, compute_loop_frame_count, encode_frame_dir


class TestRenderExport(unittest.TestCase):
    def test_loop_frame_counts(self) -> None:
        self.assertEqual(compute_loop_frame_count(100, 25, "none", loop_count=5), 100)
        # pingpong: loop_count * 2 * (n_frames - 1 + hold)
        self.assertEqual(compute_loop_frame_count(10, 25, "pingpong", loop_count=2, loop_hold_sec=0.0), 36)
        self.assertEqual(compute_loop_frame_count(10, 25, "pingpong", loop_count=1, loop_hold_sec=1.0), 68)
        # crossfade: fade capped at (n_frames - 1) // 2
        self.assertEqual(compute_loop_frame_count(100, 25, "crossfade", loop_count=2, loop_fade_sec=1.0), 150)
        self.assertEqual(compute_loop_frame_count(10, 25, "crossfade", loop_count=1, loop_fade_sec=5.0), 6)
        self.assertEqual(compute_loop_frame_count(3, 25, "crossfade", loop_count=2, loop_fade_sec=1.0), 3)
        with self.assertRaises(ValueError):
            compute_loop_frame_count(10, 25, "invalid_mode")

    def test_encoder_args_support_all_profile_encoders(self) -> None:
        exp = FrameVideoExporter("/tmp/out.mp4", fps=25, encoder="h264_nvenc")
        for enc in ("h264_nvenc", "hevc_nvenc", "av1_nvenc"):
            args = exp._encoder_args(enc)
            self.assertIn(enc, args)
            self.assertIn("-cq", args)
        self.assertIn("-crf", exp._encoder_args("libx264"))
        self.assertIn("prores_ks", exp._encoder_args("prores_ks"))
        self.assertEqual(exp._output_container("prores_ks").suffix, ".mov")
        self.assertEqual(exp._output_container("av1_nvenc").suffix, ".mp4")
        with self.assertRaises(ValueError):
            exp._encoder_args("nonexistent_codec")

    def test_encode_frame_dir_fallback_to_libx264(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            t = Path(tmp)
            frames = t / "frames"
            frames.mkdir()
            img = np.full((64, 64, 3), 80, dtype=np.uint8)
            for i in range(4):
                cv2.imwrite(str(frames / f"frame_{i:04d}.png"), img)
            out = t / "out.mp4"

            orig_start = FrameVideoExporter.start

            def flaky_start(self_exp, encoder=None):
                enc = encoder if encoder else self_exp.encoder
                if enc == "h264_nvenc":
                    raise RuntimeError("Simulated NVENC driver mismatch")
                return orig_start(self_exp, encoder=encoder)

            with patch.object(FrameVideoExporter, "start", flaky_start):
                res = encode_frame_dir(frames, out, fps=25, encoder="h264_nvenc", fallback_encoder="libx264")
            self.assertEqual(res["encoder_used"], "libx264")
            self.assertTrue(res["fallback_triggered"])
            self.assertEqual(res["frames"], 4)
            self.assertTrue(Path(res["output_path"]).is_file())


if __name__ == "__main__":
    unittest.main()
