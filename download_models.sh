#!/usr/bin/env bash
set -euo pipefail

# docu-motion – Einmaliger Modell-Download für den Offline-Betrieb
# Verwendung:
#   ./download_models.sh           -> Pflicht-Modelle laden (DA3MONO-LARGE, SAM 2.1 Base+, LaMa)
#   ./download_models.sh --all     -> Pflicht-Modelle + optionale Upgrades (BiRefNet, MAT Safetensors)
#   ./download_models.sh --status  -> Nur anzeigen, welche Modelle lokal vorhanden sind
#
# Hinweis für Air-Gapped-Museumsrechner:
#   Einfach den gesamten Ordner 'models/' von der Workstation per USB-Stick kopieren.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

VENV_PY="$ROOT_DIR/.venv/bin/python"
INCLUDE_OPTIONAL=0
STATUS_ONLY=0

for arg in "$@"; do
  case "$arg" in
    --all)    INCLUDE_OPTIONAL=1 ;;
    --core)   INCLUDE_OPTIONAL=0 ;;
    --status) STATUS_ONLY=1 ;;
    -h|--help)
      sed -n '3,11p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "Unbekannte Option: $arg (Hilfe mit --help)" >&2
      exit 2
      ;;
  esac
done

if [[ ! -x "$VENV_PY" ]]; then
  echo "Fehler: .venv nicht gefunden. Bitte zuerst './install.sh' ausführen." >&2
  exit 1
fi

if [[ "$STATUS_ONLY" -eq 1 ]]; then
  exec "$ROOT_DIR/install.sh" --check
fi

# Download explizit online erlauben (nur für diesen Prozess)
export HF_HUB_OFFLINE=0
export TRANSFORMERS_OFFLINE=0
export HF_HOME="${HF_HOME:-$ROOT_DIR/models/hf}"

mkdir -p \
  "$ROOT_DIR/models/da3mono-large" \
  "$ROOT_DIR/models/sam2.1" \
  "$ROOT_DIR/models/lama" \
  "$ROOT_DIR/models/birefnet" \
  "$ROOT_DIR/models/mat" \
  "$ROOT_DIR/models/upscale"

download_url() {
  local url="$1"
  local dest="$2"
  local label="$3"
  if [[ -s "$dest" ]]; then
    echo "  ✓ $label bereits vorhanden ($(basename "$dest"))"
    return 0
  fi
  echo "  ↓ Lade $label …"
  local tmp="${dest}.part"
  if command -v curl >/dev/null 2>&1; then
    curl -fL --progress-bar -o "$tmp" "$url"
  elif command -v wget >/dev/null 2>&1; then
    wget -O "$tmp" "$url"
  else
    echo "Fehler: weder curl noch wget installiert." >&2
    exit 1
  fi
  mv "$tmp" "$dest"
  echo "  ✓ $label gespeichert: $dest"
}

echo "=== Pflicht-Modelle prüfen / laden ==="

# 1) DA3MONO-LARGE (Hugging Face Snapshot)
if [[ -f "$ROOT_DIR/models/da3mono-large/model.safetensors" ]] || [[ -f "$ROOT_DIR/models/da3mono-large/config.json" ]]; then
  echo "  ✓ DA3MONO-LARGE bereits vorhanden (models/da3mono-large)"
else
  echo "  ↓ Lade DA3MONO-LARGE via huggingface_hub …"
  "$VENV_PY" -c '
from huggingface_hub import snapshot_download
snapshot_download(
    repo_id="depth-anything/DA3MONO-LARGE",
    local_dir="models/da3mono-large",
)
'
  echo "  ✓ DA3MONO-LARGE gespeichert"
fi

# 2) SAM 2.1 Hiera Base+
download_url \
  "https://dl.fbaipublicfiles.com/segment_anything_2/092824/sam2.1_hiera_base_plus.pt" \
  "$ROOT_DIR/models/sam2.1/sam2.1_hiera_base_plus.pt" \
  "SAM 2.1 Base+"

# 3) LaMa (ONNX bevorzugt; überspringt wenn bereits big-lama.onnx oder big-lama.pt vorhanden)
if [[ -s "$ROOT_DIR/models/lama/big-lama.onnx" ]] || [[ -s "$ROOT_DIR/models/lama/big-lama.pt" ]]; then
  echo "  ✓ LaMa bereits vorhanden (models/lama/)"
else
  download_url \
    "https://github.com/Sanster/models/releases/download/add_big_lama/big-lama.pt" \
    "$ROOT_DIR/models/lama/big-lama.pt" \
    "LaMa (big-lama.pt)"
fi

if [[ "$INCLUDE_OPTIONAL" -eq 1 ]]; then
  echo ""
  echo "=== Optionale Qualitäts-Modelle prüfen / laden ==="

  # 4) MAT Places512 (fp16 Safetensors via Spandrel)
  download_url \
    "https://huggingface.co/Acly/MAT/resolve/main/MAT_Places512_G_fp16.safetensors" \
    "$ROOT_DIR/models/mat/MAT_Places512_G_fp16.safetensors" \
    "MAT Places512 (fp16 Safetensors)"

  # 5) BiRefNet (ONNX)
  if compgen -G "$ROOT_DIR/models/birefnet/*.onnx" >/dev/null 2>&1; then
    echo "  ✓ BiRefNet ONNX bereits vorhanden (models/birefnet/)"
  else
    download_url \
      "https://huggingface.co/onnx-community/BiRefNet-ONNX/resolve/main/onnx/model.onnx" \
      "$ROOT_DIR/models/birefnet/BiRefNet-general.onnx" \
      "BiRefNet (ONNX)"
  fi

  echo "  ℹ Optionaler 2×-Upscaler: beliebiges 2×-ONNX-Modell (z. B. RealESRGAN_x2plus.onnx) bei Bedarf in models/upscale/ ablegen."
fi

echo ""
"$ROOT_DIR/install.sh" --check
