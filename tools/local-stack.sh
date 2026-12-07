#!/usr/bin/env bash
# Start a hermetic local Open mSupply for docs screenshots.
#
#   tools/local-stack.sh            # restore, start, seed; Ctrl+C stops it
#
# What it does, in order:
#   1. Merges tools/overlay.json onto a COPY of the monorepo's e2e reference
#      datafile (server/data/e2e), with the monorepo's own apply-overlay.mjs.
#      The shared datafile is never changed, so the e2e suites never see the
#      overlay. The copy goes to server/data/e2e_docshots (gitignored there).
#   2. Restores it into a throwaway database (dates refreshed to now, sync off).
#   3. Starts the server on :9984 and the develop front end on :3142.
#   4. Runs the e2e suites' own data-setup project (stock, patients, orders
#      the suites expect), then tools/seed-docs.mjs (the docs-* records).
#
# Env: OMS_DIR (default ~/GitHub/open-msupply-internal), SERVER_PORT, FE_PORT,
# NO_SEED=1 to skip step 4. The server binary is the e2e runner's cached build
# for the current server source when there is one, else a cargo build.
set -euo pipefail

HERE=$(cd "$(dirname "$0")/.." && pwd)
OMS_DIR=$(cd "${OMS_DIR:-$HOME/GitHub/open-msupply-internal}" && pwd)
SERVER_DIR=$OMS_DIR/server
FE_DIR=$OMS_DIR/frontend
SERVER_PORT=${SERVER_PORT:-9984}
FE_PORT=${FE_PORT:-3142}
DATAFILE=e2e_docshots
DB_NAME=docshots_$SERVER_PORT
LOG_DIR=$HERE/work/stack-logs
mkdir -p "$LOG_DIR"

# The server also listens on the port after its own.
for port in "$SERVER_PORT" "$((SERVER_PORT + 1))" "$FE_PORT"; do
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
    echo "Port $port is in use; stop whatever is on it first." >&2
    exit 1
  fi
done

# Same environment as the e2e runner: no sync, central role, access control on.
SERVER_ENV=(
  APP__SYNC__URL= APP__SYNC__USERNAME= APP__SYNC__PASSWORD_SHA256= APP__SYNC__INTERVAL_SECONDS=0
  APP__SERVER__OVERRIDE_IS_CENTRAL_SERVER=true
  APP__SERVER__DEBUG_NO_ACCESS_CONTROL=false
  # The cached build is a debug build: generating a report (the Tera templates
  # recurse deeply) overflows a worker thread's default 2 MB stack and aborts
  # the server. Threads spawned without an explicit size take this instead.
  RUST_MIN_STACK=16777216
)

# The e2e runner caches server builds by a hash of server/ (run-e2e.sh,
# server_source_key); reuse its entry when the source matches.
source_key() {
  local f files=()
  while IFS= read -r -d '' f; do
    [[ -f "$OMS_DIR/$f" ]] && files+=("$f")
  done < <(git -C "$OMS_DIR" ls-files -z --cached --others --exclude-standard server)
  {
    echo "host=$(uname -sm) profile=debug rustc=$(cd "$SERVER_DIR" && rustc -V 2>/dev/null) cache=v2"
    (cd "$OMS_DIR" && printf '%s\0' ${files[@]+"${files[@]}"} | xargs -0 shasum -a 256)
  } | shasum -a 256 | cut -c1-16
}
CACHED=${E2E_SERVER_CACHE_DIR:-$HOME/.cache/open-msupply/e2e-server}/$(source_key)
if [[ -x "$CACHED/remote_server" && -x "$CACHED/remote_server_cli" ]]; then
  BIN_DIR=$CACHED
  echo "Server: cached build $BIN_DIR"
else
  echo "Server: building (no cached build for this source)"
  (cd "$SERVER_DIR" && cargo build --bin remote_server --bin remote_server_cli)
  BIN_DIR=${CARGO_TARGET_DIR:-$SERVER_DIR/target}/debug
fi

