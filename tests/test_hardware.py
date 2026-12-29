"""Tests für Hardware-Erkennung und Profilauflösung (app/hardware.py)."""

from __future__ import annotations

import unittest
from unittest.mock import patch

from app.hardware import GpuInfo, SystemInfo, TorchInfo, resolve_profile


def _fake_system(
    gpus: list[GpuInfo],
    ram_gib: float,
    swap_gib: float = 16.0,
    encoders: list[str] | None = None,
) -> SystemInfo:
    return SystemInfo(
        gpus=gpus,
        ram_gib=ram_gib,
        swap_gib=swap_gib,
        ffmpeg_path="/usr/bin/ffmpeg",
        ffmpeg_encoders=encoders if encoders is not None else ["h264_nvenc", "hevc_nvenc", "libx264"],
        torch=TorchInfo(installed=True, version="2.11.0+cu128", cuda_available=bool(gpus)),
    )


class TestHardwareProfiles(unittest.TestCase):
    def test_museum_profile_ada_sm89(self) -> None:
        sys_info = _fake_system(
            gpus=[GpuInfo(index=0, name="RTX 2000 Ada", vram_gib=16.0, compute_cap=(8, 9))],
            ram_gib=16.0,
            encoders=["h264_nvenc", "hevc_nvenc", "av1_nvenc", "libx264"],
        )
        with patch("app.hardware.detect_system", return_value=sys_info), patch.dict("os.environ", {}, clear=False):
            prof = resolve_profile(override="")
        self.assertEqual(prof.profile_name, "museum")
        self.assertEqual(prof.execution_mode, "subprocess")
        self.assertFalse(prof.keep_models_warm)
        self.assertTrue(prof.single_gpu_job_lock)
        self.assertEqual(prof.dtype, "float16")
        self.assertFalse(prof.allow_bf16)
        self.assertTrue(prof.allow_fp8)
        self.assertFalse(prof.enable_flux_fill)
        self.assertFalse(prof.enable_sdxl_inpaint)
        self.assertEqual(prof.depth_process_res, 504)
        self.assertEqual(prof.sam_variant_preference[0], "base_plus")
        self.assertEqual(prof.inpaint_hq_backend, "mat")
        self.assertIn("av1_nvenc", prof.available_encoders)

    def test_workstation_profile_turing_sm75(self) -> None:
        sys_info = _fake_system(
            gpus=[
                GpuInfo(index=0, name="Quadro RTX 6000", vram_gib=24.0, compute_cap=(7, 5)),
                GpuInfo(index=1, name="Quadro RTX 6000", vram_gib=24.0, compute_cap=(7, 5)),
            ],
            ram_gib=64.0,
        )
        with patch("app.hardware.detect_system", return_value=sys_info):
            prof = resolve_profile(override="")
        self.assertEqual(prof.profile_name, "workstation")
        self.assertEqual(prof.execution_mode, "warm_worker")
        self.assertTrue(prof.keep_models_warm)
        self.assertFalse(prof.single_gpu_job_lock)
        self.assertEqual(prof.interactive_device, "cuda:0")
        self.assertEqual(prof.batch_device, "cuda:1")
        self.assertEqual(prof.dtype, "float16")
        self.assertFalse(prof.allow_bf16)
        self.assertFalse(prof.allow_fp8)
        self.assertFalse(prof.enable_flux_fill)
        self.assertFalse(prof.enable_sam3)
        self.assertTrue(prof.enable_sdxl_inpaint)
        self.assertEqual(prof.depth_process_res, 756)
        self.assertEqual(prof.sam_variant_preference[0], "large")
        self.assertEqual(prof.inpaint_hq_backend, "mat")

    def test_cpu_fallback_when_no_gpu(self) -> None:
        sys_info = _fake_system(gpus=[], ram_gib=16.0, encoders=["libx264"])
        with patch("app.hardware.detect_system", return_value=sys_info):
            prof = resolve_profile(override="")
        self.assertEqual(prof.profile_name, "cpu_fallback")
        self.assertEqual(prof.interactive_device, "cpu")
        self.assertEqual(prof.dtype, "float32")
        self.assertEqual(prof.selected_encoder, "libx264")

    def test_encoder_fallback_warns_without_nvenc(self) -> None:
        sys_info = _fake_system(
            gpus=[GpuInfo(index=0, name="RTX 2000 Ada", vram_gib=16.0, compute_cap=(8, 9))],
            ram_gib=16.0,
            encoders=["libx264"],
        )
        with patch("app.hardware.detect_system", return_value=sys_info):
            prof = resolve_profile(override="museum")
        self.assertEqual(prof.selected_encoder, "libx264")
        self.assertTrue(any("Fallback" in w for w in prof.warnings))

    def test_unknown_profile_override_raises(self) -> None:
        sys_info = _fake_system(gpus=[], ram_gib=16.0, encoders=["libx264"])
        with patch("app.hardware.detect_system", return_value=sys_info):
            with self.assertRaises(ValueError):
                resolve_profile(override="does_not_exist")


if __name__ == "__main__":
    unittest.main()
