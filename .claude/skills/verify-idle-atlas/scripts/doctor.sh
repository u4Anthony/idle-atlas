#!/usr/bin/env bash
# Read-only check: is this run's instance worth driving?
# Usage: doctor.sh RUN_ID      Exit 0 = healthy; non-zero = do not drive, read the FAIL lines.
set -uo pipefail

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO="$(cd "$SKILL_DIR/../../.." && pwd)"
RUN_ID="${1:?usage: doctor.sh RUN_ID}"
ENV_FILE="$REPO/.verify/runs/$RUN_ID/run.env"
[[ -f "$ENV_FILE" ]] || { echo "FAIL no run.env for $RUN_ID (was launch.sh run?)"; exit 1; }
# shellcheck disable=SC1090
source "$ENV_FILE"

fail=0
ok()  { echo "ok   $*"; }
bad() { echo "FAIL $*"; fail=1; }
proc() { # a /proc file of pid $1, NULs as $3 (empty when the pid is gone)
  [[ -n "$1" && -r "/proc/$1/$2" ]] && tr '\0' "$3" < "/proc/$1/$2" 2>/dev/null
  return 0
}
env_has() { grep -qaxF "$2" <(proc "$1" environ '\n'); }

ok "mode $VERIFY_MODE"
cmd="$(proc "$API_PID" cmdline ' ')"
if [[ "$cmd" == *"-m backend --host 127.0.0.1 --port $API_PORT"* ]]; then
  ok "backend pid $API_PID (pgid) is ours on port $API_PORT"
else
  bad "backend pid $API_PID is not running or not ours: '$cmd'"
fi
if env_has "$API_PID" "MELVOR_SAVES_ROOT=$SAVES_ROOT"; then ok "save root is the run's sandbox ($SAVES_ROOT)"; else bad "backend is not using the run's sandbox save root"; fi
if env_has "$API_PID" "MELVOR2SIM_DATA=$ENGINE_DATA"; then
  ok "engine data is the run's own ($ENGINE_DATA; tables: $([[ -e "$ENGINE_DATA/tables" ]] && readlink "$ENGINE_DATA/tables" || echo none))"
else
  bad "backend is not using the run's engine data dir"
fi

if [[ "$VERIFY_MODE" == dev ]]; then
  cmd="$(proc "$WEB_PID" cmdline ' ')"
  if [[ "$cmd" == *vite*"--port $PORT"* ]]; then ok "vite pid $WEB_PID (pgid) is ours on port $PORT"; else bad "vite pid $WEB_PID is not running or not ours: '$cmd'"; fi
  if env_has "$WEB_PID" "IDLE_ATLAS_PORT=$API_PORT"; then ok "vite proxies /api to $API_URL"; else bad "vite does not proxy to this run's backend"; fi
fi

if curl -fsS "$URL/" 2>/dev/null | grep -q '<title>'; then ok "page shell served at $URL"; else bad "no page at $URL"; fi

saves_json="$(curl -fsS "$URL/api/melvor/saves" 2>/dev/null || true)"
if [[ "$saves_json" == *"\"steamRoot\":\"$SAVES_ROOT\""* ]]; then
  ok "save API answers for this run: $saves_json"
else
  bad "save API missing or pointed elsewhere: ${saves_json:-<no response>}"
fi

ok "repo revision $(git -C "$REPO" rev-parse --short HEAD)$(git -C "$REPO" diff --quiet || echo ' (+uncommitted changes)')"
if [[ -d "$SKILL_DIR/scripts/node_modules/playwright-core" ]]; then ok "harness deps installed"; else bad "harness deps missing (run launch.sh, or npm install in scripts/)"; fi
if [[ -d "$ARTIFACT_DIR" ]]; then ok "artifacts dir $ARTIFACT_DIR"; else bad "artifacts dir missing"; fi

exit $fail
