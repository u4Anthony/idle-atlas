#!/usr/bin/env bash
# Start an isolated Idle Atlas instance for verification: the Python backend plus, in dev mode, vite.
# Usage: [VERIFY_MODE=dev|prod] [VERIFY_SAVE_FIXTURE=/path/save.sav] [VERIFY_SAVE=fixture|none|corrupt] launch.sh [RUN_ID]
#   dev (default): backend + vite dev server, vite proxying /api to the backend
#   prod:          `vite build` into the run dir, then only the backend, serving that build
# The sandbox save root starts with (VERIFY_SAVE): `fixture`, a copy of VERIFY_SAVE_FIXTURE as 0/saves/save_0.sav
# (the default when VERIFY_SAVE_FIXTURE is set); `none`, nothing (the default otherwise); or `corrupt`, a generated
# file that is not a save. VERIFY_ENGINE_TABLES picks the game tables (an empty dir: no tables).
# Prints the run's env file path on success; source it to get RUN_ID, VERIFY_MODE, URL, PORT, API_URL, API_PORT,
# API_PID, WEB_PID, RUN_DIR, ARTIFACT_DIR, SAVES_ROOT, ENGINE_DATA, SAVE_MODE, SAVE_FIXTURE.
set -euo pipefail

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO="$(cd "$SKILL_DIR/../../.." && pwd)"
RUN_ID="${1:-$(date +%Y%m%d-%H%M%S)-$$}"
MODE="${VERIFY_MODE:-dev}"
RUN_DIR="$REPO/.verify/runs/$RUN_ID"
ARTIFACT_DIR="$REPO/.verify/artifacts/$RUN_ID"
[[ "$MODE" == dev || "$MODE" == prod ]] || { echo "launch: VERIFY_MODE must be dev or prod, not '$MODE'" >&2; exit 1; }

