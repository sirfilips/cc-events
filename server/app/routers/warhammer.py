from __future__ import annotations

import json
from typing import Awaitable, Callable

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from ..db import DatabaseManager
from ..services.elo import calculate_warhammer_elo
from ..services.state import query_players_with_last_delta, query_wh_matches


def _clamp(val: int | float, min_val: int, max_val: int) -> int:
    return max(min_val, min(max_val, round(val)))


class CreateWhMatchBody(BaseModel):
    table_number: int
    player1_id: int
    player1_faction: str = ""
    player2_id: int
    player2_faction: str = ""


class UpdateWhScoreBody(BaseModel):
    p1_primary: int | None = None
    p1_secondary: int | None = None
    p1_battle_ready: int | None = None
    p2_primary: int | None = None
    p2_secondary: int | None = None
    p2_battle_ready: int | None = None
    battle_round: int | None = None


def create_warhammer_router(
    db: DatabaseManager, broadcast_live: Callable[[], Awaitable[None]]
) -> APIRouter:
    router = APIRouter(prefix="/api/wh", tags=["warhammer"])

    @router.get("/matches")
    async def get_matches():
        return {
            "active": query_wh_matches(db, "active"),
            "completed": query_wh_matches(db, "completed"),
        }

    @router.get("/leaderboard")
    async def get_leaderboard():
        return query_players_with_last_delta(db, "elo", game="warhammer")

    @router.post("/matches", status_code=201)
    async def create_match(body: CreateWhMatchBody):
        if body.table_number < 1:
            raise HTTPException(400, "Numero tavolo non valido.")
        if body.player1_id == body.player2_id:
            raise HTTPException(400, "Seleziona due giocatori diversi per il tavolo.")

        p1 = db.fetchone("SELECT id, game FROM players WHERE id = ?", (body.player1_id,))
        p2 = db.fetchone("SELECT id, game FROM players WHERE id = ?", (body.player2_id,))
        if p1 is None or p2 is None:
            raise HTTPException(404, "Uno dei giocatori non esiste.")
        if p1["game"] != "warhammer" or p2["game"] != "warhammer":
            raise HTTPException(
                400, "Seleziona solo giocatori dell'anagrafica Warhammer."
            )

        existing_table = db.fetchone(
            "SELECT id FROM wh_matches WHERE status = 'active' AND table_number = ?",
            (body.table_number,),
        )
        if existing_table is not None:
            raise HTTPException(
                409, f"Il Tavolo {body.table_number} ha già una partita attiva."
            )

        with db.transaction() as conn:
            cur = conn.execute(
                """
                INSERT INTO wh_matches (table_number, player1_id, player1_faction, player2_id, player2_faction)
                VALUES (?, ?, ?, ?, ?)
                """,
                (
                    body.table_number,
                    body.player1_id,
                    body.player1_faction.strip(),
                    body.player2_id,
                    body.player2_faction.strip(),
                ),
            )
            match_id = cur.lastrowid

        created = next(
            (m for m in query_wh_matches(db, "active") if m["id"] == match_id),
            None,
        )
        await broadcast_live()
        return created

    @router.patch("/matches/{match_id}/score")
    async def update_score(match_id: int, body: UpdateWhScoreBody):
        match = db.fetchone("SELECT * FROM wh_matches WHERE id = ?", (match_id,))
        if match is None:
            raise HTTPException(404, "Partita non trovata.")
        if match["status"] != "active":
            raise HTTPException(
                400, "La partita è già conclusa e non può essere modificata."
            )

        next_p1_primary = (
            _clamp(body.p1_primary, 0, 50)
            if body.p1_primary is not None
            else match["p1_primary"]
        )
        next_p1_secondary = (
            _clamp(body.p1_secondary, 0, 40)
            if body.p1_secondary is not None
            else match["p1_secondary"]
        )
        next_p1_br = (
            10
            if (body.p1_battle_ready is not None and body.p1_battle_ready >= 10)
            else (0 if body.p1_battle_ready is not None else match["p1_battle_ready"])
        )

        next_p2_primary = (
            _clamp(body.p2_primary, 0, 50)
            if body.p2_primary is not None
            else match["p2_primary"]
        )
        next_p2_secondary = (
            _clamp(body.p2_secondary, 0, 40)
            if body.p2_secondary is not None
            else match["p2_secondary"]
        )
        next_p2_br = (
            10
            if (body.p2_battle_ready is not None and body.p2_battle_ready >= 10)
            else (0 if body.p2_battle_ready is not None else match["p2_battle_ready"])
        )

        next_round = (
            _clamp(body.battle_round, 1, 5)
            if body.battle_round is not None
            else match["battle_round"]
        )

        changed = (
            next_p1_primary != match["p1_primary"]
            or next_p1_secondary != match["p1_secondary"]
            or next_p1_br != match["p1_battle_ready"]
            or next_p2_primary != match["p2_primary"]
            or next_p2_secondary != match["p2_secondary"]
            or next_p2_br != match["p2_battle_ready"]
            or next_round != match["battle_round"]
        )

        if changed:
            snapshot = {
                "p1_primary": match["p1_primary"],
                "p1_secondary": match["p1_secondary"],
                "p1_battle_ready": match["p1_battle_ready"],
                "p2_primary": match["p2_primary"],
                "p2_secondary": match["p2_secondary"],
                "p2_battle_ready": match["p2_battle_ready"],
                "battle_round": match["battle_round"],
            }
            with db.transaction() as conn:
                conn.execute(
                    "INSERT INTO wh_score_logs (match_id, snapshot_json) VALUES (?, ?)",
                    (match_id, json.dumps(snapshot)),
                )
                conn.execute(
                    """
                    UPDATE wh_matches
                    SET p1_primary = ?, p1_secondary = ?, p1_battle_ready = ?,
                        p2_primary = ?, p2_secondary = ?, p2_battle_ready = ?,
                        battle_round = ?
                    WHERE id = ?
                    """,
                    (
                        next_p1_primary,
                        next_p1_secondary,
                        next_p1_br,
                        next_p2_primary,
                        next_p2_secondary,
                        next_p2_br,
                        next_round,
                        match_id,
                    ),
                )
            await broadcast_live()

        return next(
            (m for m in query_wh_matches(db, "active") if m["id"] == match_id),
            None,
        )

    @router.post("/matches/{match_id}/undo")
    async def undo_match(match_id: int):
        match = db.fetchone("SELECT * FROM wh_matches WHERE id = ?", (match_id,))
        if match is None:
            raise HTTPException(404, "Partita non trovata.")
        if match["status"] != "active":
            raise HTTPException(400, "Partita già conclusa.")

        latest_log = db.fetchone(
            "SELECT * FROM wh_score_logs WHERE match_id = ? ORDER BY id DESC LIMIT 1",
            (match_id,),
        )
        if latest_log is None:
            raise HTTPException(400, "Nessuna azione precedente da annullare.")

        snap = json.loads(latest_log["snapshot_json"])
        with db.transaction() as conn:
            conn.execute(
                """
                UPDATE wh_matches
                SET p1_primary = ?, p1_secondary = ?, p1_battle_ready = ?,
                    p2_primary = ?, p2_secondary = ?, p2_battle_ready = ?,
                    battle_round = ?
                WHERE id = ?
                """,
                (
                    snap["p1_primary"],
                    snap["p1_secondary"],
                    snap["p1_battle_ready"],
                    snap["p2_primary"],
                    snap["p2_secondary"],
                    snap["p2_battle_ready"],
                    snap["battle_round"],
                    match_id,
                ),
            )
            conn.execute("DELETE FROM wh_score_logs WHERE id = ?", (latest_log["id"],))

        await broadcast_live()
        return next(
            (m for m in query_wh_matches(db, "active") if m["id"] == match_id),
            None,
        )

    @router.post("/matches/{match_id}/complete")
    async def complete_match(match_id: int):
        with db.transaction() as conn:
            row = conn.execute(
                "SELECT * FROM wh_matches WHERE id = ?", (match_id,)
            ).fetchone()
            if row is None:
                raise HTTPException(404, "Partita non trovata.")
            match = dict(row)
            if match["status"] == "completed":
                raise HTTPException(400, "Partita già chiusa.")

            p1 = dict(
                conn.execute(
                    "SELECT id, elo_rating, matches_played FROM players WHERE id = ?",
                    (match["player1_id"],),
                ).fetchone()
            )
            p2 = dict(
                conn.execute(
                    "SELECT id, elo_rating, matches_played FROM players WHERE id = ?",
                    (match["player2_id"],),
                ).fetchone()
            )

            p1_total = (
                match["p1_primary"] + match["p1_secondary"] + match["p1_battle_ready"]
            )
            p2_total = (
                match["p2_primary"] + match["p2_secondary"] + match["p2_battle_ready"]
            )

            elo = calculate_warhammer_elo(
                p1["elo_rating"],
                p1["matches_played"],
                p1_total,
                p2["elo_rating"],
                p2["matches_played"],
                p2_total,
            )

            conn.execute(
                """
                UPDATE wh_matches
                SET status = 'completed',
                    p1_elo_before = ?, p1_elo_after = ?, p1_elo_delta = ?,
                    p2_elo_before = ?, p2_elo_after = ?, p2_elo_delta = ?,
                    completed_at = datetime('now')
                WHERE id = ?
                """,
                (
                    p1["elo_rating"],
                    elo["p1After"],
                    elo["p1Delta"],
                    p2["elo_rating"],
                    elo["p2After"],
                    elo["p2Delta"],
                    match_id,
                ),
            )
            conn.execute(
                "UPDATE players SET elo_rating = ?, matches_played = matches_played + 1 WHERE id = ?",
                (elo["p1After"], p1["id"]),
            )
            conn.execute(
                "UPDATE players SET elo_rating = ?, matches_played = matches_played + 1 WHERE id = ?",
                (elo["p2After"], p2["id"]),
            )

        await broadcast_live()
        return next(
            (m for m in query_wh_matches(db, "completed") if m["id"] == match_id),
            None,
        )

    @router.delete("/matches/{match_id}")
    async def delete_match(match_id: int):
        match = db.fetchone("SELECT status FROM wh_matches WHERE id = ?", (match_id,))
        if match is None:
            raise HTTPException(404, "Partita non trovata.")
        if match["status"] == "completed":
            raise HTTPException(400, "Non puoi annullare una partita già chiusa.")

        with db.transaction() as conn:
            conn.execute("DELETE FROM wh_matches WHERE id = ?", (match_id,))

        await broadcast_live()
        return {"ok": True}

    return router
