# Drittanbieter- & Lizenzverzeichnis (`docu-motion`)

`docu-motion` ist als **Offline-First**-Anwendung konzipiert: Alle Frontend-Bibliotheken, Backend-Pakete, System-Tools und KI-Modellgewichte liegen lokal vor. Dieses Verzeichnis dokumentiert die verwendeten Drittanbieter-Komponenten samt Lizenztyp, Urheberrechts-/Attribution-Hinweisen und Speicherort.

> **Hinweis:** Die maschinenlesbare Fassung dieser Übersicht liegt unter [`config/licenses.json`](config/licenses.json) und wird im Frontend über `GET /api/about` im Dialog **„Hilfe → Über & Lizenzen“** offline angezeigt. Maßgeblich sind stets die Original-Lizenztexte in den jeweiligen Paketen bzw. Modell-Ordnern.

---

## 1. Frontend-Bibliotheken (`web/vendor/`)

| Komponente | Lizenz | Urheberrecht / Attribution | Speicherort | Verwendung |
| --- | --- | --- | --- | --- |
| **Three.js** | MIT | Copyright © 2010–2025 three.js authors | `web/vendor/three/` | 3D-Bühne, Dokument- & Parallax-Shader, 3D-Papier-Faltung und Frame-Rendering im Browser |

Keine externen CDNs, Webfonts oder Cloud-Skripte.

---

## 2. Backend, Python-Pakete & System-Tools

| Komponente | Lizenz | Urheberrecht / Attribution | Speicherort | Verwendung |
| --- | --- | --- | --- | --- |
| **FastAPI** | MIT | Copyright © 2018 Sebastián Ramírez | `.venv` (`requirements-base.txt`) | Lokale REST-API und statische Auslieferung von `web/` |
| **Uvicorn** | BSD-3-Clause | Copyright © Encode OSS Ltd. | `.venv` (`requirements-base.txt`) | ASGI-Webserver für das lokale Backend |
| **PyTorch & TorchVision** | BSD-3-Clause | Copyright © Meta Platforms, Inc. & PyTorch Contributors | `.venv` (`requirements-ai.txt`) | CUDA-/CPU-Inferenz (DA3, SAM 2.1) mit nativer PyTorch-SDPA |
| **OpenCV (`opencv-python-headless`)** | Apache-2.0 / MIT (Wrapper) | Copyright © OpenCV Team & Contributors | `.venv` (`requirements-base.txt`) | Bildverarbeitung, Masken-Morphologie, Inpainting-Fallback, Brief-Analyse |
| **ONNX Runtime (`onnxruntime` / `onnxruntime-gpu`)** | MIT | Copyright © Microsoft Corporation | `.venv` (`requirements-ai.txt`) | Lokale ONNX-Inferenz für LaMa, BiRefNet, MAT und Upscaler |
| **Spandrel & `spandrel-extra-arches`** | MIT (Core) / architekturabhängige Zusatzlizenzen (`extra-arches`) | Copyright © chaiNNer-org & Spandrel Contributors | `.venv` (`requirements-ai.txt`) | Sicheres Laden lokaler PyTorch-/Safetensors-Modelle (insb. `MAT_Places512_G_fp16.safetensors`) |
| **Pillow (PIL Fork)** | MIT-CMU (HPND) | Copyright © 1997–2011 Secret Labs AB; © 2010–2025 Jeffrey A. Clark & Contributors | `.venv` (`requirements-base.txt`) | Bild-Import, EXIF-Orientierung, 16-Bit-PNGs, Masken-Pinsel, Lanczos-Fallback |
| **NumPy** | BSD-3-Clause | Copyright © 2005–2025 NumPy Developers | `.venv` (`requirements-base.txt`) | Numerische Bild-, Tiefen- und Masken-Berechnung |
| **PyYAML** | MIT | Copyright © 2017–2025 Ingy döt Net & Kirill Simonov | `.venv` (`requirements-base.txt`) | Einlesen der Geräteprofile (`config/profiles.yaml`) |
| **Safetensors & Hugging Face Hub** | Apache-2.0 | Copyright © Hugging Face Inc. | `.venv` (`requirements-ai.txt`) | Sicheres Laden lokaler Gewichte im Offline-Modus (`HF_HUB_OFFLINE=1`) |
| **Hilfsbibliotheken** (`python-multipart`, `hydra-core`, `omegaconf`, `einops`, `imageio`, `iopath`, `addict`, `portalocker`, `antlr4-python3-runtime`) | Apache-2.0 / MIT / BSD-3-Clause | Jeweilige Open-Source-Autoren (siehe Paket-Metadaten in `.venv`) | `.venv` (`requirements-*.txt`) | Datei-Uploads sowie Modell-Konfiguration und Hilfsfunktionen für DA3 & SAM 2.1 |
| **FFmpeg** (inkl. NVENC & `libx264`) | LGPL-2.1+ / GPL-2.0+ (mit `libx264`) | Copyright © FFmpeg Developers; `libx264` © VideoLAN | System-Tool (`PATH: ffmpeg`) | MP4-/MOV-Export aus gerenderten Einzelbildern |

