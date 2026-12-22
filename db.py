"""
Local SQLite Database for AURALIS
---------------------------------
Replaces external MongoDB with a zero-config local SQLite file
(`auralis_local.db`) stored in the backend directory.
"""

import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional

DB_PATH = Path(__file__).resolve().parent / "auralis_local.db"


@contextmanager
def _get_conn() -> Iterator[sqlite3.Connection]:
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
    finally:
        conn.close()


def init_db() -> None:
    with _get_conn() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS call_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                source_file TEXT NOT NULL UNIQUE,
                started_at TEXT NOT NULL,
                ended_at TEXT NOT NULL,
                duration REAL NOT NULL DEFAULT 0.0,
                avg_trust_score REAL NOT NULL DEFAULT 0.0,
                min_trust_score REAL NOT NULL DEFAULT 0.0,
                final_prediction TEXT NOT NULL DEFAULT 'UNCERTAIN',
                language TEXT NOT NULL DEFAULT 'hi',
                transcript TEXT NOT NULL DEFAULT '',
                windows_analyzed INTEGER NOT NULL DEFAULT 0
            )
            """
        )
        conn.commit()


def find_user_by_email(email: str) -> Optional[Dict[str, Any]]:
    with _get_conn() as conn:
        row = conn.execute(
            "SELECT id, name, email, password_hash, created_at FROM users WHERE email = ?",
            (email,),
        ).fetchone()
        return dict(row) if row else None


def create_user(name: str, email: str, password_hash: str) -> int:
    created_at = datetime.now(timezone.utc).isoformat()
    with _get_conn() as conn:
        cur = conn.execute(
            "INSERT INTO users (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)",
            (name, email, password_hash, created_at),
        )
        conn.commit()
        return int(cur.lastrowid)


def upsert_call_history(
    source_file: str,
    started_at: str,
    ended_at: str,
    duration: float,
    avg_trust_score: float,
    min_trust_score: float,
    final_prediction: str,
    language: str,
    transcript: str,
    windows_analyzed: int,
) -> int:
    with _get_conn() as conn:
        conn.execute(
            """
            INSERT INTO call_history (
                source_file, started_at, ended_at, duration,
                avg_trust_score, min_trust_score, final_prediction,
                language, transcript, windows_analyzed
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(source_file) DO UPDATE SET
                ended_at = excluded.ended_at,
                duration = excluded.duration,
                avg_trust_score = excluded.avg_trust_score,
                min_trust_score = excluded.min_trust_score,
                final_prediction = excluded.final_prediction,
                language = excluded.language,
                transcript = excluded.transcript,
                windows_analyzed = excluded.windows_analyzed
            """,
            (
                source_file,
                started_at,
                ended_at,
                round(float(duration), 2),
                round(float(avg_trust_score), 2),
                round(float(min_trust_score), 2),
                str(final_prediction),
                str(language or "hi"),
                str(transcript or ""),
                int(windows_analyzed),
            ),
        )
        conn.commit()
        row = conn.execute(
            "SELECT id FROM call_history WHERE source_file = ?", (source_file,)
        ).fetchone()
        return int(row["id"]) if row else 0


def list_call_history(limit: int = 30) -> List[Dict[str, Any]]:
    with _get_conn() as conn:
        rows = conn.execute(
            """
            SELECT id, source_file, started_at, ended_at, duration,
                   avg_trust_score, min_trust_score, final_prediction,
                   language, transcript, windows_analyzed
            FROM call_history
            ORDER BY ended_at DESC
            LIMIT ?
            """,
            (max(1, min(int(limit), 200)),),
        ).fetchall()
        return [dict(r) for r in rows]


def delete_call_history(call_id: int) -> bool:
    with _get_conn() as conn:
        cur = conn.execute("DELETE FROM call_history WHERE id = ?", (int(call_id),))
        conn.commit()
        return cur.rowcount > 0
