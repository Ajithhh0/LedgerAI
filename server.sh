#!/bin/sh
# Runs LedgerAI on a server. Needs only Docker.
set -eu
cd "$(dirname "$0")"

compose() { docker compose -f compose.server.yaml --env-file .env.server "$@"; }

build() {
  [ -d apps ] || return 0 # deploy.sh sent it already built
  echo "Building. The first time takes a few minutes."
  compose build --quiet
}

settings() {
  mkdir -p backups && chmod 755 backups
  [ -f .env.server ] && return
  (
    umask 077
    {
      echo "# Made by server.sh. Keep it: the database only opens with this password."
      echo "DB_PASSWORD=$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')"
      echo "RUN_AS=$(id -u):$(id -g)"
      echo "# Set to true to let someone make an account, then back to false. Start again after."
      echo "REGISTRATION_OPEN=false"
      echo "WEB_PORT=3000"
    } >.env.server
  )
  echo "Made .env.server with a new database password."
}

case "${1:-}" in
  start)
    settings
    build
    compose up -d --wait db backup
    # Before a new version changes anything.
    compose exec -T backup sh /backup.sh now
    compose up -d --wait --remove-orphans
    port=$(sed -n 's/^WEB_PORT=//p' .env.server)
    echo "LedgerAI is running on http://127.0.0.1:${port:-3000}"
    ;;
  stop) compose stop ;;
  status) compose ps ;;
  logs) compose logs --tail 100 -f ;;
  backup) compose exec -T backup sh /backup.sh now ;;
  restore)
    settings
    [ -n "${2:-}" ] || { ls -1r backups; echo "Which one? ./server.sh restore <file>"; exit 1; }
    [ -f "backups/$2" ] || { echo "There is no backups/$2"; exit 1; }
    build
    compose stop web api
    compose up -d --wait db backup
    compose exec -T backup sh /backup.sh restore "$2"
    compose up -d --wait
    ;;
  reset-password) compose exec api python -m budget_api.reset_password ;;
  *)
    echo "Use: ./server.sh start | stop | status | logs | backup | restore <file> | reset-password"
    exit 2
    ;;
esac
