#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

# Optionale lokale Überschreibungen (z. B. DOCU_PROFILE, DOCU_PORT, DOCU_HOST)
if [[ -f "$ROOT_DIR/.env" ]]; then
  set -a
  # shellcheck source=/dev/null
  source "$ROOT_DIR/.env"
  set +a
fi

VENV_PY="$ROOT_DIR/.venv/bin/python"
HOST="${DOCU_HOST:-127.0.0.1}"
PORT="${DOCU_PORT:-8091}"
CMD="${1:-serve}"

# Offline-First-Standardwerte (für einmaligen Model-Download: HF_HUB_OFFLINE=0 setzen)
export HF_HUB_OFFLINE="${HF_HUB_OFFLINE:-1}"
export TRANSFORMERS_OFFLINE="${TRANSFORMERS_OFFLINE:-1}"
export HF_HOME="${HF_HOME:-$ROOT_DIR/models/hf}"
export TORCH_HOME="${TORCH_HOME:-$ROOT_DIR/models/torch}"
export PYTHONUNBUFFERED=1

mkdir -p "$ROOT_DIR/projects" "$ROOT_DIR/exports" "$HF_HOME" "$TORCH_HOME"

if [[ ! -x "$VENV_PY" ]]; then
  echo "Fehler: .venv nicht gefunden ($VENV_PY)." >&2
  echo "Anlegen mit: uv venv .venv --python /usr/bin/python3.12 && uv pip install --python .venv/bin/python -r requirements-base.txt" >&2
  exit 1
fi

case "$CMD" in
  check)
    exec "$VENV_PY" -m app.hardware
    ;;
  static)
    echo "Starte statische Stage-Vorschau auf http://${HOST}:${PORT}"
    exec "$VENV_PY" -c "import functools, http.server, mimetypes, sys; mimetypes.add_type('text/javascript', '.js'); h = functools.partial(http.server.SimpleHTTPRequestHandler, directory='web'); http.server.test(HandlerClass=h, port=int(sys.argv[1]), bind=sys.argv[2])" "$PORT" "$HOST"
    ;;
  serve)
    if [[ ! -f "$ROOT_DIR/app/main.py" ]]; then
      echo "Hinweis: app/main.py existiert noch nicht. Nutze vorab './start.sh static' oder erstelle app/main.py über OpenCode." >&2
      exit 1
    fi
    echo "Starte docu-motion auf http://${HOST}:${PORT} (HF_HUB_OFFLINE=${HF_HUB_OFFLINE}, DOCU_PROFILE=${DOCU_PROFILE:-auto})"
    exec "$VENV_PY" -m uvicorn app.main:app --host "$HOST" --port "$PORT"
    ;;
  *)
    echo "Verwendung: ./start.sh [serve|static|check]" >&2
    exit 1
    ;;
esac