# The save fixture is a real player's save: it must live outside the repo, and only a copy enters the sandbox.
FIXTURE=""
if [[ -n "${VERIFY_SAVE_FIXTURE:-}" ]]; then
  [[ -f "$VERIFY_SAVE_FIXTURE" ]] || { echo "launch: VERIFY_SAVE_FIXTURE is not a file: $VERIFY_SAVE_FIXTURE" >&2; exit 1; }
  FIXTURE="$(cd "$(dirname "$VERIFY_SAVE_FIXTURE")" && pwd)/$(basename "$VERIFY_SAVE_FIXTURE")"
  [[ "$FIXTURE" != "$REPO"/* ]] || { echo "launch: keep VERIFY_SAVE_FIXTURE outside the repo" >&2; exit 1; }
fi
SAVE_MODE="${VERIFY_SAVE:-$([[ -n "$FIXTURE" ]] && echo fixture || echo none)}"
case "$SAVE_MODE" in
  none | corrupt) ;;
  fixture) [[ -n "$FIXTURE" ]] || { echo "launch: VERIFY_SAVE=fixture needs VERIFY_SAVE_FIXTURE" >&2; exit 1; } ;;
  *) echo "launch: VERIFY_SAVE must be fixture, none or corrupt, not '$SAVE_MODE'" >&2; exit 1 ;;
esac

if [[ -e "$RUN_DIR" ]]; then
  echo "launch: run $RUN_ID already exists at $RUN_DIR; pick another RUN_ID or run cleanup.sh $RUN_ID" >&2
  exit 1
fi

# Python: MELVOR_PYTHON, else the repo's .venv, else python3. It needs `pip install -e ./engine -e ./backend`.
PY="${MELVOR_PYTHON:-}"
if [[ -z "$PY" ]]; then
  if [[ -x "$REPO/.venv/bin/python" ]]; then PY="$REPO/.venv/bin/python"; else PY="$(command -v python3)"; fi
fi
(cd "$REPO" && "$PY" -c 'import backend.server') 2>/dev/null || {
  echo "launch: $PY cannot import the backend; run: pip install -e ./engine -e \"./backend[test]\"" >&2
  exit 1
}

# Dependencies: the app's own, then the harness's (kept out of the app's package.json).
if [[ ! -x "$REPO/frontend/node_modules/.bin/vite" ]]; then
  (cd "$REPO/frontend" && npm ci --no-audit --no-fund >/dev/null)
fi
if [[ ! -d "$SKILL_DIR/scripts/node_modules/playwright-core" ]]; then
  (cd "$SKILL_DIR/scripts" && npm install --no-audit --no-fund >/dev/null)
fi

# The sandbox save root: the save watcher never touches the player's real Melvor directory.
# The engine's data dir belongs to the run too, so two runs never share decoded-save files. It links
# the game tables when they exist.
mkdir -p "$RUN_DIR/saves" "$RUN_DIR/browser-profile" "$RUN_DIR/engine-data" "$ARTIFACT_DIR"
case "$SAVE_MODE" in
  fixture) mkdir -p "$RUN_DIR/saves/0/saves" && cp "$FIXTURE" "$RUN_DIR/saves/0/saves/save_0.sav" ;;
  corrupt) mkdir -p "$RUN_DIR/saves/0/saves" && printf 'not a Melvor Idle 2 save\n' >"$RUN_DIR/saves/0/saves/save_0.sav" ;;
esac
TABLES="${VERIFY_ENGINE_TABLES:-$REPO/engine/melvor2sim/data/tables}"
if [[ -e "$TABLES" ]]; then ln -s "$(cd "$TABLES" && pwd)" "$RUN_DIR/engine-data/tables"; fi

port_free() { ! (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
free_port() { # the first free port in 5210-5299 other than $1
  for p in $(seq 5210 5299); do
    if [[ "$p" != "${1:-}" ]] && port_free "$p"; then echo "$p"; return; fi
  done
  echo "launch: no free port in 5210-5299" >&2
  return 1
}
PORT="${VERIFY_PORT:-$(free_port)}"
port_free "$PORT" || { echo "launch: port $PORT is already in use" >&2; exit 1; }
if [[ "$MODE" == dev ]]; then API_PORT="$(free_port "$PORT")"; else API_PORT="$PORT"; fi
API_URL="http://127.0.0.1:$API_PORT"
URL="http://127.0.0.1:$PORT"
cd "$REPO"

DIST="$RUN_DIR/no-dist"  # dev: a path with no build, so the backend serves only the API
if [[ "$MODE" == prod ]]; then
  DIST="$RUN_DIR/dist"
  if ! VERIFY_VITE_CACHE_DIR="$RUN_DIR/vite-cache" "$REPO/frontend/node_modules/.bin/vite" build "$REPO/frontend" \
      --config "$SKILL_DIR/scripts/vite.verify.config.js" --outDir "$DIST" --emptyOutDir >"$RUN_DIR/build.log" 2>&1; then
    echo "launch: build failed; log follows" >&2
    cat "$RUN_DIR/build.log" >&2
    exit 1
  fi
fi

# setsid: each server gets its own process group, so cleanup kills exactly what this run started.
# The pid is written from inside the new session (setsid may fork, so $! can be the wrapper);
# `exec` makes that pid the server itself and the leader of its process group.
MELVOR_SAVES_ROOT="$RUN_DIR/saves" MELVOR2SIM_DATA="$RUN_DIR/engine-data" setsid sh -c '
  echo $$ > "$0/api.pid"
  exec "$1" -m backend --host 127.0.0.1 --port "$2" --dist "$3"
' "$RUN_DIR" "$PY" "$API_PORT" "$DIST" >"$RUN_DIR/api.log" 2>&1 < /dev/null &

if [[ "$MODE" == dev ]]; then
  # Own config + cache dir + --bypass-lock: runs coexist with each other and with `npm --prefix frontend run dev`.
  IDLE_ATLAS_PORT="$API_PORT" VERIFY_VITE_CACHE_DIR="$RUN_DIR/vite-cache" setsid sh -c '
    echo $$ > "$0/web.pid"
    exec "$1/frontend/node_modules/.bin/vite" "$1/frontend" --config "$2" --bypass-lock \
      --host 127.0.0.1 --port "$3" --strictPort --clearScreen false
  ' "$RUN_DIR" "$REPO" "$SKILL_DIR/scripts/vite.verify.config.js" "$PORT" \
    >"$RUN_DIR/server.log" 2>&1 < /dev/null &
fi

for _ in $(seq 1 20); do
  if [[ -s "$RUN_DIR/api.pid" ]] && [[ "$MODE" == prod || -s "$RUN_DIR/web.pid" ]]; then break; fi
  sleep 0.1
done
API_PID="$(cat "$RUN_DIR/api.pid")"
WEB_PID="$(cat "$RUN_DIR/web.pid" 2>/dev/null || true)"

cat >"$RUN_DIR/run.env" <<EOF
RUN_ID=$RUN_ID
VERIFY_MODE=$MODE
REPO=$REPO
RUN_DIR=$RUN_DIR
ARTIFACT_DIR=$ARTIFACT_DIR
PORT=$PORT
URL=$URL
API_PORT=$API_PORT
API_URL=$API_URL
API_PID=$API_PID
WEB_PID=$WEB_PID
SAVES_ROOT=$RUN_DIR/saves
ENGINE_DATA=$RUN_DIR/engine-data
SAVE_MODE=$SAVE_MODE
SAVE_FIXTURE=$FIXTURE
EOF

fail() { # print the logs, stop whatever did start, and give up
  echo "launch: $1; logs follow" >&2
  cat "$RUN_DIR/api.log" "$RUN_DIR/server.log" 2>/dev/null >&2 || true
  "$SKILL_DIR/scripts/cleanup.sh" "$RUN_ID" >/dev/null
  exit 1
}

# Ready = the page shell is served AND the save API answers, through the page's origin, for *our* save root.
for _ in $(seq 1 60); do
  for pid in $API_PID $WEB_PID; do
    kill -0 "$pid" 2>/dev/null || fail "a server exited early"
  done
  if curl -fsS "$URL/" 2>/dev/null | grep -q '<div id="root">' \
     && curl -fsS "$URL/api/melvor/saves" 2>/dev/null | grep -qF "\"steamRoot\":\"$RUN_DIR/saves\""; then
    echo "$RUN_DIR/run.env"
    exit 0
  fi
  sleep 0.5
done
fail "not ready after 30s"