PIDS=()
cleanup() {
  for pid in ${PIDS[@]+"${PIDS[@]}"}; do kill "$pid" 2>/dev/null || true; done
  sleep 2
  for pid in ${PIDS[@]+"${PIDS[@]}"}; do kill -9 "$pid" 2>/dev/null || true; done
  # vite runs under pnpm: make sure nothing is left on the ports.
  for port in "$SERVER_PORT" "$FE_PORT"; do
    lsof -t -iTCP:"$port" -sTCP:LISTEN 2>/dev/null | xargs kill -9 2>/dev/null || true
  done
  rm -rf "$SERVER_DIR/data/$DATAFILE" "$SERVER_DIR/app_data/$DB_NAME"
  rm -f "$SERVER_DIR/$DB_NAME".sqlite*
}
trap cleanup EXIT INT TERM

echo "Overlay: tools/overlay.json -> server/data/$DATAFILE"
node "$FE_DIR/scripts/e2e/apply-overlay.mjs" "$SERVER_DIR/data/e2e" "$HERE/tools/overlay.json" "$SERVER_DIR/data/$DATAFILE"

echo "Restoring $DB_NAME"
rm -f "$SERVER_DIR/$DB_NAME".sqlite*
(cd "$SERVER_DIR" && env MSUPPLY_NO_TEST_DB_TEMPLATE=1 APP__DATABASE__DATABASE_NAME="$DB_NAME" "${SERVER_ENV[@]}" \
  "$BIN_DIR/remote_server_cli" initialise-from-export -n "$DATAFILE" -r >"$LOG_DIR/init.log" 2>&1) || {
  tail -20 "$LOG_DIR/init.log" >&2
  exit 1
}

echo "Starting server on :$SERVER_PORT"
(cd "$SERVER_DIR" && exec env APP__DATABASE__DATABASE_NAME="$DB_NAME" APP__SERVER__PORT="$SERVER_PORT" \
  APP__SERVER__BASE_DIR="app_data/$DB_NAME" APP__LOGGING__MODE=Console "${SERVER_ENV[@]}" \
  "$BIN_DIR/remote_server" >"$LOG_DIR/server.log" 2>&1) &
PIDS+=($!)
for _ in $(seq 1 60); do
  curl -s -m 2 "http://localhost:$SERVER_PORT/graphql" -H 'Content-Type: application/json' \
    -d '{"query":"query { initialisationStatus { status } }"}' | grep -q INITIALISED && break
  sleep 2
done

echo "Starting front end on :$FE_PORT"
(cd "$FE_DIR" && exec env DEV_SERVER_PORT="$FE_PORT" GRAPHQL_PROXY_TARGET="http://localhost:$SERVER_PORT" \
  pnpm exec vite --strictPort >"$LOG_DIR/frontend.log" 2>&1) &
PIDS+=($!)
for _ in $(seq 1 60); do
  curl -s -m 2 -o /dev/null "http://localhost:$FE_PORT" && break
  sleep 2
done

if [[ "${NO_SEED:-}" != "1" ]]; then
  # One worker, as the e2e runner uses per server: the setup steps share one
  # database, and in parallel the stock step can skip itself (it checks a count).
  echo "Seeding: e2e data-setup"
  (cd "$FE_DIR" && BASE_URL="http://localhost:$FE_PORT" API_URL="http://localhost:$SERVER_PORT" E2E_RUN_TAG=docshots \
    pnpm exec playwright test --config e2e/playwright.config.ts --project data-setup --workers 1 >"$LOG_DIR/data-setup.log" 2>&1) || {
    tail -30 "$LOG_DIR/data-setup.log" >&2
    exit 1
  }
  echo "Seeding: docs records"
  (cd "$HERE" && OMS_URL="http://localhost:$FE_PORT" OMS_USERNAME=Admin OMS_PASSWORD=pass node tools/seed-docs.mjs) 2>&1 | tee "$LOG_DIR/seed.log" ||
    echo "Seeding stopped with an error (above); the stack stays up. Fix and rerun tools/seed-docs.mjs: it skips what exists."
  # Remote authorisation statuses have no mutation (they come from mSupply over
  # sync), so they are set straight in the database.
  echo "Seeding: approval statuses (tools/approvals.sql)"
  sqlite3 "$SERVER_DIR/$DB_NAME.sqlite" <"$HERE/tools/approvals.sql"
  # Program, indicator and site data with no mutation on this stack.
  echo "Seeding: programs, indicators, sites (tools/programs.sql)"
  sqlite3 "$SERVER_DIR/$DB_NAME.sqlite" <"$HERE/tools/programs.sql"
fi

echo "Ready: http://localhost:$FE_PORT (Admin / pass). Logs in work/stack-logs. Ctrl+C to stop."
wait
