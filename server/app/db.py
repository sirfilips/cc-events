from __future__ import annotations

import os
import sqlite3
import sys
import threading
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

from .services.mtg_swiss import calculate_recommended_rounds

DEFAULT_DB_PATH = Path(__file__).resolve().parent.parent / "club.db"


def resolve_db_path(db_path: str | Path | None = None) -> Path:
    if db_path is not None:
        return Path(db_path)
    env_path = os.environ.get("DB_PATH")
    if env_path:
        return Path(env_path)
    if getattr(sys, "frozen", False):
        base_dir = Path(os.environ.get("APPDATA") or Path.home()) / "CC-Events"
        return base_dir / "club.db"
    return DEFAULT_DB_PATH


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS players (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  nickname TEXT NOT NULL DEFAULT '',
  game TEXT NOT NULL DEFAULT 'warhammer' CHECK (game IN ('warhammer', 'magic')),
  elo_rating INTEGER NOT NULL DEFAULT 1500,
  matches_played INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS wh_matches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  table_number INTEGER NOT NULL,
  player1_id INTEGER NOT NULL REFERENCES players(id),
  player1_faction TEXT NOT NULL DEFAULT '',
  player2_id INTEGER NOT NULL REFERENCES players(id),
  player2_faction TEXT NOT NULL DEFAULT '',
  p1_primary INTEGER NOT NULL DEFAULT 0 CHECK (p1_primary BETWEEN 0 AND 50),
  p1_secondary INTEGER NOT NULL DEFAULT 0 CHECK (p1_secondary BETWEEN 0 AND 40),
  p1_battle_ready INTEGER NOT NULL DEFAULT 0 CHECK (p1_battle_ready IN (0, 10)),
  p2_primary INTEGER NOT NULL DEFAULT 0 CHECK (p2_primary BETWEEN 0 AND 50),
  p2_secondary INTEGER NOT NULL DEFAULT 0 CHECK (p2_secondary BETWEEN 0 AND 40),
  p2_battle_ready INTEGER NOT NULL DEFAULT 0 CHECK (p2_battle_ready IN (0, 10)),
  battle_round INTEGER NOT NULL DEFAULT 1 CHECK (battle_round BETWEEN 1 AND 5),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed')),
  p1_elo_before INTEGER,
  p1_elo_after INTEGER,
  p1_elo_delta INTEGER,
  p2_elo_before INTEGER,
  p2_elo_after INTEGER,
  p2_elo_delta INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS wh_score_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  match_id INTEGER NOT NULL REFERENCES wh_matches(id) ON DELETE CASCADE,
  snapshot_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS mtg_leagues (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  season TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
);

CREATE TABLE IF NOT EXISTS mtg_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  league_id INTEGER REFERENCES mtg_leagues(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  format TEXT NOT NULL CHECK (format IN ('draft', 'cube', 'constructed')),
  current_round INTEGER NOT NULL DEFAULT 0,
  total_rounds INTEGER NOT NULL DEFAULT 3,
  status TEXT NOT NULL DEFAULT 'seating' CHECK (status IN ('seating', 'active', 'completed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS mtg_event_players (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES mtg_events(id) ON DELETE CASCADE,
  player_id INTEGER NOT NULL REFERENCES players(id),
  seat_number INTEGER,
  dropped INTEGER NOT NULL DEFAULT 0 CHECK (dropped IN (0, 1)),
  UNIQUE(event_id, player_id)
);

CREATE TABLE IF NOT EXISTS mtg_pairings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES mtg_events(id) ON DELETE CASCADE,
  round_number INTEGER NOT NULL,
  table_number INTEGER NOT NULL,
  player1_id INTEGER NOT NULL REFERENCES players(id),
  player2_id INTEGER REFERENCES players(id),
  p1_wins INTEGER NOT NULL DEFAULT 0,
  p2_wins INTEGER NOT NULL DEFAULT 0,
  draws INTEGER NOT NULL DEFAULT 0,
  is_bye INTEGER NOT NULL DEFAULT 0 CHECK (is_bye IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed'))
);
"""


class DatabaseManager:
    """Thread-safe wrapper around sqlite3 with automatic WAL and schema initialization."""

    def __init__(self, db_path: str | Path | None = None) -> None:
        self.path = resolve_db_path(db_path)
        if str(self.path) != ":memory:":
            self.path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self.conn = sqlite3.connect(str(self.path), check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA journal_mode = WAL")
        self.conn.execute("PRAGMA foreign_keys = ON")
        self.conn.executescript(SCHEMA_SQL)
        cols = [
            row["name"]
            for row in self.conn.execute("PRAGMA table_info(mtg_events)").fetchall()
        ]
        if "total_rounds" not in cols:
            self.conn.execute(
                "ALTER TABLE mtg_events ADD COLUMN total_rounds INTEGER NOT NULL DEFAULT 3"
            )
            existing_events = self.conn.execute(
                """
                SELECT e.id, e.current_round,
                       (SELECT COUNT(*) FROM mtg_event_players ep WHERE ep.event_id = e.id AND ep.dropped = 0) AS active_count
                FROM mtg_events e
                """
            ).fetchall()
            for ev in existing_events:
                rounds = max(
                    int(ev["current_round"]),
                    calculate_recommended_rounds(int(ev["active_count"])),
                )
                self.conn.execute(
                    "UPDATE mtg_events SET total_rounds = ? WHERE id = ?",
                    (rounds, ev["id"]),
                )
        player_cols = [
            row["name"]
            for row in self.conn.execute("PRAGMA table_info(players)").fetchall()
        ]
        if "game" not in player_cols:
            self.conn.execute(
                "ALTER TABLE players ADD COLUMN game TEXT NOT NULL DEFAULT 'warhammer'"
            )
            self.conn.execute(
                """
                UPDATE players
                SET game = 'magic'
                WHERE id IN (SELECT DISTINCT player_id FROM mtg_event_players)
                  AND id NOT IN (
                    SELECT player1_id FROM wh_matches
                    UNION
                    SELECT player2_id FROM wh_matches
                  )
                """
            )
        self.conn.commit()

    @contextmanager
    def transaction(self) -> Iterator[sqlite3.Connection]:
        with self._lock:
            try:
                yield self.conn
                self.conn.commit()
            except Exception:
                self.conn.rollback()
                raise

    def fetchall(self, sql: str, params: tuple = ()) -> list[dict]:
        with self._lock:
            cur = self.conn.execute(sql, params)
            return [dict(row) for row in cur.fetchall()]

    def fetchone(self, sql: str, params: tuple = ()) -> dict | None:
        with self._lock:
            cur = self.conn.execute(sql, params)
            row = cur.fetchone()
            return dict(row) if row is not None else None

    def close(self) -> None:
        with self._lock:
            self.conn.close()


def init_db(db_path: str | Path | None = None) -> DatabaseManager:
    return DatabaseManager(db_path)
