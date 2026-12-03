from __future__ import annotations

import sqlite3
from typing import Awaitable, Callable

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from ..db import DatabaseManager
from ..services.mtg_swiss import (
    assign_random_seats,
    calculate_recommended_rounds,
    generate_constructed_round1_pairings,
    generate_pod_round1_pairings,
    generate_swiss_pairings,
)
from ..services.state import ClubState, get_event_detail, get_league_detail


class CreateLeagueBody(BaseModel):
    name: str = ""
    season: str = ""


class UpdateLeagueBody(BaseModel):
    name: str | None = None
    season: str | None = None
    is_active: bool | None = None


class CreateEventBody(BaseModel):
    name: str = ""
    format: str = ""
    league_id: int | str | None = None


class EnrollPlayerBody(BaseModel):
    player_id: int


class DropPlayerBody(BaseModel):
    dropped: bool = False


class UpdatePairingBody(BaseModel):
    status: str | None = None
    p1_wins: int | None = None
    p2_wins: int | None = None
    draws: int | None = None


def create_magic_router(
    db: DatabaseManager,
    state: ClubState,
    broadcast_live: Callable[[], Awaitable[None]],
) -> APIRouter:
    router = APIRouter(prefix="/api/mtg", tags=["magic"])

    def _sync_seating_total_rounds(conn: sqlite3.Connection, event_id: int) -> None:
        row = conn.execute(
            "SELECT COUNT(*) AS cnt FROM mtg_event_players WHERE event_id = ?",
            (event_id,),
        ).fetchone()
        cnt = int(row["cnt"]) if row else 0
        rounds = calculate_recommended_rounds(cnt)
        conn.execute(
            "UPDATE mtg_events SET total_rounds = ? WHERE id = ? AND current_round = 0",
            (rounds, event_id),
        )

    # --- LEAGUES ---
    @router.get("/leagues")
    async def list_leagues():
        return db.fetchall(
            """
            SELECT l.*,
                   (SELECT COUNT(*) FROM mtg_events e WHERE e.league_id = l.id) AS event_count
            FROM mtg_leagues l
            ORDER BY l.is_active DESC, l.id DESC
            """
        )

    @router.post("/leagues", status_code=201)
    async def create_league(body: CreateLeagueBody):
        name = body.name.strip()
        season = body.season.strip()
        if not name:
            raise HTTPException(400, "Il nome della lega è obbligatorio.")

        with db.transaction() as conn:
            cur = conn.execute(
                "INSERT INTO mtg_leagues (name, season, is_active) VALUES (?, ?, 1)",
                (name, season),
            )
            league_id = cur.lastrowid

        detail = get_league_detail(db, league_id)
        await broadcast_live()
        return detail

    @router.patch("/leagues/{league_id}")
    async def update_league(league_id: int, body: UpdateLeagueBody):
        existing = db.fetchone("SELECT * FROM mtg_leagues WHERE id = ?", (league_id,))
        if existing is None:
            raise HTTPException(404, "Lega non trovata.")

        name = body.name.strip() if body.name is not None else existing["name"]
        season = body.season.strip() if body.season is not None else existing["season"]
        is_active = (
            (1 if body.is_active else 0)
            if body.is_active is not None
            else existing["is_active"]
        )
        if not name:
            raise HTTPException(400, "Il nome non può essere vuoto.")

        with db.transaction() as conn:
            conn.execute(
                "UPDATE mtg_leagues SET name = ?, season = ?, is_active = ? WHERE id = ?",
                (name, season, is_active, league_id),
            )

        await broadcast_live()
        return get_league_detail(db, league_id)

    @router.get("/leagues/{league_id}")
    async def get_league(league_id: int):
        detail = get_league_detail(db, league_id)
        if detail is None:
            raise HTTPException(404, "Lega non trovata.")
        return detail

    # --- EVENTS ---
    @router.get("/events")
    async def list_events():
        return db.fetchall(
            """
            SELECT e.*, l.name AS league_name,
                   (SELECT COUNT(*) FROM mtg_event_players ep WHERE ep.event_id = e.id) AS player_count
            FROM mtg_events e
            LEFT JOIN mtg_leagues l ON l.id = e.league_id
            ORDER BY CASE e.status WHEN 'active' THEN 0 WHEN 'seating' THEN 1 ELSE 2 END, e.id DESC
            """
        )

    @router.post("/events", status_code=201)
    async def create_event(body: CreateEventBody):
        name = body.name.strip()
        if not name:
            raise HTTPException(400, "Il nome dell'evento è obbligatorio.")
        if body.format not in ("draft", "cube", "constructed"):
            raise HTTPException(400, "Formato evento non valido.")

        league_id: int | None = None
        if body.league_id not in (None, ""):
            league_id = int(body.league_id)
            league = db.fetchone(
                "SELECT id FROM mtg_leagues WHERE id = ?", (league_id,)
            )
            if league is None:
                raise HTTPException(404, "Lega selezionata non trovata.")

        with db.transaction() as conn:
            cur = conn.execute(
                """
                INSERT INTO mtg_events (league_id, name, format, current_round, status)
                VALUES (?, ?, ?, 0, 'seating')
                """,
                (league_id, name, body.format),
            )
            event_id = cur.lastrowid

        detail = get_event_detail(db, event_id)
        await broadcast_live()
        return detail

    @router.get("/events/{event_id}")
    async def get_event(event_id: int):
        detail = get_event_detail(db, event_id)
        if detail is None:
            raise HTTPException(404, "Evento non trovato.")
        return detail

    @router.delete("/events/{event_id}")
    async def delete_event(event_id: int):
        with db.transaction() as conn:
            cur = conn.execute("DELETE FROM mtg_events WHERE id = ?", (event_id,))
            if cur.rowcount == 0:
                raise HTTPException(404, "Evento non trovato.")

        state.clear_deleted_event_from_projector(db, event_id)
        await broadcast_live()
        return {"ok": True}

    # --- EVENT PLAYERS ---
    @router.post("/events/{event_id}/players", status_code=201)
    async def enroll_player(event_id: int, body: EnrollPlayerBody):
        ev = db.fetchone("SELECT * FROM mtg_events WHERE id = ?", (event_id,))
        if ev is None:
            raise HTTPException(404, "Evento non trovato.")
        if ev["status"] == "completed":
            raise HTTPException(400, "Evento già concluso.")

        player = db.fetchone(
            "SELECT id, game FROM players WHERE id = ?", (body.player_id,)
        )
        if player is None:
            raise HTTPException(404, "Giocatore non trovato.")
        if player["game"] != "magic":
            raise HTTPException(
                400, "Seleziona solo giocatori dell'anagrafica Magic."
            )

        try:
            with db.transaction() as conn:
                conn.execute(
                    "INSERT INTO mtg_event_players (event_id, player_id) VALUES (?, ?)",
                    (event_id, body.player_id),
                )
                _sync_seating_total_rounds(conn, event_id)
        except sqlite3.IntegrityError:
            raise HTTPException(409, "Giocatore già iscritto a questo evento.")

        await broadcast_live()
        return get_event_detail(db, event_id)

    @router.delete("/events/{event_id}/players/{player_id}")
    async def remove_player(event_id: int, player_id: int):
        ev = db.fetchone("SELECT * FROM mtg_events WHERE id = ?", (event_id,))
        if ev is None:
            raise HTTPException(404, "Evento non trovato.")
        if ev["current_round"] > 0:
            raise HTTPException(
                400,
                "A torneo iniziato usa il comando Drop invece di rimuovere il giocatore.",
            )

        with db.transaction() as conn:
            conn.execute(
                "DELETE FROM mtg_event_players WHERE event_id = ? AND player_id = ?",
                (event_id, player_id),
            )
            _sync_seating_total_rounds(conn, event_id)

        await broadcast_live()
        return get_event_detail(db, event_id)

    @router.patch("/events/{event_id}/players/{player_id}")
    async def drop_player(event_id: int, player_id: int, body: DropPlayerBody):
        dropped = 1 if body.dropped else 0
        with db.transaction() as conn:
            cur = conn.execute(
                "UPDATE mtg_event_players SET dropped = ? WHERE event_id = ? AND player_id = ?",
                (dropped, event_id, player_id),
            )
            if cur.rowcount == 0:
                raise HTTPException(404, "Giocatore non iscritto a questo evento.")

        await broadcast_live()
        return get_event_detail(db, event_id)

    # --- POD SEATING ---
    @router.post("/events/{event_id}/seating")
    async def pod_seating(event_id: int):
        ev = db.fetchone("SELECT * FROM mtg_events WHERE id = ?", (event_id,))
        if ev is None:
            raise HTTPException(404, "Evento non trovato.")
        if ev["current_round"] > 0:
            raise HTTPException(
                400,
                "Il pod seating può essere modificato solo prima del Turno 1.",
            )

        active_players = db.fetchall(
            "SELECT player_id FROM mtg_event_players WHERE event_id = ? AND dropped = 0",
            (event_id,),
        )
        if len(active_players) < 2:
            raise HTTPException(
                400, "Servono almeno 2 giocatori per assegnare i posti."
            )

        seats = assign_random_seats([p["player_id"] for p in active_players])
        with db.transaction() as conn:
            for s in seats:
                conn.execute(
                    "UPDATE mtg_event_players SET seat_number = ? WHERE event_id = ? AND player_id = ?",
                    (s["seat_number"], event_id, s["player_id"]),
                )

        await broadcast_live()
        return get_event_detail(db, event_id)

    # --- NEXT ROUND / SWISS ---
    @router.post("/events/{event_id}/next-round")
    async def next_round(event_id: int):
        detail = get_event_detail(db, event_id)
        if detail is None:
            raise HTTPException(404, "Evento non trovato.")

        event = detail["event"]
        players = detail["players"]
        standings = detail["standings"]
        pairings = detail["pairings"]

        if event["status"] == "completed":
            raise HTTPException(400, "L'evento è già stato completato.")

        if (
            int(event["current_round"]) > 0
            and int(event["current_round"]) >= int(event["total_rounds"])
        ):
            raise HTTPException(
                400,
                f"Tutti i {event['total_rounds']} turni previsti sono stati giocati. Chiudi l'evento per finalizzare la classifica.",
            )

        if event["current_round"] > 0:
            pending_current = [
                p
                for p in pairings
                if p["round_number"] == event["current_round"]
                and p["status"] == "pending"
            ]
            if pending_current:
                raise HTTPException(
                    400,
                    f"Completa tutti i risultati del Turno {event['current_round']} prima di generare il turno successivo ({len(pending_current)} tavoli in attesa).",
                )

        active_players = [p for p in players if not p["dropped"]]
        if len(active_players) < 2:
            raise HTTPException(
                400,
                "Servono almeno 2 giocatori attivi (non droppati) per generare un turno.",
            )

        next_rnd = int(event["current_round"]) + 1
        generated: list[dict] = []
        rematch_forced = False

        with db.transaction() as conn:
            if next_rnd == 1:
                if event["format"] in ("draft", "cube"):
                    seated = [
                        {
                            "player_id": p["player_id"],
                            "seat_number": p["seat_number"],
                        }
                        for p in active_players
                        if p["seat_number"] is not None
                    ]
                    if len(seated) != len(active_players):
                        seated = assign_random_seats(
                            [p["player_id"] for p in active_players]
                        )
                        for s in seated:
                            conn.execute(
                                "UPDATE mtg_event_players SET seat_number = ? WHERE event_id = ? AND player_id = ?",
                                (s["seat_number"], event_id, s["player_id"]),
                            )
                    generated = generate_pod_round1_pairings(seated)
                else:
                    generated = generate_constructed_round1_pairings(
                        [p["player_id"] for p in active_players]
                    )
            else:
                swiss_res = generate_swiss_pairings(
                    [p["player_id"] for p in active_players],
                    standings,
                    pairings,
                )
                generated = swiss_res["pairings"]
                rematch_forced = swiss_res["rematchForced"]

            for p in generated:
                conn.execute(
                    """
                    INSERT INTO mtg_pairings
                    (event_id, round_number, table_number, player1_id, player2_id, p1_wins, p2_wins, draws, is_bye, status)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        event_id,
                        next_rnd,
                        p["table_number"],
                        p["player1_id"],
                        p["player2_id"],
                        p["p1_wins"],
                        p["p2_wins"],
                        p["draws"],
                        1 if p["is_bye"] else 0,
                        p["status"],
                    ),
                )

            if next_rnd == 1:
                planned_rounds = calculate_recommended_rounds(len(active_players))
                conn.execute(
                    "UPDATE mtg_events SET current_round = ?, total_rounds = ?, status = 'active' WHERE id = ?",
                    (next_rnd, planned_rounds, event_id),
                )
            else:
                conn.execute(
                    "UPDATE mtg_events SET current_round = ?, status = 'active' WHERE id = ?",
                    (next_rnd, event_id),
                )

        await broadcast_live()
        updated = get_event_detail(db, event_id)
        return {**updated, "rematchForced": rematch_forced}

    # --- RECORD PAIRING RESULT ---
    @router.patch("/pairings/{pairing_id}")
    async def record_pairing(pairing_id: int, body: UpdatePairingBody):
        existing = db.fetchone("SELECT * FROM mtg_pairings WHERE id = ?", (pairing_id,))
        if existing is None:
            raise HTTPException(404, "Abbinamento non trovato.")
        if existing["is_bye"]:
            raise HTTPException(400, "Il Bye assegna automaticamente 2-0.")

        with db.transaction() as conn:
            if body.status == "pending":
                conn.execute(
                    "UPDATE mtg_pairings SET p1_wins = 0, p2_wins = 0, draws = 0, status = 'pending' WHERE id = ?",
                    (pairing_id,),
                )
            else:
                p1_wins = max(0, min(2, int(body.p1_wins or 0)))
                p2_wins = max(0, min(2, int(body.p2_wins or 0)))
                draws = max(0, min(3, int(body.draws or 0)))
                conn.execute(
                    """
                    UPDATE mtg_pairings
                    SET p1_wins = ?, p2_wins = ?, draws = ?, status = 'completed'
                    WHERE id = ?
                    """,
                    (p1_wins, p2_wins, draws, pairing_id),
                )

        await broadcast_live()
        return get_event_detail(db, existing["event_id"])

    # --- COMPLETE EVENT ---
    @router.post("/events/{event_id}/complete")
    async def complete_event(event_id: int):
        ev = db.fetchone("SELECT * FROM mtg_events WHERE id = ?", (event_id,))
        if ev is None:
            raise HTTPException(404, "Evento non trovato.")

        pending = db.fetchone(
            "SELECT COUNT(*) AS cnt FROM mtg_pairings WHERE event_id = ? AND status = 'pending'",
            (event_id,),
        )
        if pending and pending["cnt"] > 0:
            raise HTTPException(
                400, f"Ci sono ancora {pending['cnt']} tavoli in attesa di risultato."
            )

        with db.transaction() as conn:
            conn.execute(
                "UPDATE mtg_events SET status = 'completed' WHERE id = ?", (event_id,)
            )

        await broadcast_live()
        return get_event_detail(db, event_id)

    return router
