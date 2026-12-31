"""Local money tracker: principal put out and how much has come back."""

import json
import logging
import os
import re
import sqlite3
from contextlib import contextmanager
from datetime import date
from decimal import Decimal, InvalidOperation
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "tracker.db"
INDEX_PATH = BASE_DIR / "static" / "index.html"
HOST = "127.0.0.1"
DEFAULT_PORT = 8000
KINDS = ("investment", "loan")
MAX_BODY_BYTES = 64 * 1024
MAX_AMOUNT = Decimal("1e12")
MAX_NAME_CHARS = 100
MAX_NOTE_CHARS = 500
LOG = logging.getLogger(__name__)

SCHEMA = """
CREATE TABLE IF NOT EXISTS entries(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK(kind IN ('investment','loan')),
  name TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
  date TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS repayments(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
  date TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')));
"""


class ApiError(Exception):
    """An error that is reported to the client as JSON."""

    def __init__(self, message: str,
                 status: HTTPStatus = HTTPStatus.BAD_REQUEST) -> None:
        super().__init__(message)
        self.status = status


@contextmanager
def database():
    """Yield a fresh connection and always close it."""
    conn = sqlite3.connect(DB_PATH)
    try:
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        yield conn
    finally:
        conn.close()


def parse_amount(value: object) -> int:
    """Return the amount in paise, or raise a 400 error."""
    invalid = ApiError("Enter a valid amount")
    if isinstance(value, bool) or not isinstance(value, (str, int, Decimal)):
        raise invalid
    try:
        amount = Decimal(value)
    except InvalidOperation:
        raise invalid from None
    if not amount.is_finite() or amount <= 0:
        raise ApiError("Amount must be greater than zero")
    if amount > MAX_AMOUNT:
        raise ApiError("Amount is too large")
    if amount.as_tuple().exponent < -2:
        raise ApiError("Amount can have at most 2 decimal places")
    return int(amount * 100)


def _parse_date(value: object) -> str:
    try:
        if date.fromisoformat(value).isoformat() == value:
            return value
    except (TypeError, ValueError):
        pass
    raise ApiError("Date must be YYYY-MM-DD")


def _parse_note(value: object) -> str:
    if value is None:
        return ""
    if not isinstance(value, str) or len(value) > MAX_NOTE_CHARS:
        raise ApiError("Note must be 500 characters or fewer")
    return value


def parse_entry(body: dict) -> tuple:
    """Validate an entry body into (kind, name, cents, date, note)."""
    kind, name = body.get("kind"), body.get("name")
    if kind not in KINDS:
        raise ApiError("Kind must be investment or loan")
    name = name.strip() if isinstance(name, str) else ""
    if not 1 <= len(name) <= MAX_NAME_CHARS:
        raise ApiError("Name must be 1 to 100 characters")
    return (kind, name, parse_amount(body.get("amount")),
            _parse_date(body.get("date")), _parse_note(body.get("note")))


def _entry_json(row: sqlite3.Row, repayments: list) -> dict:
    repaid = sum(r["amount_cents"] for r in repayments)
    outstanding = row["amount_cents"] - repaid
    keys = ("id", "kind", "name", "amount_cents", "date", "note")
    return {**{key: row[key] for key in keys},
            "repaid_cents": repaid, "outstanding_cents": outstanding,
            "status": "settled" if outstanding == 0 else "open",
            "repayments": repayments}


def load_entries(conn: sqlite3.Connection, entry_id: int | None = None) -> list:
    """Return all entries, or only the one with entry_id, newest first."""
    args = (entry_id, entry_id)
    rows = conn.execute(
        "SELECT * FROM entries WHERE ? IS NULL OR id = ?"
        " ORDER BY date DESC, id DESC", args).fetchall()
    grouped = {row["id"]: [] for row in rows}
    for r in conn.execute(
            "SELECT * FROM repayments WHERE ? IS NULL OR entry_id = ?"
            " ORDER BY date, id", args):
        grouped[r["entry_id"]].append(
            {key: r[key] for key in ("id", "amount_cents", "date", "note")})
    entries = [_entry_json(row, grouped[row["id"]]) for row in rows]
    return sorted(entries, key=lambda e: e["status"] == "settled")


def _totals(entries: list) -> dict:
    out = sum(e["amount_cents"] for e in entries)
    returned = sum(e["repaid_cents"] for e in entries)
    return {"total_out_cents": out, "total_returned_cents": returned,
            "outstanding_cents": out - returned}


def _list_entries() -> dict:
    with database() as conn, conn:
        conn.execute("BEGIN")  # both reads see the same snapshot
        entries = load_entries(conn)
    summary = _totals(entries)
    summary["by_kind"] = {
        kind: _totals([e for e in entries if e["kind"] == kind])
        for kind in KINDS}
    summary["open_count"] = sum(e["status"] == "open" for e in entries)
    return {"entries": entries, "summary": summary}


def _create_entry(body: dict) -> dict:
    values = parse_entry(body)
    with database() as conn, conn:
        new_id = conn.execute(
            "INSERT INTO entries(kind, name, amount_cents, date, note)"
            " VALUES (?, ?, ?, ?, ?)", values).lastrowid
        return load_entries(conn, new_id)[0]


def _find_entry(conn: sqlite3.Connection, entry_id: int) -> dict:
    entries = load_entries(conn, entry_id)
    if not entries:
        raise ApiError("Not found", HTTPStatus.NOT_FOUND)
    return entries[0]


