from __future__ import annotations

import threading
import time
from typing import Literal

from ..db import DatabaseManager
from .elo import compute_elo_stakes_preview
from .mtg_standings import compute_event_standings, compute_league_standings

WarhammerScreenMode = Literal["warhammer_live", "warhammer_elo"]
MagicScreenMode = Literal["magic_event", "magic_league"]
TimerChannel = Literal["warhammer", "magic"]


class RoomTimerManager:
    """Server-authoritative timer with overtime (+MM:SS) count-up support."""

    def __init__(self, default_minutes: int = 150) -> None:
        self._lock = threading.Lock()
        self.duration_seconds: int = default_minutes * 60
        self.remaining_seconds: int = default_minutes * 60
        self.is_running: bool = False
        self._last_tick_ms: int | None = None

    @staticmethod
    def _now_ms() -> int:
        return int(time.time() * 1000)

    def _sync_elapsed_locked(self) -> int:
        if not self.is_running or self._last_tick_ms is None:
            return self.remaining_seconds
        now = self._now_ms()
        elapsed_sec = (now - self._last_tick_ms) // 1000
        if elapsed_sec > 0:
            self.remaining_seconds -= int(elapsed_sec)
            self._last_tick_ms += int(elapsed_sec) * 1000
        return self.remaining_seconds

    def check_zero_crossing(self) -> bool:
        with self._lock:
            if not self.is_running:
                return False
            prev = self.remaining_seconds
            current = self._sync_elapsed_locked()
            return prev > 0 and current <= 0

    def start(self) -> dict:
        with self._lock:
            self._sync_elapsed_locked()
            if not self.is_running:
                self.is_running = True
                self._last_tick_ms = self._now_ms()
            return self._public_state_locked()

    def pause(self) -> dict:
        with self._lock:
            self._sync_elapsed_locked()
            self.is_running = False
            self._last_tick_ms = None
            return self._public_state_locked()

    def reset(self) -> dict:
        with self._lock:
            self.is_running = False
            self._last_tick_ms = None
            self.remaining_seconds = self.duration_seconds
            return self._public_state_locked()

    def set_duration_minutes(self, minutes: int | float) -> dict:
        clamped_min = max(1, min(600, round(minutes)))
        with self._lock:
            self.duration_seconds = clamped_min * 60
            self.remaining_seconds = self.duration_seconds
            self.is_running = False
            self._last_tick_ms = None
            return self._public_state_locked()

    def get_public_state(self) -> dict:
        with self._lock:
            self._sync_elapsed_locked()
            return self._public_state_locked()

    def _public_state_locked(self) -> dict:
        return {
            "durationSeconds": self.duration_seconds,
            "remainingSeconds": self.remaining_seconds,
            "isRunning": self.is_running,
            "updatedAt": self._now_ms(),
        }


class ClubState:
    """Holds dual independent timers and dual independent projector screen channels."""

    def __init__(self) -> None:
        self.warhammer_timer = RoomTimerManager(150)
        self.magic_timer = RoomTimerManager(50)
        self.timers: dict[TimerChannel, RoomTimerManager] = {
            "warhammer": self.warhammer_timer,
            "magic": self.magic_timer,
        }
        self._screen_lock = threading.Lock()
        self._screens: dict = {
            "warhammer": {"mode": "warhammer_live"},
            "magic": {
                "mode": "magic_event",
                "selectedEventId": None,
                "selectedLeagueId": None,
            },
        }

    def get_timers_state(self) -> dict:
        return {
            "warhammer": self.warhammer_timer.get_public_state(),
            "magic": self.magic_timer.get_public_state(),
        }

    def get_projector_state(self) -> dict:
        with self._screen_lock:
            return {
                "warhammer": dict(self._screens["warhammer"]),
                "magic": dict(self._screens["magic"]),
            }

    def clear_deleted_event_from_projector(
        self, db: DatabaseManager, deleted_event_id: int
    ) -> None:
        with self._screen_lock:
            if self._screens["magic"]["selectedEventId"] == deleted_event_id:
                fallback = db.fetchone(
                    """
                    SELECT id FROM mtg_events
                    ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'seating' THEN 1 ELSE 2 END, id DESC
                    LIMIT 1
                    """
                )
                self._screens["magic"]["selectedEventId"] = (
                    fallback["id"] if fallback else None
                )

    def set_projector_state(self, db: DatabaseManager, payload: dict) -> dict:
        screen = payload.get("screen")
        with self._screen_lock:
            if screen == "warhammer":
                self._screens["warhammer"] = {"mode": payload["mode"]}
                return {
                    "warhammer": dict(self._screens["warhammer"]),
                    "magic": dict(self._screens["magic"]),
                }

            magic_cur = self._screens["magic"]
            next_mode = payload.get("mode") or magic_cur["mode"]
            selected_event_id = (
                payload["selectedEventId"]
                if "selectedEventId" in payload
                else magic_cur["selectedEventId"]
            )
            selected_league_id = (
                payload["selectedLeagueId"]
                if "selectedLeagueId" in payload
                else magic_cur["selectedLeagueId"]
            )

            if next_mode == "magic_event" and not selected_event_id:
                latest_event = db.fetchone(
                    """
                    SELECT id FROM mtg_events
                    ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'seating' THEN 1 ELSE 2 END, id DESC
                    LIMIT 1
                    """
                )
                selected_event_id = latest_event["id"] if latest_event else None

            if next_mode == "magic_league" and not selected_league_id:
                latest_league = db.fetchone(
                    """
                    SELECT id FROM mtg_leagues
                    ORDER BY is_active DESC, id DESC
                    LIMIT 1
                    """
                )
                selected_league_id = latest_league["id"] if latest_league else None

            self._screens["magic"] = {
                "mode": next_mode,
                "selectedEventId": selected_event_id,
                "selectedLeagueId": selected_league_id,
            }
            return {
                "warhammer": dict(self._screens["warhammer"]),
                "magic": dict(self._screens["magic"]),
            }


