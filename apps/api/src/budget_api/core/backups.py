"""When the database was last backed up. The backups are made by docker/backup.sh."""

from datetime import UTC, datetime
from pathlib import Path


def last_backup(folder: Path) -> datetime | None:
    """Read from the file's name, which stays right when files are copied around."""
    made = []
    try:
        for path in folder.glob("budget-*.dump"):
            try:
                made.append(datetime.strptime(path.stem, "budget-%Y-%m-%d-%H%M%S"))
            except ValueError:
                continue
    except OSError:
        return None
    return max(made).replace(tzinfo=UTC) if made else None
