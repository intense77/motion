# docu-motion – Audit-Roadmap

Stand: 2026-12-29 · Basis: Vollständiges Code-Audit (`app/`, `config/`, `web/`, `start.sh`, `AGENTS.md`, `struktur.md`).

Status-Legende: `✅` erledigt · `🟡` teilweise erledigt · `⬜` offen

Alle Arbeitspakete sind so geschnitten, dass sie gemäß `AGENTS.md` jeweils in **1–2 Dateien** isoliert umgesetzt und gezielt verifiziert werden können.

---

## ✅ Phase 1: Kritische Bugfixes & Konsistenz (Priorität: Hoch · Commit `6e6cc8e`)

### ✅ 1.1 Vektorpfad-Darstellung & CSS-Styling reparieren
- **Problem:**
  1. `web/vector-paths.js`: `toCanvasPx()` übernimmt `sharp` nicht -> spitze Ecken werden im Canvas nie als Rauten gezeichnet und in `traceClosedPath()` trotzdem abgerundet (abweichend vom Backend).
  2. `web/vector-paths.js`: Fallback-Name `'Pfad ' + paths.length + 1` erzeugt `'Pfad 01'`, `'Pfad 11'` statt `'Pfad 1'`, `'Pfad 2'`.
  3. `web/vector-paths.js` nutzt Klassen wie `vector-path-row` / `mode-badge`, während `web/index.html` `.vector-path-item` / `.vector-path-badge` stylt.
- **Betroffene Dateien:** `web/vector-paths.js`, `web/index.html`
- **Verifikation:** Pfad zeichnen, Punkt per Doppelklick auf spitz umschalten (Raute + harte Ecke sichtbar), Pfadliste im Sidebar prüfen.

### ✅ 1.2 `av1_nvenc`-Support im Exporter ergänzen (Museum-Profil / Ada `sm_89`)
- **Problem:** `config/profiles.yaml` und `app/hardware.py` geben `av1_nvenc` frei, `app/render_export.py` wirft aber `ValueError` (kein Fallback auf `libx264`, da nur `RuntimeError` gefangen wird).
- **Maßnahme:** `av1_nvenc` in `_NVENC_ENCODERS` aufnehmen (oder bei unbekanntem Encoder sauber auf `fallback_encoder` zurückfallen).
- **Betroffene Dateien:** `app/render_export.py`
- **Verifikation:** `.venv/bin/python -m app.render_export --selftest --output /tmp/dm_test.mp4`

### ✅ 1.3 Dilate-Radius zwischen Inpaint-Worker und Live-Vorschau angleichen
- **Problem:** `app/workers/inpaint_worker.py` nutzt `cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (dilate, dilate))` (Durchmesser = `dilate`, Radius ≈ `dilate/2`), während die Live-Vorschau in `web/app.js` `dilate` als Radius behandelt (Vorschau wirkt doppelt so breit wie das Ergebnis).
- **Maßnahme:** Kernelgröße auf `2 * dilate + 1` umstellen (analog zu `morph_mask` in `app/main.py`) und Doku/Slider-Range prüfen.
- **Betroffene Dateien:** `app/workers/inpaint_worker.py`
- **Verifikation:** `.venv/bin/python -m app.workers.inpaint_worker --help` + Testlauf mit bekanntem `dilate`-Wert.

### ✅ 1.4 `PUT /api/projects/{id}`: `null`-Assets & `device`-Validierung korrigieren
- **Problem:**
  1. `_sanitize_asset_name(None)` liefert den String `"null"` statt `None` zu belassen bzw. zu entfernen.
  2. `device` aus dem JSON-Body in `/depth`, `/segment`, `/inpaint` wird ungeprüft an Subprozesse durchgereicht.
- **Maßnahme:** `None` in `assets` sauber als `None` behalten (oder entfernen); `device` gegen `set(PROFILE.devices) | {"cpu"}` validieren (sonst HTTP 400).
- **Betroffene Dateien:** `app/main.py`
- **Verifikation:** Gezielte API-Requests mit `{"assets": {"depth": null}}` und ungültigem `device`.

### ✅ 1.5 `projectDirty`-Tracking & Standardwerte im Frontend vereinheitlichen
- **Problem:**
  1. Änderungen an Cutout-Slidern, Cutout-Overlay-Drag, Dauer, `handheld` und Presets setzen `projectDirty` nicht.
  2. `btn-export-json` exportiert `vector_mask`, `name` und Layer-Assets nicht vollständig.
  3. Default-Werte (`cutout`, `fgLift`, `bgFillDepth`) weichen leicht zwischen `app/main.py` und `web/app.js` ab.
  4. Doppelter `/api/hardware`-Abruf beim Start (`initBackend` + `setupExportEncoderOptions`).
- **Betroffene Dateien:** `web/app.js` (optional `app/main.py` für Default-Abgleich)
- **Verifikation:** Im Browser Cutout/Preset ändern -> Badge „● Ungespeichert“ erscheint; Netzwerk-Tab zeigt nur 1× `/api/hardware`.

---

## ✅ Phase 2: Robustheit, Sicherheit & Kiosk-Betrieb (Priorität: Hoch–Mittel · Commit `3fd56cd`)

### ✅ 2.1 Subprozess-Timeouts & sichere atomare Writes im Backend
- **Problem:**
  1. `await proc.communicate()` bei `depth_worker`, `sam_worker`, `inpaint_worker` hat kein Timeout – ein hängender CUDA-Worker blockiert `_device_lock` dauerhaft.
  2. `_atomic_write_json` sowie `mask.png.tmp` / `mask_base.png.tmp` nutzen feste Temp-Namen statt eindeutiger Namen (`uuid4`), was bei parallelen Requests zu Race Conditions führt.
- **Maßnahme:** Konfigurierbares Timeout (`asyncio.wait_for`, z. B. 300 s) inkl. `proc.kill()` im Timeout-Fall; eindeutige Temp-Dateinamen + Pro-Projekt-`asyncio.Lock` für `project.json`-Updates.
- **Betroffene Dateien:** `app/main.py`
- **Verifikation:** Simulierter Worker-Timeout gibt Lock sauber frei; parallele `PUT`-Requests korrumpieren `project.json` nicht.

### ✅ 2.2 Upload-Limit & Aufräumen verwaister Export-Ordner
- **Problem:**
  1. `POST /api/projects` liest komplette Uploads ohne Größenlimit in den RAM (Risiko auf `museum` mit 16 GB RAM).
  2. Abgebrochene Exports (Tab geschlossen/Crash) hinterlassen `_export_<id>/`-Ordner mit potenziell Hunderten PNG-Frames dauerhaft auf der Platte.
- **Maßnahme:** Konfigurierbares Upload-Limit (z. B. 64 MB) mit HTTP 413; beim App-Start (Lifespan) verwaiste `_export_*`-Ordner älter als z. B. 24 h automatisch bereinigen.
- **Betroffene Dateien:** `app/main.py`
- **Verifikation:** Übergroßer Upload -> HTTP 413; Dummy-`_export_*`-Ordner mit altem mtime wird beim Start entfernt.

### ✅ 2.3 Projekt- und Export-Verwaltung (Löschen / Übersicht)
- **Problem:** Im Kiosk- und Dauereinsatz wachsen `projects/` und `exports/` unbegrenzt; es gibt weder `DELETE /api/projects/{id}` noch eine Liste/Löschfunktion für `exports/`.
- **Maßnahme:** Endpunkte `DELETE /api/projects/{project_id}`, `GET /api/exports` und `DELETE /api/exports/{filename}` ergänzen (pfadgesichert, Lock-bewusst) und im UI sparsam anbinden.
- **Betroffene Dateien:** `app/main.py`, später `web/index.html` + `web/app.js`
- **Verifikation:** Projekt anlegen und löschen; Export auflisten und löschen.

---

## ✅ Phase 3: Hardware-Profile & KI-Pipeline vervollständigen (Priorität: Mittel · Commit `a74c222`)

### ✅ 3.1 `models_dir` in allen Workern einheitlich aus `hardware.py` auflösen
- **Problem:** Nur `depth_worker.py` liest `profile.models_dir`; `sam_worker.py` und `inpaint_worker.py` hardcoden `REPO_ROOT / "models"`.
- **Maßnahme:** Einheitliche Auflösung über `resolve_profile().models_dir` (mit Fallback auf `REPO_ROOT / "models"`).
- **Betroffene Dateien:** `app/workers/sam_worker.py`, `app/workers/inpaint_worker.py`
- **Verifikation:** CLI-Testlauf beider Worker mit `--help` und lokalem Modellpfad.

