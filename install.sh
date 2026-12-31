#!/usr/bin/env bash
set -euo pipefail

# docu-motion – Init-neutrales Installations- & Prüfkript (Ubuntu/Linux)
# Verwendung:
#   ./install.sh              -> Vollinstallation (Auto-Erkennung GPU/CPU)
#   ./install.sh --check      -> Nur System-, Paket- & Modellstatus prüfen (keine Änderungen)
#   ./install.sh --base-only  -> Nur Basis-Backend ohne KI-Pakete installieren
#   ./install.sh --with-ai    -> KI-Pakete auch ohne erkannte NVIDIA-GPU installieren

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

MODE="auto"
CHECK_ONLY=0

for arg in "$@"; do
  case "$arg" in
    --check)     CHECK_ONLY=1 ;;
    --base-only) MODE="base" ;;
    --with-ai)   MODE="ai" ;;
    -h|--help)
      sed -n '3,9p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "Unbekannte Option: $arg (Hilfe mit --help)" >&2
      exit 2
      ;;
  esac
done

ok()   { printf '  \033[32m✓\033[0m %s\n' "$1"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$1"; }
err()  { printf '  \033[31m✗\033[0m %s\n' "$1" >&2; }

echo "=== docu-motion Installation / Systemprüfung ==="
echo "Projektordner: $ROOT_DIR"

# 1) System-Voraussetzungen prüfen
PYTHON_BIN=""
for cand in python3.12 python3; do
  if command -v "$cand" >/dev/null 2>&1; then
    PYTHON_BIN="$(command -v "$cand")"
    break
  fi
done
if [[ -z "$PYTHON_BIN" ]]; then
  err "Kein python3 gefunden. Bitte Python 3.12 installieren (sudo apt install python3.12 python3.12-venv)."
  exit 1
fi
PY_VER="$("$PYTHON_BIN" -c 'import sys; print(f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}")')"
ok "Python: $PYTHON_BIN ($PY_VER)"

if command -v ffmpeg >/dev/null 2>&1; then
  ok "FFmpeg: $(ffmpeg -version | head -n1)"
else
  warn "FFmpeg nicht gefunden – Video-Export benötigt ffmpeg (sudo apt install ffmpeg)."
fi

HAS_GPU=0
if command -v nvidia-smi >/dev/null 2>&1 && nvidia-smi --query-gpu=name,memory.total --format=csv,noheader >/dev/null 2>&1; then
  HAS_GPU=1
  GPU_INFO="$(nvidia-smi --query-gpu=name,memory.total --format=csv,noheader | paste -sd '; ' -)"
  ok "NVIDIA-GPU(s): $GPU_INFO"
else
  warn "Keine NVIDIA-GPU erkannt (CPU-Fallback aktiv)."
fi

USE_UV=0
if command -v uv >/dev/null 2>&1; then
  USE_UV=1
  ok "Paketmanager: uv ($(uv --version))"
else
  warn "uv nicht gefunden – verwende Standard-venv + pip (uv ist optional, aber schneller)."
fi

INSTALL_AI=0
if [[ "$MODE" == "ai" ]] || { [[ "$MODE" == "auto" ]] && [[ "$HAS_GPU" -eq 1 ]]; }; then
  INSTALL_AI=1
fi

VENV_PY="$ROOT_DIR/.venv/bin/python"

if [[ "$CHECK_ONLY" -eq 1 ]]; then
  echo ""
  echo "--- Statusprüfung (--check, keine Änderungen) ---"
  if [[ -x "$VENV_PY" ]]; then
    ok ".venv vorhanden ($("$VENV_PY" --version))"
  else
    warn ".venv fehlt noch – zum Anlegen './install.sh' ausführen."
    exit 0
  fi
