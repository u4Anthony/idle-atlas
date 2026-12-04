#!/usr/bin/env bash
# Tear down one verification run: stop the process groups launch.sh started (backend, and vite in dev
# mode) and delete the run's scratch dir (logs are copied into artifacts first). Evidence in
# .verify/artifacts/RUN_ID/ is never deleted.
# Usage: cleanup.sh RUN_ID
set -uo pipefail

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO="$(cd "$SKILL_DIR/../../.." && pwd)"
RUN_ID="${1:?usage: cleanup.sh RUN_ID}"
RUN_DIR="$REPO/.verify/runs/$RUN_ID"
ENV_FILE="$RUN_DIR/run.env"

# stop NAME PID PORT: signal the group PID leads, but only while PID is still the server we started on
# PORT (guards against pid reuse). Never by process name.
stop() {
  local name=$1 pid=$2 port=$3
  [[ -n "$pid" ]] || return 0
  if kill -0 "$pid" 2>/dev/null && tr '\0' ' ' < "/proc/$pid/cmdline" | grep -q -- "--port $port"; then
    kill -TERM -- "-$pid" 2>/dev/null
    for _ in $(seq 1 20); do kill -0 "$pid" 2>/dev/null || break; sleep 0.25; done
    kill -0 "$pid" 2>/dev/null && kill -KILL -- "-$pid" 2>/dev/null
    echo "stopped $name pgid $pid (port $port)"
  else
    echo "$name pid $pid already gone or not ours; nothing to stop"
  fi
}

if [[ -f "$ENV_FILE" ]]; then
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  stop vite "$WEB_PID" "$PORT"
  stop backend "$API_PID" "$API_PORT"
  mkdir -p "$ARTIFACT_DIR"
  for log in server.log api.log build.log; do
    [[ -f "$RUN_DIR/$log" ]] && cp "$RUN_DIR/$log" "$ARTIFACT_DIR/$log"
  done
fi

rm -rf "$RUN_DIR"
echo "removed $RUN_DIR"
echo "evidence kept in $REPO/.verify/artifacts/$RUN_ID"