def _update_entry(entry_id: int, body: dict) -> dict:
    values = parse_entry(body)
    with database() as conn, conn:
        conn.execute("BEGIN IMMEDIATE")  # no repayment between check and write
        repaid = _find_entry(conn, entry_id)["repaid_cents"]
        if values[2] < repaid:
            raise ApiError("Amount can't be less than what's already "
                           f"been returned ({Decimal(repaid) / 100:.2f})")
        conn.execute(
            "UPDATE entries SET kind = ?, name = ?, amount_cents = ?,"
            " date = ?, note = ? WHERE id = ?", (*values, entry_id))
        return _find_entry(conn, entry_id)


def _create_repayment(entry_id: int, body: dict) -> dict:
    cents = parse_amount(body.get("amount"))
    paid_on = _parse_date(body.get("date"))
    note = _parse_note(body.get("note"))
    with database() as conn, conn:
        conn.execute("BEGIN IMMEDIATE")  # concurrent requests can't over-repay
        owed = _find_entry(conn, entry_id)["outstanding_cents"]
        if cents > owed:
            raise ApiError(
                f"That's more than what's still owed ({Decimal(owed) / 100:.2f})")
        new_id = conn.execute(
            "INSERT INTO repayments(entry_id, amount_cents, date, note)"
            " VALUES (?, ?, ?, ?)", (entry_id, cents, paid_on, note)).lastrowid
    return {"id": new_id, "amount_cents": cents, "date": paid_on, "note": note}


def _delete_row(sql: str, row_id: int) -> None:
    with database() as conn, conn:
        if conn.execute(sql, (row_id,)).rowcount == 0:
            raise ApiError("Not found", HTTPStatus.NOT_FOUND)


class Handler(BaseHTTPRequestHandler):
    """Serves the page and the JSON API."""

    allowed_hosts: frozenset = frozenset()  # set in main()

    def _dispatch(self) -> None:
        try:
            # Blocks DNS-rebinding pages from reaching the API.
            if self.headers.get("Host", "") not in self.allowed_hosts:
                raise ApiError("Forbidden", HTTPStatus.FORBIDDEN)
            self._route(urlsplit(self.path).path)
        except ApiError as error:
            self._send_json(error.status, {"error": str(error)})
        except Exception:
            LOG.exception("Request failed: %s %s", self.command, self.path)
            self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR,
                            {"error": "Something went wrong on the server"})

    do_GET = do_POST = do_PUT = do_DELETE = do_PATCH = _dispatch

    def _route(self, path: str) -> None:
        item = re.fullmatch(r"/api/(entries|repayments)/(\d{1,18})", path)
        sub = re.fullmatch(r"/api/entries/(\d{1,18})/repayments", path)
        match (self.command, path):
            case ("GET", "/"):
                self._send_body(HTTPStatus.OK, INDEX_PATH.read_bytes(),
                                "text/html; charset=utf-8")
            case ("GET", "/api/entries"):
                self._send_json(HTTPStatus.OK, _list_entries())
            case ("POST", "/api/entries"):
                self._send_json(HTTPStatus.CREATED,
                                _create_entry(self._read_body()))
            case ("POST", _) if sub:
                self._send_json(HTTPStatus.CREATED, _create_repayment(
                    int(sub[1]), self._read_body()))
            case ("PUT", _) if item and item[1] == "entries":
                self._send_json(HTTPStatus.OK, _update_entry(
                    int(item[2]), self._read_body()))
            case ("DELETE", _) if item:
                _delete_row(f"DELETE FROM {item[1]} WHERE id = ?", int(item[2]))
                self._send_body(HTTPStatus.NO_CONTENT)
            case _:
                raise ApiError("Not found", HTTPStatus.NOT_FOUND)

    def _read_body(self) -> dict:
        # Other websites can only send blind form/text posts, never JSON.
        content_type = self.headers.get("Content-Type", "")
        if content_type.split(";")[0].strip().lower() != "application/json":
            raise ApiError("Content-Type must be application/json",
                           HTTPStatus.UNSUPPORTED_MEDIA_TYPE)
        header = self.headers.get("Content-Length", "0")
        if not re.fullmatch(r"[0-9]{1,12}", header):
            raise ApiError("Invalid Content-Length")
        length = int(header)
        if length > MAX_BODY_BYTES:
            raise ApiError("Request too large", HTTPStatus.CONTENT_TOO_LARGE)
        try:
            body = json.loads(self.rfile.read(length), parse_float=Decimal)
        except (ValueError, RecursionError):
            raise ApiError("Invalid JSON") from None
        if not isinstance(body, dict):
            raise ApiError("Invalid JSON")
        return body

    def _send_json(self, status: HTTPStatus, data: dict) -> None:
        self._send_body(status, json.dumps(data).encode(), "application/json")

    def _send_body(self, status: HTTPStatus, body: bytes = b"",
                   content_type: str = "") -> None:
        self.send_response(status)
        if content_type:
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format: str, *args: object) -> None:
        # args[1] is the status code on per-request lines
        if len(args) > 1 and str(args[1])[:1] in ("2", "3"):
            return
        super().log_message(format, *args)


def main() -> None:
    """Create the schema and serve until Ctrl+C."""
    port = int(os.environ.get("PORT", DEFAULT_PORT))
    with database() as conn:
        conn.executescript(SCHEMA)
    Handler.allowed_hosts = frozenset(
        {f"{HOST}:{port}", f"localhost:{port}"})
    server = ThreadingHTTPServer((HOST, port), Handler)
    print(f"Money tracker running at http://{HOST}:{port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