else
  echo ""
  echo "--- Verzeichnisse & Python-Umgebung (.venv) ---"
  mkdir -p \
    "$ROOT_DIR/projects" \
    "$ROOT_DIR/exports" \
    "$ROOT_DIR/models/da3mono-large" \
    "$ROOT_DIR/models/sam2.1" \
    "$ROOT_DIR/models/lama" \
    "$ROOT_DIR/models/birefnet" \
    "$ROOT_DIR/models/mat" \
    "$ROOT_DIR/models/upscale" \
    "$ROOT_DIR/models/hf" \
    "$ROOT_DIR/models/torch"

  if [[ ! -x "$VENV_PY" ]]; then
    echo "Lege .venv an …"
    if [[ "$USE_UV" -eq 1 ]]; then
      uv venv "$ROOT_DIR/.venv" --python "$PYTHON_BIN"
    else
      "$PYTHON_BIN" -m venv "$ROOT_DIR/.venv"
    fi
  fi
  ok ".venv bereit"

  pip_install() {
    if [[ "$USE_UV" -eq 1 ]]; then
      uv pip install --python "$VENV_PY" "$@"
    else
      "$VENV_PY" -m pip install "$@"
    fi
  }

  echo "Installiere Basis-Pakete (requirements-base.txt) …"
  pip_install -r "$ROOT_DIR/requirements-base.txt"
  ok "Basis-Pakete installiert"

  if [[ "$INSTALL_AI" -eq 1 ]]; then
    echo "Installiere KI-Pakete (requirements-ai.txt) …"
    pip_install -r "$ROOT_DIR/requirements-ai.txt"
    ok "KI-Pakete installiert"

    if [[ -d "$ROOT_DIR/third_party/depth-anything-3" ]]; then
      echo "Installiere third_party/depth-anything-3 (--no-deps) …"
      pip_install --no-deps -e "$ROOT_DIR/third_party/depth-anything-3"
      ok "Depth Anything 3 eingebunden"
    else
      warn "third_party/depth-anything-3 fehlt (Submodule ggf. mit 'git submodule update --init' laden)."
    fi

    if [[ -d "$ROOT_DIR/third_party/sam2" ]]; then
      echo "Installiere third_party/sam2 (SAM2_BUILD_CUDA=0, --no-deps) …"
      SAM2_BUILD_CUDA=0 pip_install --no-deps --no-build-isolation -e "$ROOT_DIR/third_party/sam2"
      ok "SAM 2.1 eingebunden"
    else
      warn "third_party/sam2 fehlt (Submodule ggf. mit 'git submodule update --init' laden)."
    fi
  else
    warn "KI-Pakete übersprungen (Basis-/CPU-Modus). Bei Bedarf später './install.sh --with-ai' ausführen."
  fi
fi

# 2) Hardware- & Modell-Selbsttest
echo ""
echo "--- Hardware- & Modell-Status ---"
"$VENV_PY" -c '
from app.hardware import REPO_ROOT, resolve_profile
from app.workers.depth_worker import _da3_available
from app.workers.sam_worker import _find_sam_model
from app.workers.inpaint_worker import _find_lama_onnx, _find_lama_ts, mat_available, find_mat_model
from app.workers.matting_worker import birefnet_available
from app.workers.upscale_worker import upscale_onnx_available

p = resolve_profile()
mdir = (REPO_ROOT / p.models_dir).resolve()
print(f"  Profil:   {p.profile_name} ({p.execution_mode})")
print(f"  Geräte:   interaktiv={p.interactive_device}, batch={p.batch_device}")
print(f"  Encoder:  {p.selected_encoder} (verfügbar: {p.available_encoders})")

da3_ok, _, _ = _da3_available(mdir)
sam_ok = _find_sam_model(mdir, p.sam_variant_preference) is not None
lama_ok = (_find_lama_onnx(mdir / "lama") or _find_lama_ts(mdir / "lama")) is not None

def mark(ok): return "OK" if ok else "FEHLT"
print(f"  Pflicht:  DA3={mark(da3_ok)} | SAM2.1={mark(sam_ok)} | LaMa={mark(lama_ok)}")
print(f"  Optional: BiRefNet={mark(birefnet_available(mdir))} | MAT={mark(mat_available(mdir))} | Upscaler2x={mark(upscale_onnx_available(mdir))}")
'

echo ""
echo "Fertig! Starten mit: ./start.sh"
echo "Fehlende Modelle bei Bedarf einmalig laden mit: ./download_models.sh"