### ✅ 3.2 LaMa-Inpainting: ONNX-Support & OpenCV-Fallback (Offline / Museum)
- **Problem:** `AGENTS.md` bevorzugt `safetensors`/ONNX statt Pickle-Dateien für LaMa und nennt `LaMa`/`OpenCV` für `museum`. Aktuell unterstützt `inpaint_worker.py` ausschließlich TorchScript (`big-lama.pt`) und bricht ohne Modell mit Exit-Code 2 ab.
- **Maßnahme:** Optionales `--backend auto|lama_onnx|lama_ts|opencv` in `inpaint_worker.py` (analog zu `depth_worker.py`): ONNX-Session bevorzugt, TorchScript als Bestandspfad, `cv2.inpaint` (Telea/NS) als leichter Offline-Fallback.
- **Betroffene Dateien:** `app/workers/inpaint_worker.py`
- **Verifikation:** `.venv/bin/python -m app.workers.inpaint_worker ... --backend opencv` + Bestandstest mit `big-lama.pt`.

### ✅ 3.3 `workstation`-Profil: `warm_worker` & Dual-GPU (`cuda:0` / `cuda:1`)
- **Problem:** `config/profiles.yaml` definiert `execution_mode: warm_worker`, `keep_models_warm: true` und `batch_device: "cuda:1"` für die Z8 G4, im Backend laufen jedoch alle Jobs als kalter Subprozess auf `cuda:0`.
- **Maßnahme:**
  1. Langlebige Worker-Prozesse (stdin/stdout-JSON-Lines oder lokaler IPC-Channel) für `execution_mode == "warm_worker"`, während `museum` strikt bei `subprocess` bleibt.
  2. Optionales Routing schwerer/Batch-Jobs (z. B. High-Res `stage`-Inpaint, später optional `FLUX.1 Fill` via `requirements-flux.txt`) auf `PROFILE.batch_device` (`cuda:1`).
- **Betroffene Dateien:** Neues Modul `app/worker_pool.py` + Integration in `app/main.py`
- **Verifikation:** Messung der Ladezeit beim 2. Aufruf auf `workstation` vs. vollständige VRAM-Freigabe auf `DOCU_PROFILE=museum`.

---

## 🟡 Phase 4: Tests, Modularisierung & Projekt-Hygiene (Priorität: Mittel–Niedrig · Commit `71dd173`)

### ✅ 4.1 Automatisierte Test-Suite (`tests/`) aufbauen
- **Problem:** Keine automatisierten Tests vorhanden – Regressionen in Validierung, Path-Traversal-Schutz, Loop-Mathematik oder Profilauflösung werden nur manuell bemerkt.
- **Maßnahme:** Schlanke `pytest`-Suite (läuft offline, ohne GPU/Modelle mit `dummy`-Backend und `TestClient`):
  - `tests/test_hardware.py` (Profile `museum`/`workstation`/`cpu_fallback`, `sm_75` vs. `sm_89`, Encoder-Fallback)
  - `tests/test_render_export.py` (`compute_loop_frame_count`, `encode_frame_dir`-Fallback)
  - `tests/test_api.py` (Upload, Path-Traversal-Abwehr, `PUT` mit `null`-Assets, Vektor-Masken v1/v2, Export-Flow)
- **Betroffene Dateien:** `tests/` (neu)
- **Verifikation:** `.venv/bin/pytest -q`

### ⬜ 4.2 `app/main.py` und `web/app.js` schrittweise entkoppeln
- **Problem:** `app/main.py` (1.631 Zeilen) und `web/app.js` (3.281 Zeilen) bündeln viele Verantwortlichkeiten in Einzeldateien, was gezielte Edits erschwert.
- **Maßnahme (inkrementell, nach Bedarf):**
  - Backend: FastAPI-Router aufteilen (`app/routers/projects.py`, `app/routers/masks.py`, `app/routers/export.py`, `app/storage.py`).
  - Frontend (nach Vorbild von `web/vector-paths.js`): ES-Module ohne Build-Step auslagern (`web/api.js`, `web/stage.js`, `web/export.js`, `web/selection.js`).
- **Verifikation:** Smoke-Test aller API-Routen und Stage-Vorschau im Browser.

### 🟡 4.3 Kleinere Hygiene- & Konfigurations-Punkte
- ✅ Untracked Dummy-Datei `Leeres Dokument.txt` entfernen und `struktur.md` + `roadmap.md` einchecken.
- ✅ Port in `app/main.py` (`__main__`: `8092`) an `start.sh` (`8091`) angleichen.
- ⬜ Falls Mehrsprachigkeit geplant ist (Verweis auf `locales/` in `AGENTS.md`): UI-Strings zentral auslagern; andernfalls Hinweis in `AGENTS.md` präzisieren.

---

## ✅ Phase 5: UI/UX für weniger technikaffine Personen & Funktions-Feinschliff (Priorität: Hoch–Mittel · Commit `75f1723`)

Ziel: Die technisch bereits sehr starke Engine so verpacken, dass auch Museumsmitarbeitende, Archivar:innen oder Redakteur:innen ohne Vorwissen in 3–4 klaren Schritten zum fertigen Video kommen.

### ✅ 5.1 Alltagssprache, aufgeräumter Kopfbereich & Experten-Accordion
- **Problem:** Der Sidebar-Kopf zeigt Entwickler-Infos (`Three.js-Stage`, `warm_worker`, `h264_nvenc`); Slider zeigen rohe Shader-Floats (`0.065 · 30 %`); Fachbegriffe wie `2.5D-Parallax`, `DoF`, `CRF/CQ`, `Keyframe`, `project.json` wirken abschreckend.
- **Maßnahme:**
  - Kopfbereich auf einfachen Ampel-Status reduzieren (`● Bereit` / `● Offline-Modus`) und technische Systeminfos in ein eingeklapptes `<details>Systeminfo</details>` verschieben.
  - Slider-Anzeigen für Laien auf verständliche Prozent- oder Stufenwerte (`30 %`) vereinfachen.
  - Export-Qualität als einfaches Dropdown (**Hoch / Standard / Kompakt**) statt invertiertem `CRF/CQ`-Zahlenfeld; Encoder, CRF und `project.json`-Export in ein `<details>Experten-Optionen</details>` verschieben.
- **Betroffene Dateien:** `web/index.html`, `web/app.js`
- **Verifikation:** Durchgang aller 4 Tabs im Browser ohne Fachjargon im Hauptfluss.

### ✅ 5.2 Geführter Ablauf (Modus zuerst, Kontext-Sichtbarkeit, „Weiter →“ & Checkliste)
- **Problem:** Die Wahl des Darstellungsmodus (`Dokument` vs. `Foto-3D`) steht ganz unten in Tab 1, obwohl sie bestimmt, ob Tiefe & Freistellen überhaupt nötig sind. Es fehlt ein sichtbarer Fortschritt („Was ist erledigt, was fehlt noch?“) und ein „Weiter“-Button zum nächsten Tab.
- **Maßnahme:**
  - Moduswahl („Dokument hervorheben“ vs. „Foto räumlich bewegen“) nach oben in Tab 1 direkt unter die Bildauswahl ziehen; im Dokumenten-Modus die Foto-KI-Blöcke (Tiefe, Freistellen) automatisch einklappen/ausblenden.
  - Kleine Status-Checkliste im Kopfbereich oder Tab 1 (`✓ Bild`, `✓ Tiefe`, `○ Motiv`, `○ Hintergrund`) + „Weiter zu Schritt 2 →“-Buttons am Tab-Ende.
- **Betroffene Dateien:** `web/index.html`, `web/app.js`
- **Verifikation:** Modus wechseln -> nicht benötigte KI-Blöcke verschwinden; Schritt-für-Schritt-Durchlauf ohne Scroll-Suche.

