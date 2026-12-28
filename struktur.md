# docu-motion – Projektstruktur

Stand: 2026-12-28 · Projektverzeichnis: `/home/norbert/docu-motion` (relativ gearbeitet, alles portabel)

## Zweck

Web-Anwendung (FastAPI + Vanilla-JS-Frontend) zur Erzeugung von „Dokument-Bewegungsvideos“ aus einem Einzelbild: Tiefenschätzung (Depth Anything 3 / DA3MONO), Segmentierung (SAM 2.1), Inpainting des Hintergrunds (LaMa), Parallax-/Kameraeffekte und Video-Export (ffmpeg, `h264_nvenc` mit Fallback `libx264`). Streng offline, datensparsam, ohne `systemd`.

## Verzeichnisstruktur

```
docu-motion/
├── AGENTS.md                  # Projektregeln (Tech-Constraints, Arbeitsregeln)
├── start.sh                   # Einstiegspunkt: serve | static | check
├── requirements-base.txt       # Basis-Abhängigkeiten (FastAPI, PyYAML, Pillow, …, ohne flash-attn)
├── requirements-ai.txt         # KI-Abhängigkeiten (torch cu128, safetensors, …)
├── app/                       # Python-Backend (FastAPI)
│   ├── main.py                # API-Endpunkte, Projektverwaltung, Masken, Export-Verwaltung
│   ├── hardware.py            # Hardware-Profil-Auflösung (config/profiles.yaml + DOCU_PROFILE)
│   ├── render_export.py       # Video-Export aus PNG-Frames (Encoder-Auswahl, Loop-Modi)
│   └── workers/               # KI-Jobs als Subprozess-Workers (VRAM/RAM-freigabe)
│       ├── depth_worker.py    # Tiefenschätzung (Backend: auto | dummy | da3)
│       ├── sam_worker.py      # SAM-2.1-Segmentierung (points/box, multimask)
│       └── inpaint_worker.py  # LaMa-Inpainting für den Hintergrund
├── config/
│   └── profiles.yaml          # Geräteprofile: museum | workstation | cpu_fallback
├── web/                       # Statisches Frontend (ohne CDN, ohne Build)
│   ├── index.html             # Kiosk-Oberfläche
│   ├── app.js                 # UI-Logik, API-Aufrufe, State
│   └── vector-paths.js        # Vektor-Masken-Editing (Pfade zeichnen/bearbeiten)
├── third_party/                # Vendored Upstream-Quellen (Referenz, nicht editieren)
│   ├── depth-anything-3/      # Depth Anything 3 (eigenes Git-Repo)
│   └── sam2/                  # SAM 2 (eigenes Git-Repo)
├── projects/                  # Laufzeit-Daten: je Projekt ein Ordner (nicht versionieren)
├── exports/                   # Fertige Export-Videos (nicht versionieren)
├── models/                    # Modell-Caches: models/hf (HF_HOME), models/torch (TORCH_HOME)
└── .venv/                     # Python-Venv (nicht suchen/lesen)
```

## Datenmodell pro Projekt (`projects/<id>/`)

| Datei | Inhalt |
|---|---|
| `project.json` | Metadaten + State (Schema: `assets`, `cutout`, `effects`, `keyframes`, `vector_mask`), wird **atomar** geschrieben (tmp + `os.replace`) |
| `original.<ext>` | Unverändertes Upload-Original |
| `work.png` | Arbeitsbild (EXIF-korrigiert, longest edge ≤ `max_work_px`) |
| `stage.png` | Hochauflösende Variante (longest edge ≤ `max_stage_px`) |
| `depth_16bit.png` | Tiefenkarte (worker) |
| `mask.png`, `mask_base.png` | Aktive Maske bzw. Vektor-Rasterbasis |
| `mask_<n>.png` | SAM-Kandidatenmasken (flach im Projektordner) |
| `bg_clean.png` | Inpaint-Ergebnis (Hintergrund ohne Motiv) |

## API-Überblick (`app/main.py`, gemountet unter `/`)

- `GET /api/hardware` – aufgelöstes Profil
- `GET|POST /api/projects` – Projektliste anlegen (Bild-Upload)
- `GET|PUT /api/projects/{id}` – `project.json` lesen/aktualisieren (Deep-Merge, validierte Assets)
- `GET /api/projects/{id}/files/{filename}` – Projektdatei ausliefern (pfadgesichert)
- `POST /api/projects/{id}/depth` – Tiefen-Schätzung (Worker-Subprozess)
- `POST /api/projects/{id}/segment`, `POST .../mask/vector`, `POST .../mask/morph`, `POST .../mask/select`, `DELETE .../mask` – Masken-Pipeline
- `POST /api/projects/{id}/inpaint` – LaMa-Hintergrund
- `POST /api/projects/{id}/export-selftest`, `.../export/start`, `.../export/{id}/frame/{index}`, `.../export/{id}/finish`, `DELETE .../export/{id}` – Video-Export
- `GET /api/exports/{filename}` – fertiges Video als Download

GPU-Jobs laufen unter Geräte-Locks (`_device_lock`): im Museum-Profil bzw. bei `single_gpu_job_lock` ein globales Lock, sonst pro Gerät.

## Konfiguration

- `config/profiles.yaml`: drei Profile – `museum` (1× RTX 2000 Ada, `execution_mode: subprocess`), `workstation` (HP Z8 G4, 2× Quadro RTX 6000, `warm_worker`, `cuda:0` interaktiv / `cuda:1` Batch), `cpu_fallback`.
- Auswahl: `app/hardware.py`, Override via Umgebungsvariable `DOCU_PROFILE`; optionale `.env`-Datei wird von `start.sh` geladen (`DOCU_PORT`, `DOCU_HOST`).
- Standard-Ports: `8091`, Host `127.0.0.1`.

## Start & Betrieb

```bash
./start.sh serve    # FastAPI/Uvicorn (Hauptbetrieb)
./start.sh static   # Nur statische Stage-Vorschau von web/
./start.sh check    # Hardware-Check (python3 -m app.hardware)
```

Venv anlegen: `uv venv .venv --python /usr/bin/python3.12 && uv pip install --python .venv/bin/python -r requirements-base.txt` (KI-Zusatz: `requirements-ai.txt`).

## Harte Constraints (Kurzform, Quelle: AGENTS.md)

- `float16` als CUDA-Standard; `bf16` nur ab Compute Capability ≥ 8.0, `fp8` nur ab ≥ 8.9. Kein `flash-attn` (PyTorch SDPA).
- Video-Export: `h264_nvenc` Default, Fallback `libx264`; `av1_nvenc` nur bei erkannter Unterstützung.
- Offline-First: `HF_HUB_OFFLINE=1`, keine CDNs/Webfonts/Cloud-APIs, `web/vendor/` lokal.
- Kein `systemd` (MX Linux, XFCE/SysVinit); Daten atomar schreiben (Kiosk-Ausfallsicherheit).
- Task-Limits für Edits: max. 1–2 Dateien pro Aufgabe; keine Refactorings außerhalb des Auftrags.