def query_wh_matches(
    db: DatabaseManager, status_filter: str | None = None
) -> list[dict]:
    where_clause = "WHERE m.status = ?" if status_filter else ""
    params = (status_filter,) if status_filter else ()
    rows = db.fetchall(
        f"""
        SELECT
          m.*,
          p1.name AS player1_name,
          p1.nickname AS player1_nickname,
          p1.elo_rating AS player1_elo,
          p1.matches_played AS player1_matches,
          p2.name AS player2_name,
          p2.nickname AS player2_nickname,
          p2.elo_rating AS player2_elo,
          p2.matches_played AS player2_matches,
          (SELECT COUNT(*) FROM wh_score_logs l WHERE l.match_id = m.id) AS undo_count
        FROM wh_matches m
        JOIN players p1 ON p1.id = m.player1_id
        JOIN players p2 ON p2.id = m.player2_id
        {where_clause}
        ORDER BY
          CASE WHEN m.status = 'active' THEN 0 ELSE 1 END,
          m.table_number ASC,
          m.completed_at DESC,
          m.id DESC
        """,
        params,
    )

    enriched: list[dict] = []
    for r in rows:
        p1_total = r["p1_primary"] + r["p1_secondary"] + r["p1_battle_ready"]
        p2_total = r["p2_primary"] + r["p2_secondary"] + r["p2_battle_ready"]
        elo_preview = (
            compute_elo_stakes_preview(
                r["player1_elo"],
                r["player1_matches"],
                r["player2_elo"],
                r["player2_matches"],
                p1_total,
                p2_total,
            )
            if r["status"] == "active"
            else None
        )
        enriched.append(
            {
                "id": r["id"],
                "table_number": r["table_number"],
                "player1_id": r["player1_id"],
                "player1_name": r["player1_name"],
                "player1_nickname": r["player1_nickname"],
                "player1_elo": r["player1_elo"],
                "player1_matches": r["player1_matches"],
                "player1_faction": r["player1_faction"],
                "player2_id": r["player2_id"],
                "player2_name": r["player2_name"],
                "player2_nickname": r["player2_nickname"],
                "player2_elo": r["player2_elo"],
                "player2_matches": r["player2_matches"],
                "player2_faction": r["player2_faction"],
                "p1_primary": r["p1_primary"],
                "p1_secondary": r["p1_secondary"],
                "p1_battle_ready": r["p1_battle_ready"],
                "p1_total": p1_total,
                "p2_primary": r["p2_primary"],
                "p2_secondary": r["p2_secondary"],
                "p2_battle_ready": r["p2_battle_ready"],
                "p2_total": p2_total,
                "battle_round": r["battle_round"],
                "status": r["status"],
                "p1_elo_before": r["p1_elo_before"],
                "p1_elo_after": r["p1_elo_after"],
                "p1_elo_delta": r["p1_elo_delta"],
                "p2_elo_before": r["p2_elo_before"],
                "p2_elo_after": r["p2_elo_after"],
                "p2_elo_delta": r["p2_elo_delta"],
                "undo_count": r["undo_count"],
                "elo_preview": elo_preview,
                "created_at": r["created_at"],
                "completed_at": r["completed_at"],
            }
        )
    return enriched


def query_players_with_last_delta(
    db: DatabaseManager,
    order_by: Literal["name", "elo"] = "name",
    limit: int | None = None,
    game: Literal["warhammer", "magic"] | None = None,
) -> list[dict]:
    order_sql = (
        "ORDER BY p.elo_rating DESC, p.matches_played DESC, p.name ASC"
        if order_by == "elo"
        else "ORDER BY p.name ASC"
    )
    where_sql = "WHERE p.game = ?" if game else ""
    limit_sql = f"LIMIT {int(limit)}" if limit else ""
    params = (game,) if game else ()

    return db.fetchall(
        f"""
        SELECT
          p.*,
          (
            SELECT CASE
              WHEN m.player1_id = p.id THEN m.p1_elo_delta
              ELSE m.p2_elo_delta
            END
            FROM wh_matches m
            WHERE m.status = 'completed' AND (m.player1_id = p.id OR m.player2_id = p.id)
            ORDER BY m.completed_at DESC, m.id DESC
            LIMIT 1
          ) AS last_elo_delta
        FROM players p
        {where_sql}
        {order_sql}
        {limit_sql}
        """,
        params,
    )