### ✅ 5.3 Direktspeichern / Auto-Save & Drag-and-Drop-Upload
- **Problem:** Das Badge `● Ungespeichert` ist oben sichtbar, der zugehörige Button „Projekt auf Server speichern“ liegt aber versteckt in Tab 4. Bild-Upload erfordert 2 getrennte Schritte (Datei wählen + Button klicken) ohne Drag & Drop.
- **Maßnahme:**
  - Klickbaren „Speichern“-Button direkt neben `● Ungespeichert` in die Sticky-Leiste setzen (oder optionales Auto-Save nach 2 s Inaktivität).
  - Drag-&-Drop-Zone für Bilder direkt in Tab 1 (und auf der leeren Bühne) mit direktem Anlegen des Projekts.
- **Betroffene Dateien:** `web/index.html`, `web/app.js`
- **Verifikation:** Bild per Drag & Drop ablegen -> Projekt wird angelegt; Änderung in Tab 2 direkt über Sticky-Header speicherbar.

### ✅ 5.4 Einfacherer Auswahl-Modus (Freistellen) & Bühnen-Bedienung
- **Problem:** Das `Motiv freistellen`-Fieldset enthält 15+ Steuerelemente auf einmal; auf der Auswahl-Bühne fehlt ein direkter „Fertig“-Button. In der 3D-Vorschau fehlen Zoom-Buttons (`+`/`−`), „Start ↔ Ende tauschen“ und `Leertaste` für Play/Pause.
- **Maßnahme:**
  - Freistell-Bereich auf den 3-Schritt-Kern straffen (`Auswahl öffnen` → `Motiv freistellen` → `Hintergrund auffüllen`); Feinwerkzeuge (Vektorpfad, Maskenfarbe, Ansicht, Morph, Dilate/Feather) in ein aufklappbares „Feinkorrektur“-Panel legen.
  - Schwebende Aktionsleiste direkt auf `#select-overlay` (`Fertig / Zurück zur 3D-Vorschau`, `Rückgängig`).
  - `Leertaste` für Play/Pause, Button **„Start ↔ Ende tauschen“** in Tab 2 und kompakte Zoom-/Reset-Buttons auf der Bühne.
- **Betroffene Dateien:** `web/index.html`, `web/app.js`
- **Verifikation:** Tastatursteuerung (`Space`, `Esc`), Start/Ende tauschen und Freistell-Flow im Browser prüfen.

### ✅ 5.5 Projekt- & Export-Verwaltung im UI (Anbindung an Phase 2.3)
- **Problem:** Die Backend-Endpunkte `DELETE /api/projects/{id}`, `GET /api/exports` und `DELETE /api/exports/{filename}` sind im Frontend noch nicht angebunden. Nach dem Export erscheint nur ein unscheinbarer Text-Link `Download` ohne Video-Vorschau.
- **Maßnahme:**
  - Projekt löschen (mit Bestätigung) und Umbenennen direkt bei der Projektauswahl ergänzen.
  - Fertigen Export prominent als Download-Button + eingebetteten `<video controls>`-Player anzeigen sowie eine kompakte Liste bisheriger Exports (Abspielen / Herunterladen / Löschen) in Tab 4 einbinden.
  - Browser-`confirm()`-Dialoge mittelfristig durch eigene, Kiosk-taugliche Inline-Bestätigungen ersetzen.
- **Betroffene Dateien:** `web/index.html`, `web/app.js`
- **Verifikation:** Projekt im UI löschen; Export-Liste wird geladen, Video lässt sich direkt im Browser abspielen und löschen.

---

## ✅ Phase 6: Masken-Workflow, Echtzeit-SAM & Kantenqualität (Priorität: Hoch · Commit `017129c`)

Ziel: Schnellere, präzisere und für Laien mühelose Freistellung – optimiert für sowohl **Workstation (2× Quadro RTX 6000, 64 GB RAM)** als auch **Museum (1× RTX 2000 Ada 16 GB, 16 GB RAM)**.

### ✅ 6.1 SAM-Embedding-Cache, `mask_input`-Logits & Sofort-Vorschau bei Klick
- **Problem:** `predictor.set_image(rgb)` (~85–90 % der SAM-Rechenzeit) läuft bei jedem Korrektur-Klick erneut; `mask_input=None` ignoriert vorherige Logits; Nutzer müssen nach jedem Punkt manuell „Motiv freistellen“ klicken.
- **Maßnahme:**
  - In `app/workers/sam_worker.py`: Image-Embedding pro `(input_path, mtime, size)` im Prozess cachen (`embedding_reused: true`) sowie Low-Res-Logits (`256×256`, `mask_logits.npy`) speichern und bei Folge-Klicks als `mask_input` übergeben.
  - In `app/main.py` & `app/worker_pool.py`: `use_prev_mask` durchreichen, Kandidaten-Logits bei `mask/select` mitkopieren, Logits bei `DELETE /mask` bereinigen, `evict()` / `POST /api/mask/session/close` bereitstellen.
  - In `web/index.html` & `web/app.js`: Option „Sofort aktualisieren bei Rahmen / Klick“ (Default aktiv) -> Box-Loslassen oder `+`/`−`-Punkt löst direkt `/segment` aus.
- **Betroffene Dateien:** `app/workers/sam_worker.py`, `app/worker_pool.py`, `app/main.py`, `web/index.html`, `web/app.js`
- **Verifikation:** Unit-Tests für Logit-Dateien/Cleanup + 2. Segment-Klick auf Workstation meldet `embedding_reused: true`.

### ✅ 6.2 Pinsel / Radiergummi, Zoom & Pan und Freistell-Vorschau im Auswahl-Modus
- **Problem:** Kein Zoom/Pan auf `#select-overlay` für feine Details, kein intuitiver Pinsel (`+`/`−`) für kleine Randpatzer, keine Vorschau „Motiv freigestellt vor dunklem Hintergrund / Schachbrett“ und kein „Auswahl umkehren“.
- **Maßnahme:**
  - Zoom & Pan (Mausrad / `+`/`−`, Leertaste+Ziehen) im Auswahl-Overlay.
  - Pinsel-Werkzeug (`+` hinzufügen / `−` radieren, Größenregler) mit `POST /api/projects/{id}/mask/paint` sowie 1-Klick „Auswahl umkehren“ (`POST /api/projects/{id}/mask/invert`).
  - Ansichtsmodus „Freigestellt (dunkel)“ im Auswahl-Overlay.
- **Betroffene Dateien:** `app/main.py`, `web/index.html`, `web/app.js`
- **Verifikation:** Pinselstrich & Invertieren im Overlay + Reload-Persistenz prüfen.

### ✅ 6.3 1-Klick-Workflow: „Hauptmotiv automatisch erkennen“ & „Fertig & Hintergrund füllen“
- **Problem:** Nutzer müssen immer manuell eine Box ziehen und anschließend separat „Hintergrund auffüllen“ starten.
- **Maßnahme:**
  - Wenn `depth_16bit.png` existiert: `POST /api/projects/{id}/segment/auto` leitet aus dem Vordergrund-Cluster der Tiefenkarte automatisch Start-Box/Punkte für SAM 2.1 ab (0 MB extra VRAM).
  - Schwebender Button „Fertig & Hintergrund auffüllen“ auf `#select-overlay` schließt die Auswahl und stößt LaMa direkt an (auf Z8 optional `target="stage"` auf `cuda:1`).
- **Betroffene Dateien:** `app/main.py`, `web/index.html`, `web/app.js`
- **Verifikation:** 1-Klick Auto-Vorschlag auf Bild mit Tiefenkarte + nahtloser Übergang in 3D-Ansicht.

### ✅ 6.4 Kantenqualität: Guided Filter (Edge-Aware Matting) & Halo-Schutz
- **Problem:** Harte Binarisierung + `MORPH_CLOSE (5 px)` schließt feine Zwischenräume und erzeugt beim Hochskalieren von `work.png` auf `stage.png` leichte Treppen oder helle Randsäume.
- **Maßnahme:**
  - Schneller OpenCV/NumPy Guided Filter (< 30 ms CPU, 0 MB VRAM) entlang der Maskenkante gegen das RGB-Bild (optional in `stage.png`-Auflösung).
  - Dezente Farbsaum-Unterdrückung am äußeren Rand im `FG_FRAG`-Shader.
- **Betroffene Dateien:** `app/workers/sam_worker.py`, `web/app.js`
- **Verifikation:** Visueller Vergleich an kontrastreichen Kanten (Gebäude/Himmel, Bäume) auf Z8 und Museum.

