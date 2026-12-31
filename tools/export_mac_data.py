"""Export tracker.db as a backup file that the phone app can import."""

import json
import sqlite3
import sys
from contextlib import closing
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DB_PATH = ROOT / "tracker.db"
PUBLISHED_DIR = ROOT / "docs"
DEFAULT_OUTPUT = ROOT / "money-tracker-backup-from-mac.json"
ENTRY_SQL = ("SELECT id, kind, name, amount_cents, date, note, created_at"
             " FROM entries ORDER BY id")
REPAYMENT_SQL = ("SELECT id, entry_id, amount_cents, date, note, created_at"
                 " FROM repayments ORDER BY id")


def _is_published(path: Path) -> bool:
    """Say whether path is docs/ or inside it, whatever its spelling."""
    return any(part.exists() and part.samefile(PUBLISHED_DIR)
               for part in (path, *path.parents))


def read_backup() -> dict:
    """Return the database contents in the backup format."""
    uri = DB_PATH.as_uri() + "?mode=ro"
    with closing(sqlite3.connect(uri, uri=True)) as conn:
        conn.row_factory = sqlite3.Row
        conn.execute("BEGIN")  # both reads see the same snapshot
        entries = [dict(row) for row in conn.execute(ENTRY_SQL)]
        repayments = [dict(row) for row in conn.execute(REPAYMENT_SQL)]
    return {
        "version": 1,
        "next_entry_id": max((e["id"] for e in entries), default=0) + 1,
        "next_repayment_id":
            max((r["id"] for r in repayments), default=0) + 1,
        "entries": entries,
        "repayments": repayments,
    }


def main() -> None:
    """Write the backup to argv[1] or the default path."""
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_OUTPUT
    target = target.resolve()
    if _is_published(target):
        sys.exit("Refusing to write inside docs/: that folder is published")
    backup = read_backup()
    target.write_text(json.dumps(backup, indent=2), encoding="utf-8")
    print(f"Exported {len(backup['entries'])} entries and "
          f"{len(backup['repayments'])} returns to {target}")


if __name__ == "__main__":
    main()
