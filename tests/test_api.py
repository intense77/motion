"""Offline-Tests für API-Endpunkte, Validierungen, Worker-Timeouts & WarmWorkerPool."""

from __future__ import annotations

import io
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path

import cv2
import numpy as np
from fastapi import HTTPException
from PIL import Image

import app.main as m
from app.worker_pool import WarmWorkerPool


class _FakeUpload:
    def __init__(self, filename: str, data: bytes) -> None:
        self.filename = filename
        self._buf = io.BytesIO(data)

    async def read(self, n: int = -1) -> bytes:
        return self._buf.read(n)


def _sample_png(w: int = 48, h: int = 48) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (w, h), (90, 110, 130)).save(buf, format="PNG")
    return buf.getvalue()


class TestBackendApi(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        root = Path(self._tmp.name)
        self._orig_proj = m.PROJECTS_DIR
        self._orig_exp = m.EXPORTS_DIR
        self._orig_limit = m._MAX_UPLOAD_BYTES
        m.PROJECTS_DIR = root / "projects"
        m.EXPORTS_DIR = root / "exports"
        m.PROJECTS_DIR.mkdir()
        m.EXPORTS_DIR.mkdir()

    def tearDown(self) -> None:
        m.PROJECTS_DIR = self._orig_proj
        m.EXPORTS_DIR = self._orig_exp
        m._MAX_UPLOAD_BYTES = self._orig_limit
        self._tmp.cleanup()

    def test_sanitize_asset_name_and_device_validation(self) -> None:
        self.assertIsNone(m._sanitize_asset_name(None))
        self.assertEqual(m._sanitize_asset_name("work.png"), "work.png")
        for bad in ("../secret.png", "/etc/passwd", ".hidden", "sub/file.png", ""):
            with self.assertRaises(HTTPException) as ctx:
                m._sanitize_asset_name(bad)
            self.assertEqual(ctx.exception.status_code, 400)

        self.assertEqual(m._resolve_job_device({}), m.PROFILE.interactive_device)
        self.assertEqual(m._resolve_job_device({"device": "cpu"}), "cpu")
        with self.assertRaises(HTTPException) as ctx:
            m._resolve_job_device({"device": "cuda:99"})
        self.assertEqual(ctx.exception.status_code, 400)

    def test_path_traversal_blocked(self) -> None:
        for bad_id in ("../escape", "a/b", "..", "bad id"):
            with self.assertRaises(HTTPException) as ctx:
                m._validate_project_id(bad_id)
            self.assertEqual(ctx.exception.status_code, 400)

        for bad_export in ("../a.mp4", "a/b.mp4", "secret.txt"):
            with self.assertRaises(HTTPException) as ctx:
                m.delete_export_file(bad_export)
            self.assertEqual(ctx.exception.status_code, 400)

    async def test_project_crud_upload_limit_and_null_asset(self) -> None:
        png = _sample_png()

        # Upload-Limit -> 413
        m._MAX_UPLOAD_BYTES = 16
        with self.assertRaises(HTTPException) as ctx:
            await m.create_project(file=_FakeUpload("big.png", png), mode="document", name="Big")
        self.assertEqual(ctx.exception.status_code, 413)

        # Gültiges Projekt anlegen
        m._MAX_UPLOAD_BYTES = 1024 * 1024
        created = await m.create_project(file=_FakeUpload("doc.png", png), mode="document", name="Urkunde")
        pid = created["id"]
        self.assertTrue((m.PROJECTS_DIR / pid / "work.png").is_file())
        self.assertEqual(len(m.list_projects()), 1)

        # PUT mit null-Asset und geschützter ID
        updated = m.update_project(pid, {"id": "hijack", "assets": {"depth": None}, "duration": 8.0})
        self.assertEqual(updated["id"], pid)
        self.assertIsNone(updated["assets"]["depth"])
        self.assertEqual(updated["duration"], 8.0)

        # Vektor-Maske v2 + Morph
        vec_res = m.project_vector_mask(
            pid,
            {
                "version": 2,
                "paths": [
                    {
                        "id": "p1",
                        "name": "Rahmen",
                        "mode": "replace",
                        "roundness": 8,
                        "enabled": True,
                        "points": [
                            {"x": 0.1, "y": 0.1, "sharp": True},
                            {"x": 0.9, "y": 0.1, "sharp": False},
                            {"x": 0.9, "y": 0.9, "sharp": False},
                            {"x": 0.1, "y": 0.9, "sharp": True},
                        ],
                    }
                ],
            },
        )
        self.assertEqual(vec_res["mask"], "mask.png")
        self.assertGreater(vec_res["coverage"], 0.4)
        morph_res = m.morph_mask(pid, {"delta_px": 2})
        self.assertEqual(morph_res["delta_px"], 2)

        # Projekt löschen
        self.assertEqual(m.delete_project(pid), {"id": pid, "deleted": True})
        self.assertEqual(m.list_projects(), [])

    def test_stale_export_cleanup_and_export_listing(self) -> None:
        pdir = m.PROJECTS_DIR / "p_stale"
        pdir.mkdir()
        old_dir = pdir / "_export_0000000000000001"
        fresh_dir = pdir / "_export_0000000000000002"
        old_dir.mkdir()
        fresh_dir.mkdir()
        old_ts = time.time() - 48 * 3600
        os.utime(old_dir, (old_ts, old_ts))

        removed = m._cleanup_stale_exports(max_age_sec=24 * 3600)
        self.assertEqual(removed, 1)
        self.assertFalse(old_dir.exists())
        self.assertTrue(fresh_dir.exists())

        (m.EXPORTS_DIR / "clip_01.mp4").write_bytes(b"mp4bytes")
        (m.EXPORTS_DIR / "notes.txt").write_bytes(b"ignore")
        listed = m.list_exports()
        self.assertEqual([item["filename"] for item in listed], ["clip_01.mp4"])
        self.assertEqual(m.delete_export_file("clip_01.mp4"), {"filename": "clip_01.mp4", "deleted": True})
        self.assertEqual(m.list_exports(), [])

    async def test_worker_timeout_releases_device_lock(self) -> None:
        with self.assertRaises(HTTPException) as ctx:
            await m._run_worker_subprocess(
                [sys.executable, "-c", "import time; time.sleep(5)"],
                "cpu",
                "hang_worker",
                timeout_sec=0.25,
            )
        self.assertEqual(ctx.exception.status_code, 504)
        self.assertFalse(m._device_lock("cpu").locked())

    async def test_warm_worker_pool_reuses_process_and_opencv_inpaint(self) -> None:
        work = Path(self._tmp.name) / "work"
        work.mkdir()
        img_p = work / "in.png"
        mask_p = work / "mask.png"
        out_dep = work / "depth.png"
        out_inp = work / "bg.png"
        cv2.imwrite(str(img_p), np.full((64, 64, 3), 100, dtype=np.uint8))
        mask = np.zeros((64, 64), dtype=np.uint8)
        mask[16:48, 16:48] = 255
        cv2.imwrite(str(mask_p), mask)

        pool = WarmWorkerPool()
        try:
            r1 = await pool.run(
                "depth",
                "cpu",
                {"input_path": str(img_p), "output_path": str(out_dep), "backend": "dummy", "device": "cpu"},
                timeout_sec=30,
            )
            pid1 = pool._procs[("depth", "cpu")].pid
            r2 = await pool.run(
                "depth",
                "cpu",
                {"input_path": str(img_p), "output_path": str(out_dep), "backend": "dummy", "device": "cpu"},
                timeout_sec=30,
            )
            pid2 = pool._procs[("depth", "cpu")].pid
            self.assertEqual(r1["backend_used"], "dummy")
            self.assertEqual(r2["backend_used"], "dummy")
            self.assertEqual(pid1, pid2)

            ri = await pool.run(
                "inpaint",
                "cpu",
                {
                    "input_path": str(img_p),
                    "mask_path": str(mask_p),
                    "output_path": str(out_inp),
                    "device": "cpu",
                    "dilate": 2,
                    "feather": 2,
                    "backend": "opencv",
                },
                timeout_sec=30,
            )
            self.assertEqual(ri["backend_used"], "opencv")
            self.assertTrue(out_inp.is_file())
        finally:
            await pool.shutdown()
        self.assertEqual(len(pool._procs), 0)

    async def test_mask_select_copies_logits_and_delete_cleans_up(self) -> None:
        png = _sample_png()
        m._MAX_UPLOAD_BYTES = 1024 * 1024
        created = await m.create_project(file=_FakeUpload("m.png", png), mode="photo_parallax", name="MaskTest")
        pid = created["id"]
        pdir = m.PROJECTS_DIR / pid

        # Zwei Kandidatenmasken + passende Low-Res-Logits anlegen
        cv2.imwrite(str(pdir / "mask_0.png"), np.full((48, 48), 255, dtype=np.uint8))
        cv2.imwrite(str(pdir / "mask_1.png"), np.zeros((48, 48), dtype=np.uint8))
        logits_0 = np.ones((1, 256, 256), dtype=np.float32) * 2.5
        logits_1 = np.ones((1, 256, 256), dtype=np.float32) * -1.5
        np.save(str(pdir / "mask_logits_0.npy"), logits_0)
        np.save(str(pdir / "mask_logits_1.npy"), logits_1)
        m.update_project(pid, {"assets": {"mask_candidates": ["mask_0.png", "mask_1.png"]}})

        # Kandidat 1 auswählen -> mask_logits.npy übernimmt mask_logits_1.npy
        sel = await m.project_mask_select(pid, {"index": 1})
        self.assertEqual(sel["mask_selected"], "mask_1.png")
        copied = np.load(str(pdir / "mask_logits.npy"))
        self.assertTrue(np.allclose(copied, logits_1))

        # Maske löschen -> räumt auch mask_logits*.npy weg
        res_del = await m.project_mask_delete(pid)
        self.assertIn("mask_logits.npy", res_del["deleted"])
        self.assertFalse((pdir / "mask_logits.npy").exists())
        self.assertFalse((pdir / "mask_logits_0.npy").exists())
        self.assertFalse((pdir / "mask_logits_1.npy").exists())

        # Session-Close-Endpoint läuft sauber
        sess = await m.close_mask_session()
        self.assertIn("evicted", sess)

    async def test_mask_paint_and_invert(self) -> None:
        png = _sample_png(64, 64)
        m._MAX_UPLOAD_BYTES = 1024 * 1024
        created = await m.create_project(file=_FakeUpload("p.png", png), mode="photo_parallax", name="PaintTest")
        pid = created["id"]

        # Pinselstrich (add) erzeugt Maske
        r_add = m.paint_mask(pid, {"strokes": [{"mode": "add", "radius": 10, "points": [[20, 20], [44, 20]]}]})
        self.assertEqual(r_add["mask"], "mask.png")
        cov_add = r_add["coverage"]
        self.assertGreater(cov_add, 0.1)

        # Radierer (erase) verkleinert Maske
        r_erase = m.paint_mask(pid, {"strokes": [{"mode": "erase", "radius": 10, "points": [[20, 20], [44, 20]]}]})
        self.assertLess(r_erase["coverage"], cov_add)

        # Invertieren kehrt Coverage um (~1.0 - cov)
        r_inv = m.invert_mask(pid)
        self.assertAlmostEqual(r_inv["coverage"], round(1.0 - r_erase["coverage"], 4), places=3)

    def test_auto_prompt_from_depth_and_guided_refine(self) -> None:
        from app.workers.sam_worker import _guided_refine_mask

        work = Path(self._tmp.name) / "auto"
        work.mkdir()
        # Tiefenkarte: dunkler Hintergrund, heller Vordergrund-Block in der Mitte
        depth = np.full((100, 100), 5000, dtype=np.uint16)
        depth[30:70, 35:65] = 60000
        depth_p = work / "depth_16bit.png"
        cv2.imwrite(str(depth_p), depth)

        box, pts = m._auto_prompt_from_depth(depth_p, 100, 100)
        self.assertEqual(len(box), 4)
        self.assertLessEqual(box[0], 35)
        self.assertGreaterEqual(box[2], 64)
        self.assertTrue(any(p[2] == 1 for p in pts))
        self.assertTrue(any(p[2] == 0 for p in pts))

        # Guided Filter hält Inneres (255) & Außen (0) stabil und liefert uint8 gleicher Form
        rgb = np.full((64, 64, 3), 30, dtype=np.uint8)
        rgb[16:48, 16:48] = 220
        mask = np.zeros((64, 64), dtype=np.uint8)
        mask[16:48, 16:48] = 255
        refined = _guided_refine_mask(mask, rgb, radius=4, eps=1e-3)
        self.assertEqual(refined.shape, mask.shape)
        self.assertEqual(refined.dtype, np.uint8)
        self.assertEqual(int(refined[32, 32]), 255)
        self.assertEqual(int(refined[2, 2]), 0)


if __name__ == "__main__":
    unittest.main()