---

## 🟡 Phase 7: KI-Modell-Stack optimieren & erweitern (Priorität: Hoch–Mittel · Commit `9a09691`, 7.5 optional)

Ziel: Bestehenden Kern-Stack (`DA3MONO-LARGE` + `SAM 2.1` + `LaMa`) gezielt auf Schärfe und Kantenqualität trimmen und nur dort um schlanke, offline-fähige, Turing-/Ada-kompatible Modelle erweitern, wo Archiv-/Museumsfotos sichtbar profitieren (`FLUX.1 Fill` für `sm_75` und `SAM 3` werden bewusst zugunsten praxisnäherer Alternativen zurückgestellt).

### ✅ 7.1 Profil-Bereinigung & Quick-Wins (`DA3` `process_res` + `SAM 2.1` Profil-Präferenz)
- **Maßnahme:**
  1. `config/profiles.yaml` & `app/hardware.py`: `depth_process_res` (`504` auf `museum`, `756` auf `workstation`, `504` auf `cpu_fallback`), `sam_variant_preference` (`base_plus` auf `museum`, `large` auf `workstation`), `inpaint_hq_backend` (`mat` / `none`) und `enable_sdxl_inpaint` ergänzen; `enable_sam3` / `enable_flux_fill` auf `false` (Rückwärtskompatibilität erhalten, kein `FLUX.1 Fill` auf Turing `sm_75`).
  2. `app/workers/depth_worker.py`: `--process-res` (Default aus Profil) an `DepthAnything3.inference(...)` durchreichen.
  3. `app/workers/sam_worker.py`: Profil-Präferenz (`sam_variant_preference`) bei der automatischen Checkpoint-Suche berücksichtigen.
- **Betroffene Dateien:**
  - Schritt A: `config/profiles.yaml`, `app/hardware.py`
  - Schritt B: `app/workers/depth_worker.py`, `app/workers/sam_worker.py`
- **Verifikation:** `.venv/bin/pytest tests/test_hardware.py` + CLI-/Modultest von `depth_worker` und `sam_worker`.

### ✅ 7.2 1-Klick-Freistellung & weiches Alpha mit `BiRefNet` (ONNX)
- **Maßnahme:**
  1. Schlanken Offline-Worker `app/workers/matting_worker.py` auf Basis von `BiRefNet` (ONNX Runtime, MIT-Lizenz, `models/birefnet/`) ergänzen – liefert 8-Bit-Alpha-Masken mit weichen Haar-/Baumkanten ohne Prompt (~2–3 GB VRAM, < 0,5 s, lauffähig auf `museum` & `workstation`).
  2. `POST /api/projects/{id}/segment/auto` nutzt `BiRefNet`, sofern lokal vorhanden, und fällt sonst auf die Tiefen-Heuristik + `SAM 2.1` zurück.
- **Betroffene Dateien:**
  - Schritt A: `app/workers/matting_worker.py` (neu)
  - Schritt B: `app/main.py`, `app/worker_pool.py`
- **Verifikation:** CLI-Test auf Porträt-/Baum-Foto (weiche Alpha-Kante ohne Halos) + Fallback-Test ohne Modell.

### ✅ 7.3 Schärferes Inpainting ohne Halluzinationen: `MAT` in `inpaint_worker.py`
- **Maßnahme:**
  1. `app/workers/inpaint_worker.py` um `--backend mat` (Mask-Aware Transformer, ONNX unter `models/mat/`) erweitern; `LaMa` bleibt schneller Standard.
  2. In `app/main.py` optional `quality=standard|hq` bei `POST /api/projects/{id}/inpaint` (`standard` = LaMa auf `interactive_device`, `hq` = `MAT` bzw. auf Workstation `batch_device` `cuda:1` mit höherem `max_side`, z. B. `2048`).
- **Betroffene Dateien:** `app/workers/inpaint_worker.py`, `app/main.py`
- **Verifikation:** Direktvergleich `LaMa` vs. `MAT` auf Foto mit großer verdeckter Architekturfläche (> 25 % Maskenanteil).

### ✅ 7.4 Optionaler Archiv-Upscaler (2× ONNX) für kleine historische Scans
- **Maßnahme:**
  1. Offline-Worker `app/workers/upscale_worker.py` (ONNX Runtime mit Tiling gegen RAM-/VRAM-Peaks auf `museum`, Modelle unter `models/upscale/`, z. B. `realesrgan-x2.onnx` / `swinir-x2.onnx`).
  2. `POST /api/projects/{id}/upscale` erzeugt eine 2×-`stage.png` bei unverändertem `original.*`; im UI nur bei kleinen Scans (< 1600 px) anbieten.
- **Betroffene Dateien:**
  - Schritt A: `app/workers/upscale_worker.py` (neu)
  - Schritt B: `app/main.py` (später `web/index.html` + `web/app.js`)
- **Verifikation:** 800×600-Scan -> `stage.png` 1600×1200, `original.*` unverändert, RAM-Peak auf `museum` prüfen.

### ⬜ 7.5 Optional (nur Workstation `cuda:1`): `SDXL Inpainting` (`fp16`) als Experten-Fallback
- **Maßnahme:** Nur umsetzen, falls `LaMa` + `MAT` bei extrem großen Lücken nicht ausreichen. Isolierter Worker `app/workers/sdxl_inpaint_worker.py` mit eigener `requirements-sdxl.txt`, strikt nur bei `enable_sdxl_inpaint: true` auf `cuda:1` (nativ `fp16` auf Turing `sm_75`, kein Offload), im UI klar als *„KI-Ergänzung (generativ)“* markiert.
- **Betroffene Dateien:** `app/workers/sdxl_inpaint_worker.py` (neu), `requirements-sdxl.txt` (neu)
- **Verifikation:** Laufzeit- und VRAM-Check auf `cuda:1` (< 8 s, < 12 GB VRAM in `fp16`).

---

## ✅ Phase 8: UI/UX-Feinschliff, Workflow-Reihenfolge & Vorlagen-System (Priorität: Hoch · 8.1+8.2 in `468b645`, 8.3+8.4 umgesetzt)

Ziel: Arbeitsfluss an die natürliche Denkweise von Redakteur:innen und Museumsmitarbeitenden anpassen – Vorlagen und Bildformat zuerst, kompakterer Kopfbereich, weniger Slider-Ballast und stärkere, in sich stimmige Effekt-Vorlagen.

### ✅ 8.1 Kompakter Sticky-Header, Upload entschlacken & Format früh wählen
- **Problem:**
  1. `.sidebar-sticky` belegt ~200–230 px Höhe (Titel, Untertitel, Status, `#mode-line`, Tabs, `#action-status`, `#dirty-bar`).
  2. In Tab 1 liegen Dropzone, manuelles `<input type="file">`, Projektname und „Projekt anlegen“ doppelt untereinander.
  3. Das Seitenverhältnis (`16:9` / `9:16` / `1:1`) steckt erst in Tab 4 (`Export`), obwohl es den Safe-Frame für die gesamte Kamera-Einrichtung in Tab 2 bestimmt.
- **Maßnahme:**
  - Titel, Ampel-Status und Speichern-Button in eine kompakte Kopfzeile legen; `#mode-line` entfernen; `#action-status` ausblenden, wenn leer.
  - Dropzone als alleinigen Haupt-Upload nutzen (Klick = Dateidialog, Drop = direkt anlegen); „Bild 2× schärfen“ kompakt in einer Bild-Info-Zeile anzeigen.
  - Format-Auswahl (`16:9`, `9:16`, `1:1`) nach Tab 1 (oder oben in Tab 2) vorziehen und mit `#export-resolution` synchron halten.
- **Betroffene Dateien:** `web/index.html`, `web/app.js`
- **Verifikation:** Format in Tab 1 auf `9:16` umstellen -> Safe-Frame aktualisiert sich sofort, Tab 4 übernimmt `1080×1920`; Sticky-Header spart sichtbar Platz.

