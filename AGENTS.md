# docu-motion – Projektregeln

Hinweis: Globale Regeln (Offline-First, Datenminimierung, relative Pfade, `locales/`) gelten weiter und werden hier nicht wiederholt.

## Hardware-Ziele (Dual-Profil, konfigurierbar in `config/profiles.yaml`)
- **`museum`**: Linux, 1× RTX 2000 Ada (`sm_89`, 16 GB VRAM), 16 GB System-RAM.
  - `execution_mode: subprocess` (VRAM/RAM nach jedem Job vollständig freigeben).
  - Kein `FLUX.1 Fill` (RAM-Limit). Standard: `DA3MONO-LARGE` + `SAM 2.1` + `LaMa`/`OpenCV`.
- **`workstation`**: HP Z8 G4 (Ubuntu 26.04 LTS), 2× Quadro RTX 6000 (`sm_75`, je 24 GB VRAM + NVLink), 64 GB RAM.
  - `execution_mode: warm_worker`; `cuda:0` (interaktiv) und `cuda:1` (Batch / optionales `FLUX.1 Fill`) getrennt ansteuern – NVLink in PyTorch nicht als einzelnen 48-GB-Pool voraussetzen.
- Override jederzeit über Umgebungsvariable `DOCU_PROFILE=museum|workstation|cpu_fallback`.

## Harte Tech-Constraints
- **Präzision:** `float16` als gemeinsamer CUDA-Standard. Turing (`sm_75`) hat kein natives `bf16` oder `fp8` – `bf16` nur bei `compute_cap >= 8.0`, `fp8` nur bei `>= 8.9` erlauben.
- **Attention:** Kein `flash-attn` in `requirements-base.txt` aufnehmen (PyTorch `SDPA` verwenden). *(Betrifft nur diese Python-App, nicht LM Studio.)*
- **Video-Export:** `h264_nvenc` als Standard mit automatischem Fallback auf `libx264`. `av1_nvenc` nur nutzen, wenn `app/hardware.py` ihn erkennt.
- **Offline-Betrieb:** Keine externen CDNs, Webfonts oder Cloud-APIs in `web/`. Libraries liegen unter `web/vendor/`. `HF_HUB_OFFLINE=1` respektieren; bei `LaMa` `safetensors`/ONNX statt Pickle-Dateien bevorzugen.
- **Init-neutral:** Keine harte `systemd`-Abhängigkeit; alles läuft über Python-`venv` + `start.sh`.
- **Datenmodell:** Alle Pfade in `project.json` relativ zum Projektordner halten (portabel zwischen Z8 und Museum).

## Arbeitsregeln für OpenCode + LM Studio (`qwen/qwen4-35b-a3b`)
- **Task-Limit:** Maximal **1–2 Dateien pro Aufgabe** anfassen. Keine ungefragten Refactorings in anderen Modulen.
- **Edits:** Gezielte `oldString`/`newString`-Änderungen; keine Dateien komplett neu schreiben, wenn eine Punktänderung genügt.
- **Retry-Limit:** Maximal **2 fehlgeschlagene Versuche** am selben Fehler. Danach stoppen und Ursache, relevante Logzeile sowie nächsten sinnvollen Schritt melden (keine Endlos-Loops).
- **Kontexthygiene:** Niemals `projects/`, `models/`, `.venv/`, `exports/` oder `web/vendor/` durchsuchen oder einlesen.
- **Verifikation:** Nach Backend-Änderungen gezielt nur das betroffene Modul testen (z. B. `python3 -m app.hardware`).
- **Offene Unklarheiten:** Bei fehlenden Schnittstellen oder Widersprüchen kurz nachfragen statt raten.
