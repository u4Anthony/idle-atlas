#!/usr/bin/env bash
# Start an isolated Idle Atlas dev server for verification.
# Usage: launch.sh [RUN_ID]
# Prints the run's env file path on success; source it to get RUN_ID, URL, PORT, PGID, RUN_DIR, ARTIFACT_DIR.
set -euo pipefail

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO="$(cd "$SKILL_DIR/../../.." && pwd)"
RUN_ID="${1:-$(date +%Y%m%d-%H%M%S)-$$}"
RUN_DIR="$REPO/.verify/runs/$RUN_ID"
ARTIFACT_DIR="$REPO/.verify/artifacts/$RUN_ID"

if [[ -e "$RUN_DIR" ]]; then
  echo "launch: run $RUN_ID already exists at $RUN_DIR; pick another RUN_ID or run cleanup.sh $RUN_ID" >&2
  exit 1
fi

# Dependencies: the app's own, then the harness's (kept out of the app's package.json).
if [[ ! -x "$REPO/node_modules/.bin/vite" ]]; then
  (cd "$REPO" && npm ci --no-audit --no-fund >/dev/null)
fi
if [[ ! -d "$SKILL_DIR/scripts/node_modules/playwright-core" ]]; then
  (cd "$SKILL_DIR/scripts" && npm install --no-audit --no-fund >/dev/null)
fi

# Empty save root: the save watcher sees no saves and never touches the player's real
# Melvor directory. Drop a .sav in here only for the live-sync journey (see features/live-save-sync.md).
mkdir -p "$RUN_DIR/saves" "$RUN_DIR/browser-profile" "$ARTIFACT_DIR"

port_free() { ! (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
PORT="${VERIFY_PORT:-}"
if [[ -z "$PORT" ]]; then
  for p in $(seq 5210 5299); do
    if port_free "$p"; then PORT="$p"; break; fi
  done
fi
[[ -n "$PORT" ]] || { echo "launch: no free port in 5210-5299" >&2; exit 1; }
port_free "$PORT" || { echo "launch: port $PORT is already in use" >&2; exit 1; }

URL="http://127.0.0.1:$PORT"
cd "$REPO"
# setsid: vite gets its own process group, so cleanup kills exactly what this run started.
# Own config + cache dir + --bypass-lock: runs coexist with each other and with `npm run dev`.
# The pid is written from inside the new session (setsid may fork, so $! can be the wrapper);
# `exec` makes that pid the vite process itself and the leader of its process group.
MELVOR_SAVES_ROOT="$RUN_DIR/saves" VERIFY_VITE_CACHE_DIR="$RUN_DIR/vite-cache" setsid sh -c '
  echo $$ > "$0/vite.pid"
  exec "$1/node_modules/.bin/vite" --config "$2" --bypass-lock \
    --host 127.0.0.1 --port "$3" --strictPort --clearScreen false
' "$RUN_DIR" "$REPO" "$SKILL_DIR/scripts/vite.verify.config.js" "$PORT" \
  >"$RUN_DIR/server.log" 2>&1 < /dev/null &
for _ in $(seq 1 20); do [[ -s "$RUN_DIR/vite.pid" ]] && break; sleep 0.1; done
PID="$(cat "$RUN_DIR/vite.pid")"
PGID="$PID"

cat >"$RUN_DIR/run.env" <<EOF
RUN_ID=$RUN_ID
REPO=$REPO
RUN_DIR=$RUN_DIR
ARTIFACT_DIR=$ARTIFACT_DIR
PORT=$PORT
URL=$URL
PID=$PID
PGID=$PGID
SAVES_ROOT=$RUN_DIR/saves
EOF

# Ready = the page shell is served AND the save API answers for *our* save root.
for _ in $(seq 1 60); do
  if ! kill -0 "$PID" 2>/dev/null; then
    echo "launch: vite exited early; log follows" >&2
    cat "$RUN_DIR/server.log" >&2
    exit 1
  fi
  if curl -fsS "$URL/" 2>/dev/null | grep -q '<div id="root">' \
     && curl -fsS "$URL/api/melvor/saves" 2>/dev/null | grep -qF "\"steamRoot\":\"$RUN_DIR/saves\""; then
    echo "$RUN_DIR/run.env"
    exit 0
  fi
  sleep 0.5
done
echo "launch: not ready after 30s; log follows" >&2
cat "$RUN_DIR/server.log" >&2
exit 1