### ✅ 8.2 Vorlagen-System überarbeiten, nach Tab 1 vorziehen & neue Effekt-Vorlagen
- **Problem (Code-Audit `applyPreset`):**
  1. Vorlagen sitzen erst in Tab 2 und überschreiben dort unangekündigt manuelle Einstellungen.
  2. `archivar` setzt `cutout.enabled = false`, aber `highlightEnabled = true` (inkonsistent) und setzt Look-Werte (`dof`, `grain`, `vignette`, `handheld`) nicht zurück.
  3. `siegel` hardcodet die Demo-Urkunden-Koordinaten (`x=0.635, y=0.61`) und zerstört bei echten Dokumenten einen bereits platzierten Fokus-Rahmen.
  4. Für `Foto mit 3D-Tiefe` gibt es nur 1 sehr dezentes Preset (`Doku-Fahrt`); stärkere Kino-/Ausstellungseffekte (z. B. echter seitlicher 3D-Schwenk oder Dolly-Zoom über animiertes `fov`) fehlen.
- **Maßnahme:**
  - Vorlagen nach Tab 1 (direkt unter *Darstellung*, passend zum Modus gefiltert/gruppiert) vorziehen.
  - Jede Vorlage setzt Kamera **und** Look vollständig und konsistent zurück.
  - `siegel` („Ausschnitt-Fokus“) behält einen vorhandenen Cutout-Rahmen bei und berechnet das Kamera-`target` dynamisch aus dessen Mitte.
  - Neue Vorlagen ergänzen:
    - **Foto-3D:** `Doku-Fahrt` (sanfter Push-In), `Porträt-Parallax` (deutlicher seitlicher 3D-Schwenk mit Vordergrund-Ablösung), `Tiefen-Sog (Dolly-Zoom)` (gegenläufige Distanz + `fov`-Fahrt), `Lebendes Bild` (subtiles Kiosk-Atmen für Endlosschleifen).
    - **Dokument:** `Dokument-Überflug` (schräger Tilt-Shift-Überflug ohne Kasten, konsistent ohne Highlight), `Ausschnitt-Fokus` (dynamisch auf den gewählten Rahmen).
- **Betroffene Dateien:** `web/index.html`, `web/app.js`
- **Verifikation:** Alle Vorlagen auf Demo-Urkunde und echtem 3D-Foto durchklicken -> sauberer Look-Reset, dynamischer Ausschnitt-Fokus, spürbarer Dolly-Zoom- und Parallax-Effekt.

### ✅ 8.3 Tab 2 & Tab 3 aufräumen (Kamera-Paare, Experten-Slider, Zeitleiste)
- **Maßnahme:**
  - Kamera-Block in Tab 2 paarweise gliedern (**Start:** `Ansehen` / `Übernehmen`; **Ende:** `Ansehen` / `Übernehmen`; darunter `Tauschen` / `Zurücksetzen`).
  - `X/Y/Breite/Höhe` (Dokument) und `Randschutz / Vordergrund betonen / Hintergrundtiefe` (3D) in zugeklappte `<details>`-Blöcke verschieben.
  - Dauer & Loop-Modus aus Tab 4 nach Tab 3 (`Look & Timing`) ziehen; `Start`/`Ende`-Labels am Scrub-Slider ergänzen; `Projekt speichern`-Fieldset in Tab 4 ins Backup-Accordion verschieben.
- **Betroffene Dateien:** `web/index.html`, `web/app.js`
- **Verifikation:** Durchlauf Tab 1–4 ohne überlange Scroll-Wege; `node --check web/app.js`.

### ✅ 8.4 Auswahl-Modus-Feinschliff & eigene Vorlagen speichern
- **Maßnahme:**
  - `Rückgängig`-Button direkt in `#select-floating-bar` auf der Bühne aufnehmen; Transportleiste unten im Auswahl-Modus visuell dimmen/sperren.
  - Optional: *Eigene Vorlage speichern / löschen* (über `localStorage` oder `config/presets.json`), damit Teams wiederkehrende Ausstellungs-Stile mit 1 Klick anwenden können.
- **Betroffene Dateien:** `web/index.html`, `web/app.js`
- **Verifikation:** Im Auswahl-Modus Punkt setzen und über die Bühnen-Leiste rückgängig machen; eigene Vorlage speichern, Seite neu laden und wieder anwenden.

---

## ✅ Phase 9: Historische Briefe & Dokument-Animationen (Perspektive · Priorität: Mittel–Niedrig)

Ziel: Den Dokument-Modus um 100 % originalgetreue, offline-fähige Brief- und Text-Animationen erweitern – ohne generative Halluzinationen, lauffähig auf `museum` und `workstation`.

### ✅ 9.1 Tinte-/Papier-Trennung & Zeitkarte (`handwriting_worker.py`)
- **Maßnahme:**
  1. Schlanken Offline-Worker `app/workers/handwriting_worker.py` (OpenCV/NumPy, 0 MB VRAM, optional `LaMa`/`MAT` bei starken Flecken/Falten) erstellen: trennt Tinte vom Papier (`ink_mask.png`), erzeugt authentisches leeres Originalpapier (`paper_clean.png`) und berechnet eine Graustufen-Zeitkarte (`reveal_map.png`) für zeilen- und wortweisen Schreibfluss (mit schrägem Schreibwinkel, optional auf einen gewählten Absatz/Ausschnitt begrenzt).
  2. API-Endpunkt `POST /api/projects/{id}/handwriting` (Parameter: `roi`, `sensitivity`, `angle`) ergänzt die relativen Asset-Pfade in `project.json`; Korrekturen bei durchscheinender Rückseitenschrift (Bleed-through) nutzen den Masken-Pinsel aus Phase 6.2.
- **Betroffene Dateien:**
  - Schritt A: `app/workers/handwriting_worker.py` (neu)
  - Schritt B: `app/main.py`
- **Verifikation:** CLI-Test auf historischem Brief-Scan -> `paper_clean.png` ohne Textartefakte, `reveal_map.png` steigt zeilenweise sauber an.

### ✅ 9.2 „Brief entsteht“-Shader, Vorlage & Schreib-Kamera
- **Maßnahme:**
  - Dokument-Shader in `web/app.js` um `uPaperClean`, `uRevealMap` und `uRevealProgress` (aus Timeline `t = 0..1`) erweitern – inkl. organischer Papierfaser-Kante, dezentem „feuchte Tinte“-Effekt an der Schreibfront und optionaler Kamera-Verfolgung entlang der Schreibposition.
  - Neue Dokument-Vorlage **„Brief entsteht“** sowie kompakte Regler (*Tinten-Empfindlichkeit*, *Kanten-Weichheit*, *optional Pfad-Reihenfolge für Unterschriften*) im UI ergänzen.
- **Betroffene Dateien:** `web/index.html`, `web/app.js`
- **Verifikation:** Demo-Brief animiert zeilenweise im Browser und im MP4-Export ohne Flackern; Rückkehr zu regulären Dokument-Vorlagen setzt Reveal sauber zurück.

### ✅ 9.3 Animiertes Hervorheben einzelner Zeilen, Worte & Passagen
- **Maßnahme:**
  - Animierte Dokument-Annotationen (Feder-Unterstreichung, Einkreisung, halbtransparenter Textmarker-Strich) entlang von Vektorpfaden (`web/vector-paths.js`) oder per Zeilen-/Wort-Auswahl einführen.
  - Zeitfenster (`start_t` / `end_t`), Stil (Tinte, Rotstift, Marker) und Stärke in `project.json` speichern und im Dokument-Overlay sowie Export synchron zur Timeline rendern.
- **Betroffene Dateien:** `web/vector-paths.js`, `web/app.js` (sowie `web/index.html` für kompakte Stil-Auswahl)
- **Verifikation:** Zeile unterstreichen und Wort einkreisen -> Animation läuft synchron im Scrub-Slider und im Export; Projekt nach Reload vollständig wiederhergestellt.

### ✅ 9.4 Optional: 3D-Papier-Animation („Brief faltet sich auf“)
- **Maßnahme:**
  - Segmentiertes 3D-Brief-Mesh in Three.js (z. B. dreifach gefalteter Brief) mit animierten Faltwinkeln entlang `t`, weichen Knick-Schatten und optionaler Rückseiten-Textur (Papier / Wachssiegel) als eigenständige Dokument-Vorlage.
- **Betroffene Dateien:** `web/app.js`, `web/index.html`
- **Verifikation:** Visuelle Prüfung von Faltkanten, Beleuchtung und Export in `16:9` und `9:16`.

---

