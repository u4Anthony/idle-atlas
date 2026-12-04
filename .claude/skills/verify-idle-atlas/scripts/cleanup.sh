#!/usr/bin/env bash
# Tear down one verification run: stop the vite process group launch.sh started and delete
# the run's scratch dir (logs are copied into artifacts first). Evidence in
# .verify/artifacts/RUN_ID/ is never deleted.
# Usage: cleanup.sh RUN_ID
set -uo pipefail

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO="$(cd "$SKILL_DIR/../../.." && pwd)"
RUN_ID="${1:?usage: cleanup.sh RUN_ID}"
RUN_DIR="$REPO/.verify/runs/$RUN_ID"
ENV_FILE="$RUN_DIR/run.env"

if [[ -f "$ENV_FILE" ]]; then
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  # Only signal the group if its leader is still the vite we started (guards against pid reuse).
  if kill -0 "$PID" 2>/dev/null && tr '\0' ' ' < "/proc/$PID/cmdline" | grep -q -- "--port $PORT"; then
    kill -TERM -- "-$PGID" 2>/dev/null
    for _ in $(seq 1 20); do kill -0 "$PID" 2>/dev/null || break; sleep 0.25; done
    kill -0 "$PID" 2>/dev/null && kill -KILL -- "-$PGID" 2>/dev/null
    echo "stopped vite pgid $PGID (port $PORT)"
  else
    echo "vite pid $PID already gone or not ours; nothing to stop"
  fi
  mkdir -p "$ARTIFACT_DIR"
  [[ -f "$RUN_DIR/server.log" ]] && cp "$RUN_DIR/server.log" "$ARTIFACT_DIR/server.log"
fi

rm -rf "$RUN_DIR"
echo "removed $RUN_DIR"
echo "evidence kept in $REPO/.verify/artifacts/$RUN_ID"
