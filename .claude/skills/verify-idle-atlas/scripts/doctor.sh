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

if kill -0 "$PID" 2>/dev/null; then ok "vite pid $PID alive (pgid $PGID)"; else bad "vite pid $PID is not running"; fi

cmd="$(tr '\0' ' ' < "/proc/$PID/cmdline" 2>/dev/null || true)"
if [[ "$cmd" == *vite*"--port $PORT"* ]]; then ok "pid $PID is our vite on port $PORT"; else bad "pid $PID cmdline is not our vite: '$cmd'"; fi

if grep -qa "^MELVOR_SAVES_ROOT=$SAVES_ROOT\$" <(tr '\0' '\n' < "/proc/$PID/environ" 2>/dev/null); then
  ok "save root is the run's sandbox ($SAVES_ROOT)"
else
  bad "vite is not using the run's sandbox save root"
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
[[ -d "$ARTIFACT_DIR" ]] && ok "artifacts dir $ARTIFACT_DIR" || bad "artifacts dir missing"

exit $fail