## ✅ Phase 10: In-App-Hilfesystem & Lizenz-/Drittanbieter-Verzeichnis (Priorität: Mittel)

Ziel: Selbstständige Bedienung für Museums- und Archiv-Teams ohne externes Handbuch ermöglichen und alle Open-Source-/Modell-Lizenzen transparent und offline nachweisbar dokumentieren.

### ✅ 10.1 Offline-Hilfesystem & kontextsensitive Kurzhilfe im UI
- **Maßnahme:**
  - Kompakter `?`-Hilfe-Button im Kopfbereich öffnet ein aufgeräumtes Offline-Hilfe-Modal (4-Schritte-Schnellstart für *Dokument* & *Foto-3D*, Tastenkürzel wie `Leertaste`/`Esc`/Zoom, kurze Problemlösungen wie „Ränder sauberer freistellen“ oder „Ruckelfreier Loop“).
  - Optionale kleine `?`-Info-Popovers direkt an erklärungsbedürftigen Stellen (*Tiefe berechnen*, *Hintergrund auffüllen*, *Ping-Pong-Loop*, *Ausschnitt-Fokus*) – ohne die Sidebar zu überladen.
  - Inhalte zentral in einer leicht pflegbaren Offline-Struktur (z. B. `web/help.js` oder später `locales/`), ohne externe Links als Voraussetzung.
- **Betroffene Dateien:** `web/help.js` (neu), `web/index.html` (bzw. kleine Einbindung in `web/app.js`)
- **Verifikation:** Hilfe-Modal im Offline-Betrieb öffnen, alle Abschnitte durchklicken, `Esc` schließt Modal sauber.

### ✅ 10.2 Drittanbieter- & Lizenzverzeichnis (`THIRD_PARTY_LICENSES.md` + „Über & Lizenzen“-Dialog)
- **Maßnahme:**
  - Vollständiges Offline-Verzeichnis `THIRD_PARTY_LICENSES.md` (und/oder maschinenlesbares `config/licenses.json`) pflegen – gegliedert nach:
    1. **Frontend-Bibliotheken** (`web/vendor/`, z. B. Three.js)
    2. **Backend, Python-Pakete & System-Tools** (FastAPI, Uvicorn, PyTorch, OpenCV, ONNX Runtime, Pillow, FFmpeg inkl. Hinweis auf Codec-Lizenzen wie `libx264` vs. NVENC)
    3. **KI-Modelle & Gewichte** (`models/` & `third_party/`: `DA3MONO-LARGE`, `SAM 2.1`, `LaMa`, `BiRefNet`, `MAT`, optional Upscaler) mit Projektname, Lizenztyp, Urheberrechts- und Attribution-Hinweis.
  - Schlanker Endpunkt `GET /api/about` (liefert App-Info, aktives Hardware-Profil und die Lizenzliste) sowie Tab/Dialog **„Über & Lizenzen“** direkt im Hilfe-Modal anbinden.
- **Betroffene Dateien:**
  - Schritt A: `THIRD_PARTY_LICENSES.md` (neu) / `config/licenses.json` (neu)
  - Schritt B: `app/main.py`, `web/index.html` / `web/help.js`
- **Verifikation:** `GET /api/about` liefert gültiges JSON; Lizenz-Dialog zeigt alle Frontend-, Backend- und Modell-Komponenten offline vollständig an.

---

## ✅ Phase 11: Ausstellungs-Storytelling, Look & Kamera-Verfeinerung (Priorität: Mittel)

Ziel: Clips direkt in `docu-motion` ausstellungs- und sendefertig machen – mit Bildnachweisen, mehrstufigen Kamerafahrten, subtiler Atmosphäre und Vorher/Nachher-Vergleichen.

### ✅ 11.1 Titel, Untertitel & Quellenangabe (Bauchbinde / Bildnachweis)
- **Maßnahme:**
  - Optionale, typografisch saubere Text-Einblendung (Titel, Untertitel/Jahr, Quellenangabe; Position unten links/rechts/zentriert; sanftes Ein-/Ausblenden über `start_t` / `end_t`) direkt im Canvas-/Export-Rendering sowie in `project.json` speichern.
  - System-/Offline-Schriftarten (keine Webfonts), kontraststarke Lesbarkeit über dezente Hintergrund-Schattierung.
- **Betroffene Dateien:** `web/app.js`, `web/index.html`
- **Verifikation:** Bauchbinde in `16:9` und `9:16` anlegen -> Live-Vorschau, Reload-Persistenz und MP4-Export sind deckungsgleich.

### ✅ 11.2 Kamera-Zwischenpunkt (3-Punkt-Fahrt: Start → Zwischenstopp → Ende)
- **Maßnahme:**
  - Optionalen mittleren Kamera-Keyframe (`mid`, inkl. Position/Zoom und kurzem Verweil-Anteil) sowie wählbare Beschleunigung (*Sanft starten & landen* vs. *Linear für Endlos-Loop*) in der Kamera-Interpolation ergänzen.
  - Im UI kompakt als aufklappbarer „Zwischenstopp hinzufügen“-Block in Tab 2 integrieren, damit der 2-Punkt-Standard simpel bleibt.
- **Betroffene Dateien:** `web/app.js`, `web/index.html`
- **Verifikation:** 3-Punkt-Fahrt (Totale → Detail → Ausfahrt) läuft ruckelfrei im Scrub-Slider und im Export; 2-Punkt-Altprojekte bleiben voll kompatibel.

### ✅ 11.3 Dezente 3D-Atmosphäre & historische Look-Vorlagen
- **Maßnahme:**
  - Optional zuschaltbare, tiefenabhängige 3D-Staubpartikel / dezenter Lichtschein in Three.js (im Vordergrund schneller und weicher als im Hintergrund, komplett offline und deterministisch für reproduzierbare Exporte).
  - Non-destruktive historische Look-Presets im Fragment-Shader (*Original*, *Archiv-Warm*, *Silbergelatine S/W*, *Kontrast sanft auffrischen*) als einfache Auswahl in Tab 3.
- **Betroffene Dateien:** `web/app.js`, `web/index.html`
- **Verifikation:** Look-Presets und Staubpartikel im Browser und im Export prüfen; Determinismus bei Frame-Export sicherstellen.

### ✅ 11.4 „Damals & Heute“ / Restaurierungs-Vergleich (Vorher/Nachher-Wipe)
- **Maßnahme:**
  - Optionales zweites Vergleichsbild (`compare.png`, relativ im Projektordner) über `POST /api/projects/{id}/compare` hochladen und im Shader per weichem Vorhang-Wipe (horizontal/vertikal) oder sanfter Überblendung entlang `t = 0..1` animieren – kombinierbar mit leichter Kamerafahrt.
- **Betroffene Dateien:**
  - Schritt A: `app/main.py`
  - Schritt B: `web/app.js`, `web/index.html`
- **Verifikation:** Zwei deckungsgleiche Scans (historisch/heute) laden -> flüssiger Wipe in Vorschau und MP4-Export.

---

## ✅ Phase 12: Produktions-Workflow, Sequenzen & Austausch (Priorität: Mittel)

Ziel: Reibungspunkte im Archiv- und Ausstellungs-Alltag beseitigen – lokale Tiefenkorrektur, Multi-Format-Ausgabe, portabler Projektaustausch zwischen Z8 und Museum sowie einfache Clip-Sequenzen.

### ✅ 12.1 Tiefenkarte lokal korrigieren („Näher / Weiter“-Pinsel)
- **Maßnahme:**
  - Weichen Korrektur-Pinsel (*Näher* / *Weiter*, einstellbare Pinselgröße und Stärke) im Auswahl-/Korrektur-Overlay ergänzen, um lokale Fehleinschätzungen von `DA3` (z. B. Spiegel, Fenster, Schrift) direkt auf `depth_16bit.png` auszubessern.
  - Backend-Endpunkt `POST /api/projects/{id}/depth/paint` (mit Undo-Sicherung analog zur Maske).
- **Betroffene Dateien:** `app/main.py`, `web/app.js` (sowie `web/index.html` für Pinsel-Toggle)
- **Verifikation:** Einzelne Bildfläche näher/weiter malen -> 3D-Parallax reagiert sofort sichtbar, Änderung überlebt Reload.