### Besonderer Hinweis zu FFmpeg & Video-Codecs (`libx264` vs. NVENC)
- **Hardware-Encoder (`h264_nvenc`, `hevc_nvenc`, `av1_nvenc`)**: Standard auf NVIDIA-GPUs; nutzt die lokal über den NVIDIA-Treiber bereitgestellte Hardware-Encoderschnittstelle (NVIDIA Video Codec SDK).
- **Software-Fallback (`libx264`)**: Wird automatisch verwendet, wenn kein NVENC verfügbar ist (z. B. im Profil `cpu_fallback`). `libx264` steht unter der **GPL-2.0+** (VideoLAN). Da `docu-motion` das lokal auf dem Zielsystem installierte `ffmpeg` als externen Prozess aufruft, wird kein `libx264`-Code direkt verlinkt; bei der Weitergabe von Komplett-Paketen mit gebündeltem FFmpeg sind die Lizenzbedingungen des jeweiligen FFmpeg-Builds zu beachten.

---

## 3. KI-Modelle & Gewichte (`models/` & `third_party/`)

| Modell | Lizenz | Urheberrecht / Attribution | Speicherort | Verwendung |
| --- | --- | --- | --- | --- |
| **Depth Anything 3 (`DA3MONO-LARGE`)** | Apache-2.0 | Copyright © ByteDance Seed / Depth Anything Authors | `third_party/depth-anything-3/` · `models/da3/` | Monokulare 16-Bit-Tiefenschätzung für den 3D-Parallax-Modus |
| **Segment Anything 2.1 (`SAM 2.1`)** | Apache-2.0 | Copyright © Meta Platforms, Inc. and affiliates | `third_party/sam2/` · `models/sam2/` | Interaktive Objekt-Segmentierung per Rahmen und Punkten |
| **LaMa (Large Mask Inpainting)** | Apache-2.0 | Copyright © 2021 Samsung AI Center Moscow (Roman Suvorov et al.) | `models/lama/` (ONNX / TorchScript) | Schnelles Offline-Inpainting hinter freigestellten Motiven |
| **BiRefNet (Bilateral Reference Network)** | MIT | Copyright © 2024 Peng Zheng et al. | `models/birefnet/` (ONNX) | 1-Klick-Hauptmotiv-Erkennung mit weichem Alpha-Matting |
| **MAT (Mask-Aware Transformer)** | MIT (Code) / Gewichte gem. Quellenlizenz (NVIDIA / Places2) | Copyright © 2022 Wenbo Li et al. (CUHK / SenseTime) | `models/mat/` (Safetensors via Spandrel oder ONNX, optional) | Optionales 2K-HQ-Inpainting für große Hintergrundflächen *(bei kommerzieller Nutzung Lizenz der eingesetzten Trainingsgewichte prüfen)* |
| **Optionaler Archiv-Upscaler** (ONNX, z. B. Real-ESRGAN / SwinIR) | BSD-3-Clause / Apache-2.0 (modellabhängig) | Jeweilige Modell-Autoren (Fallback: Pillow Lanczos ohne Gewichte) | `models/upscale/` (optional) | Optionale 2×-Schärfung kleiner historischer Scans für die Bühne |
