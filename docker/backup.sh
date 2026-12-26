#!/bin/sh
# Backs up the database. `daily` runs for good, `now` makes one, `restore <file>` goes back to one.
set -eu
umask 077
cd /backups

files() {
  # Only the ones made here, newest first. Anything else in the folder is left alone.
  ls | grep -E '^budget-[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}\.dump$' | sort -r || true
}

make() {
  name="budget-$(date -u +%Y-%m-%d-%H%M%S).dump"
  part=".$name.part"
  # Reading all of it back proves it is whole. Only then does it get its real name.
  if pg_dump -Fc -f "$part" "$PGDATABASE" && pg_restore -f /dev/null "$part"; then
    mv "$part" "$name"
    echo "Backed up to $name"
  else
    rm -f "$part"
    echo "BACKUP FAILED" >&2
    return 1
  fi
  # Keep the last 14 days that have one, and the newest of each of 12 months.
  files | awk '{
    day = substr($0, 8, 10); month = substr($0, 8, 7); keep = 0
    if (!(day in days)) { days[day] = ++d }
    if (days[day] <= 14) keep = 1
    if (!(month in months)) { months[month] = ++m; if (m <= 12) keep = 1 }
    if (!keep) print
  }' | while read -r old; do rm -f -- "$old"; done
}

restore() {
  if [ -z "${1:-}" ] || [ ! -f "$(basename "$1")" ]; then
    echo "Which one? For example: pnpm db:restore $(files | head -n 1)"
    ls -r | grep '\.dump$' || echo "There are no backups yet."
    return 1
  fi
  file=$(basename "$1")
  busy="SELECT count(*) FROM pg_stat_activity WHERE datname = '$PGDATABASE'"
  if [ "$(psql -d postgres -Atc "$busy")" != 0 ]; then
    echo "Stop the app first (Ctrl+C where it runs), then try again."
    return 1
  fi
  echo "Saving what is there now, in case you want it back."
  make
  # Filled in on the side and swapped in whole, so a bad file changes nothing.
  dropdb --if-exists "${PGDATABASE}_restoring"
  createdb "${PGDATABASE}_restoring"
  if ! pg_restore --exit-on-error --no-owner -d "${PGDATABASE}_restoring" "$file"; then
    dropdb "${PGDATABASE}_restoring"
    echo "That file couldn't be restored. Nothing was changed."
    return 1
  fi
  psql -d postgres -qv ON_ERROR_STOP=1 --single-transaction \
    -c "ALTER DATABASE \"$PGDATABASE\" RENAME TO \"${PGDATABASE}_replaced\"" \
    -c "ALTER DATABASE \"${PGDATABASE}_restoring\" RENAME TO \"$PGDATABASE\""
  dropdb "${PGDATABASE}_replaced"
  echo "Restored $file. Start the app again with: pnpm phone"
}

case "${1:-}" in
  now) make ;;
  restore) restore "${2:-}" ;;
  daily)
    while true; do
      # Checked often, because a laptop is asleep at any fixed hour.
      files | grep -q "^budget-$(date -u +%Y-%m-%d)" || make || true
      sleep 900
    done
    ;;
  *) echo "Use: backup.sh daily | now | restore <file>" >&2; exit 2 ;;
esac