### ✅ 12.2 Multi-Format-Export (`16:9` + `9:16`) & Vorschaubild (Thumbnail)
- **Maßnahme:**
  - Option im Export-Tab, ein Projekt in einem Durchgang in mehreren Formaten (z. B. `16:9` Ausstellung + `9:16` Hochkant-Stele/Social) zu rendern, ohne manuelles Umstellen.
  - Optionale gleichzeitige Ausgabe eines Standbilds/Thumbnails (`.jpg`/`.png` bei `t = 0.5` oder aktueller Position) neben dem MP4 in `exports/`.
- **Betroffene Dateien:** `web/app.js`, `web/index.html` (optional `app/render_export.py` für Thumbnail-Ablage)
- **Verifikation:** Multi-Format-Export erzeugt beide MP4-Dateien plus Thumbnail sauber benannt in `exports/`.

### ✅ 12.3 1-Klick Projekt-Paket (`.zip`) für Z8 ↔ Museum
- **Maßnahme:**
  - `GET /api/projects/{id}/bundle` verpackt den kompletten Projektordner (relative Pfade in `project.json` bleiben unverändert) als `.zip`; `POST /api/projects/import` entpackt sicher (Zip-Slip-/Größen-Schutz) und legt das Projekt lokal an.
  - Kompakter „Export (.zip)“ / „Import (.zip)“-Button in der Projektverwaltung.
- **Betroffene Dateien:** `app/main.py`, `web/index.html` / `web/app.js`
- **Verifikation:** Projekt als `.zip` herunterladen, unter neuer ID wieder importieren -> alle Assets, Masken, Tiefe und Keyframes sind 1:1 vorhanden.

### ✅ 12.4 Mini-Sequenz-Builder (Mehrere Projekte + optionales Audio via FFmpeg)
- **Maßnahme:**
  - Backend-Endpunkt `POST /api/exports/sequence` kombiniert 2–6 bereits exportierte Clips (oder Projekte) per FFmpeg (`xfade`-Überblendung, konfigurierbare Übergangsdauer) und optionaler lokaler Audiospur (`.mp3`/`.wav`, mit sanftem Fade-in/Fade-out) zu einem fertigen Ausstellungs-Clip.
  - Kompakte Sequenz-Zusammenstellung in Tab 4 (Reihenfolge wählen, Übergangsdauer, optional Audio-Datei anhängen).
- **Betroffene Dateien:** `app/render_export.py`, `app/main.py` (später `web/index.html` + `web/app.js`)
- **Verifikation:** 2 Demo-Clips + kurze Audio-Datei via `POST /api/exports/sequence` -> sauberer MP4-Export mit Crossfade und Ton.

---

## ✅ Phase 13: Multi-Layer-Parallax (Optionales 2. Tiefenmotiv) (Priorität: Mittel)

Ziel: Klassische 3-stufige Tiefenstaffelung (*Vordergrund → Mittelgrund → Hintergrund*) für komplexe historische Szenenfotos ermöglichen (z. B. Person/Objekt ganz vorne + Bauwerk im Mittelgrund + Himmel/Stadt im Hintergrund), ohne die Einfachheit des 1-Motiv-Standards zu verlieren.

### ✅ 13.1 Optionales 2. Tiefenmotiv (Mittelgrund-Ebene + kaskadiertes Inpainting)
- **Maßnahme:**
  - Zweite, komplett optionale Freistell-Ebene (`mask_mid.png` + `mid_clean.png`, relative Pfade in `project.json`) im Backend unterstützen: Kaskadiertes Inpainting in fester Tiefenreihenfolge (1. Vordergrund `mask.png` aus `work.png` entfernen → sauberer Mittelgrund `mid_clean.png`; 2. `mask.png ∪ mask_mid.png` entfernen → sauberer Hintergrund `bg_clean.png`).
  - In Three.js (`web/app.js`) ein optionales `midMesh` zwischen `mainMesh` (Hintergrund) und `fgMesh` (Vordergrund) rendern; bestehende 1-Motiv-Projekte bleiben 100 % unverändert kompatibel.
  - Im UI (`web/index.html`) kompakt als aufklappbarer Bereich **„+ 2. Motiv-Ebene (Mittelgrund)“** unter *Motiv freistellen* integrieren (bewusst auf max. 2 Motive begrenzt, kein komplexer N-Ebenen-Editor).
- **Betroffene Dateien:**
  - Schritt A: `app/main.py` (Masken-/Inpaint-Erweiterung für `layer=fg|mid`)
  - Schritt B: `web/index.html`, `web/app.js`
- **Verifikation:** Foto mit Vordergrund-Person + Mittelgrund-Bauwerk + Himmel in 3 Ebenen trennen -> starker Porträt-Parallax läuft ohne Schlieren an beiden Kanten, Reload & MP4-Export bleiben identisch.

---

## ✅ Phase 14: Bildqualität, Tiefen-Feinschliff & Kino-Look (Priorität: Hoch)

Ziel: Die 3D-Bildqualität und filmische Wirkung auf das Niveau spezialisierter VFX-/Doku-Tools heben – ohne Artefakte an feinen Konturen, mit echter Schärfeverlagerung und plastischer Lichtwirkung.

### ✅ 14.1 Tiefen-Pinsel „Ebnen (Pipette) + Glätten“ & kanten-erhaltender Tiefen-Filter
- **Maßnahme:**
  - `POST /api/projects/{id}/depth/paint` um zwei Modi erweitern: **`flatten`** (zieht die bemalte Fläche sanft auf einen per Pipette aufgenommenen Ziel-Tiefenwert `target_depth` – ideal für ebene Fassaden, Türme und Personen ohne Stufen) und **`smooth`** (glättet lokale Tiefenstufen im Pinselbereich).
  - Neuer Endpunkt `POST /api/projects/{id}/depth/filter` für einen **kanten-erhaltenden Bilateral-Filter** auf `depth_16bit.png` (glättet `DA3`-Rauschen auf Flächen, erhält aber Objektkanten – mit voller Undo-/Original-Sicherung).
  - Im Tiefen-Pinsel-UI (`web/index.html` / `web/app.js`): Werkzeuge `▲ Näher`, `▼ Weiter`, `═ Ebnen` (inkl. Pipette / Alt-Klick zum Aufnehmen der Tiefe), `≈ Glätten` sowie 1-Klick-Button **„Tiefenkarte kanten-erhaltend glätten“**.
- **Betroffene Dateien:** `app/main.py`, `web/index.html`, `web/app.js`
- **Verifikation:** Tiefenwert per Pipette aufnehmen und Turm/Fassade ebnen -> gleichmäßige Tiefe ohne Stufen; Bilateral-Filter glättet Rauschen, Undo/Original stellt 1:1 wieder her.

### ✅ 14.2 Schärfeverlagerung über die Zeit (Rack Focus / echtes Tiefen-Bokeh)
- **Maßnahme:**
  - Tiefenabhängige Unschärfe (DoF) im Fragment-Shader (`MAIN_FRAG` + `FG_FRAG`) auf echten Fokus-Tiefenwert (`uFocusDepth`, `0..1`) umstellen, der entlang `t = 0..1` zwischen Start-Fokus und Ziel-Fokus wandert (z. B. erst Vordergrund scharf → dann Hintergrund scharf).
  - Kompakte Steuerung in Tab 3 (Fokus-Verlagerung an/aus, Start-Fokus, End-Fokus, Stärke) + Speicherung in `project.json`.
- **Betroffene Dateien:** `web/app.js`, `web/index.html`
- **Verifikation:** Rack-Focus von Vordergrund (0.85) auf Hintergrund (0.20) läuft ruckelfrei im Scrub-Slider und im MP4-Export.

### ✅ 14.3 Subtiles 3D-Licht & Ebenen-Kontaktschatten (Relighting)
- **Maßnahme:**
  - Optionaler, non-destruktiver **3D-Licht-Sweep** im Fragment-Shader (berechnet Oberflächen-Normalen direkt aus `depth_16bit.png` und lässt einen sanften, richtungsabhängigen Lichtschimmer über die Szene gleiten).
  - Optionaler weicher **Ebenen-Schatten** hinter `fgMesh` / `midMesh` auf dem darunterliegenden Layer für mehr räumliche Plastizität.
- **Betroffene Dateien:** `web/app.js`, `web/index.html`
- **Verifikation:** Licht-Sweep und Ebenen-Schatten in Tab 3 zuschaltbar, deterministisch im MP4-Export, ohne Übersättigung historischer Scans.