def get_event_detail(db: DatabaseManager, event_id: int) -> dict | None:
    event = db.fetchone(
        """
        SELECT e.*, l.name AS league_name
        FROM mtg_events e
        LEFT JOIN mtg_leagues l ON l.id = e.league_id
        WHERE e.id = ?
        """,
        (event_id,),
    )
    if event is None:
        return None

    players = db.fetchall(
        """
        SELECT ep.id, ep.event_id, ep.player_id, ep.seat_number, ep.dropped,
               p.name, p.nickname, p.elo_rating
        FROM mtg_event_players ep
        JOIN players p ON p.id = ep.player_id
        WHERE ep.event_id = ?
        ORDER BY COALESCE(ep.seat_number, 9999) ASC, p.name ASC
        """,
        (event_id,),
    )

    pairings = db.fetchall(
        """
        SELECT pr.*,
               p1.name AS player1_name, p1.nickname AS player1_nickname,
               p2.name AS player2_name, p2.nickname AS player2_nickname
        FROM mtg_pairings pr
        JOIN players p1 ON p1.id = pr.player1_id
        LEFT JOIN players p2 ON p2.id = pr.player2_id
        WHERE pr.event_id = ?
        ORDER BY pr.round_number ASC, pr.table_number ASC
        """,
        (event_id,),
    )

    standings = compute_event_standings(players, pairings)
    return {
        "event": event,
        "players": players,
        "pairings": pairings,
        "standings": standings,
    }


def get_league_detail(db: DatabaseManager, league_id: int) -> dict | None:
    league = db.fetchone("SELECT * FROM mtg_leagues WHERE id = ?", (league_id,))
    if league is None:
        return None

    events = db.fetchall(
        "SELECT * FROM mtg_events WHERE league_id = ? ORDER BY id DESC",
        (league_id,),
    )

    events_data: list[dict] = []
    enriched_events: list[dict] = []
    for ev in events:
        players = db.fetchall(
            """
            SELECT ep.player_id, ep.seat_number, ep.dropped, p.name, p.nickname
            FROM mtg_event_players ep
            JOIN players p ON p.id = ep.player_id
            WHERE ep.event_id = ?
            """,
            (ev["id"],),
        )
        pairings = db.fetchall(
            "SELECT * FROM mtg_pairings WHERE event_id = ?",
            (ev["id"],),
        )
        ev_standings = compute_event_standings(players, pairings)
        winner_name = (
            ev_standings[0]["name"]
            if int(ev["current_round"]) > 0
            and ev_standings
            and ev_standings[0]["matches_completed"] > 0
            else None
        )
        enriched_events.append(
            {
                **ev,
                "player_count": len(players),
                "winner_name": winner_name,
            }
        )
        events_data.append(
            {"eventId": ev["id"], "players": players, "pairings": pairings}
        )

    standings = compute_league_standings(events_data)
    return {
        "league": league,
        "events": enriched_events,
        "standings": standings,
    }


def build_live_snapshot(db: DatabaseManager, state: ClubState) -> dict:
    timers_state = state.get_timers_state()
    screens = state.get_projector_state()
    wh_active_matches = query_wh_matches(db, "active")
    wh_leaderboard = query_players_with_last_delta(db, "elo", game="warhammer")

    magic_event = None
    target_event_id = screens["magic"]["selectedEventId"]
    if not target_event_id:
        fallback_event = db.fetchone(
            """
            SELECT id FROM mtg_events
            ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'seating' THEN 1 ELSE 2 END, id DESC
            LIMIT 1
            """
        )
        target_event_id = fallback_event["id"] if fallback_event else None
    if target_event_id:
        magic_event = get_event_detail(db, target_event_id)

    magic_league = None
    target_league_id = screens["magic"]["selectedLeagueId"]
    if not target_league_id:
        fallback_league = db.fetchone(
            "SELECT id FROM mtg_leagues ORDER BY is_active DESC, id DESC LIMIT 1"
        )
        target_league_id = fallback_league["id"] if fallback_league else None
    if target_league_id:
        magic_league = get_league_detail(db, target_league_id)

    return {
        "timer": timers_state["warhammer"],
        "timers": timers_state,
        "screens": screens,
        "whActiveMatches": wh_active_matches,
        "whLeaderboard": wh_leaderboard,
        "magicEvent": magic_event,
        "magicLeague": magic_league,
    }