---

## ✅ Phase 15: Schnitt-Komfort, Timing & Auto-Regisseur (Priorität: Mittel)

Ziel: Professionelles Schnitt- und Timing-Gefühl direkt auf der Bühne – ohne überladene NLE-Oberfläche.

### ✅ 15.1 Start-/End-Halt (Hold) & Schwarzblende (Fade-in / Fade-out)
- **Maßnahme:**
  - Optionale Standzeit am Clip-Anfang und -Ende (`holdStartSec`, `holdEndSec`) sowie weiche Schwarz-/Weißblende (`fadeInSec`, `fadeOutSec`) im Live-Player und im MP4-Export.
- **Betroffene Dateien:** `web/app.js`, `web/index.html`
- **Verifikation:** Clip mit 0,8 s Fade-in und 1,0 s End-Halt rendert identisch in Vorschau und Export.

### ✅ 15.2 Kompakte visuelle Mini-Timeline unter der Bühne
- **Maßnahme:**
  - Schlanke 1-Zeilen-Spurleiste über/unter dem Scrub-Slider mit farblich getrennten Markern für Kamera-Zwischenstopp (`mid`), Bauchbinde (`start_t..end_t`), Vergleichs-Wipe und Annotationen.
- **Betroffene Dateien:** `web/index.html`, `web/app.js`
- **Verifikation:** Marker spiegeln Änderungen live wider und lassen sich direkt anklicken/verschieben.

### ✅ 15.3 Automatische Motiv-Kameraführung („Auto-Regisseur“)
- **Maßnahme:**
  - 1-Klick-Button „Kamera aufs Motiv ausrichten“ berechnet aus Masken-/Tiefen-Schwerpunkt und Seitenverhältnis automatisch stimmige Start- und End-Keyframes.
- **Betroffene Dateien:** `web/app.js`, `web/index.html`
- **Verifikation:** Hoch- und Querformat-Fotos mit außermittigem Hauptmotiv erhalten sofort eine stimmige Kamerafahrt.

---

## ✅ Phase 16: Archiv- & Museums-Produktion (Priorität: Mittel)

Ziel: Hohe Stückzahlen und zweisprachige Ausstellungs-Workflows im Museums- und Archiv-Alltag drastisch beschleunigen.

### ✅ 16.1 Projekt-Übersicht mit Thumbnails, Suche & Tags
- **Maßnahme:**
  - Kompakte Projekt-Suche/Filter und kleine Vorschaubilder in der Projektverwaltung, damit auch 30+ Archiv-Projekte sofort auffindbar bleiben.
- **Betroffene Dateien:** `app/main.py`, `web/index.html`, `web/app.js`
- **Verifikation:** Projekte nach Name/Modus filtern und per Thumbnail direkt öffnen.

### ✅ 16.2 Stapelverarbeitung (Batch-Queue für Archiv-Scans)
- **Maßnahme:**
  - Mehrere Bilder im Stapel importieren und nacheinander automatisch durch `Tiefe` + optional `Auto-Freistellung` + Vorlage + Export laufen lassen (nutzt `batch_device` / `cuda:1` auf der Workstation).
- **Betroffene Dateien:** `app/main.py`, `web/index.html`, `web/app.js`
- **Verifikation:** 3 Testbilder im Stapel durchlaufen ohne VRAM-Leak (auch im `museum`-Subprozess-Modus).

### ✅ 16.3 Zweisprachige Ausstellungs-Bauchbinden (`DE` / `EN`) & `locales/`
- **Maßnahme:**
  - Optionale Zweitsprache für Titel/Untertitel/Quellenangabe mit 1-Klick-Doppel-Export (`_de.mp4` + `_en.mp4`) sowie Auslagerung der UI-Texte in `locales/de.json` und `locales/en.json`.
- **Betroffene Dateien:** `locales/` (neu), `web/index.html`, `web/app.js`
- **Verifikation:** Zweisprachiger Export erzeugt beide Sprachversionen sauber benannt in `exports/`.

---

## ⬜ Phase 17: „Wow“-Features für Museen, Archive & TV-Doku-Look (Priorität: Optional / v2.0)

Ziel: Alleinstellungsmerkmale für Ausstellungen, Archive und Dokumentarfilme schaffen – originalgetreu, offline und ohne KI-Halluzinationen.

### ⬜ 17.1 Animierte Glas-Lupe („Archiv-Lupe“)
- **Maßnahme:**
  - Non-destruktive, physikalisch anmutende Vergrößerungs-Lupe im Fragment-Shader (subtile Linsen-Brechung, feiner Glas-/Messingrand, weicher Schatten), die entlang `t = 0..1` über gewählte Details (Siegel, Datumszeilen, Karten-Ausschnitte, Gesichter) gleitet.
  - Kompakte Steuerung (Start-/End-Position, Vergrößerung, Durchmesser, Stil) + Persistenz in `project.json`.
- **Betroffene Dateien:** `web/app.js`, `web/index.html`
- **Verifikation:** Lupe gleitet ruckelfrei über hochauflösenden Dokument-Scan in Vorschau und MP4-Export ohne Treppenartefakte.

### ⬜ 17.2 Animierte Karten- & Reiserouten
- **Maßnahme:**
  - Im Dokument-Modus 2–10 Wegpunkte direkt auf historischen Karten oder Stadtplänen setzen; animierte historische Route (gestrichelte Tinte/Rotstift, wachsende Linie, Wegpunkt-Marker, optional automatische Kamera-Verfolgung) entlang der Timeline rendern und in `project.json` speichern.
- **Betroffene Dateien:** `web/vector-paths.js`, `web/app.js`, `web/index.html`
- **Verifikation:** Route mit 5 Stationen auf historischer Karte animiert synchron im Scrub-Slider und im Export.

### ⬜ 17.3 Multi-Stationen-Tour („Dokument-Erzählung“)
- **Maßnahme:**
  - 2–4 nummerierte Fokus-Stationen auf einem einzelnen Dokument, Gemälde oder Gruppenfoto (jeweils mit Rahmen/Zoom, kurzer Verweilzeit und optionalem Stationstext); Kamera gleitet automatisch von Station zu Station mit sanfter Abdunklung des Umfelds.
- **Betroffene Dateien:** `web/app.js`, `web/index.html`
- **Verifikation:** 3-Stationen-Tour (Überschrift → Kernsatz → Siegel) läuft fließend in Vorschau, Reload und MP4-Export; 1-Fokus-Altprojekte bleiben voll kompatibel.

### ⬜ 17.4 Interaktiver Kiosk-Export (Offline-HTML5-Touch-Exponat)
- **Maßnahme:**
  - 1-Klick-Export eines Projekts als eigenständiges Offline-HTML5-/ZIP-Paket für Museums-Stelen und Tablets: Besuchende schwenken die 3D-Szene in Echtzeit per Touch/Maus, wischen bei *Damals & Heute* oder tippen Fokus-Stationen direkt an – komplett ohne laufendes Backend.
- **Betroffene Dateien:** `app/main.py`, `web/kiosk-template.html` (neu), `web/app.js`, `web/index.html`
- **Verifikation:** Exportiertes Kiosk-Paket offline im Browser öffnen -> 3D-Parallax und Touch-Interaktion funktionieren ohne Server.

### ⬜ 17.5 Synchroner Doku-Klang (Offline-Sound-Akzente)
- **Maßnahme:**
  - Kleine kuratierte, lizenzfreie Offline-Auswahl subtiler Geräusche (z. B. zartes Federkratzen synchron zu *„Brief entsteht“*, Pergament-Rascheln bei *„Brief faltet sich auf“*, dezenter Raumton für historische Fotos) unter `assets/sounds/` (inkl. Eintrag in `THIRD_PARTY_LICENSES.md`), per 1 Klick über FFmpeg beim MP4-Export eingemischt.
- **Betroffene Dateien:** `assets/sounds/` (neu), `app/render_export.py`, `app/main.py`, `web/index.html`, `web/app.js`, `THIRD_PARTY_LICENSES.md`, `config/licenses.json`
- **Verifikation:** Export mit gewähltem Sound-Akzent erzeugt MP4 mit sauber ein-/ausgeblendeter Tonspur und dokumentierter Lizenz.







