from __future__ import annotations

from typing import Awaitable, Callable

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from ..db import DatabaseManager
from ..services.state import query_players_with_last_delta

DEMO_WH_PLAYERS = [
    {"name": "Marco Rossi", "nickname": "Il Capitano"},
    {"name": "Luca Bianchi", "nickname": "Waaagh"},
    {"name": "Andrea Neri", "nickname": "Inquisitore"},
    {"name": "Davide Galli", "nickname": "Necron"},
    {"name": "Matteo Greco", "nickname": "Primarca"},
    {"name": "Federico Bruno", "nickname": "Custode"},
    {"name": "Lorenzo Rinaldi", "nickname": "Tiranide"},
    {"name": "Simone Moretti", "nickname": "Khorne"},
]

DEMO_MTG_PLAYERS = [
    {"name": "Giulia Verdi", "nickname": "Planeswalker"},
    {"name": "Elena Conti", "nickname": "Bolt"},
    {"name": "Sara Fontana", "nickname": "Control"},
    {"name": "Alessandro Serra", "nickname": "MonoRed"},
    {"name": "Chiara Marchetti", "nickname": "Azorius"},
    {"name": "Pietro Longo", "nickname": "Golgari"},
    {"name": "Valeria Testa", "nickname": "Storm"},
    {"name": "Niccolo Ferri", "nickname": "Eldrazi"},
]


def _validate_game(raw: str | None) -> str:
    if raw not in ("warhammer", "magic"):
        raise HTTPException(
            400, "Seleziona un gioco valido (warhammer o magic)."
        )
    return raw


class CreatePlayerBody(BaseModel):
    name: str = ""
    nickname: str = ""
    game: str = "warhammer"


class UpdatePlayerBody(BaseModel):
    name: str | None = None
    nickname: str | None = None


class SeedDemoBody(BaseModel):
    game: str = "warhammer"


def create_players_router(
    db: DatabaseManager, broadcast_live: Callable[[], Awaitable[None]]
) -> APIRouter:
    router = APIRouter(prefix="/api/players", tags=["players"])

    @router.get("")
    async def list_players(game: str | None = None):
        game_filter = None
        if game not in (None, ""):
            game_filter = _validate_game(game)
        return query_players_with_last_delta(db, "name", game=game_filter)  # type: ignore[arg-type]

    @router.post("", status_code=201)
    async def create_player(body: CreatePlayerBody):
        name = body.name.strip()
        nickname = body.nickname.strip()
        game = _validate_game(body.game)
        if not name:
            raise HTTPException(400, "Il nome del giocatore è obbligatorio.")

        with db.transaction() as conn:
            cur = conn.execute(
                "INSERT INTO players (name, nickname, game) VALUES (?, ?, ?)",
                (name, nickname, game),
            )
            player_id = cur.lastrowid

        created = db.fetchone(
            "SELECT *, NULL AS last_elo_delta FROM players WHERE id = ?",
            (player_id,),
        )
        await broadcast_live()
        return created

    @router.patch("/{player_id}")
    async def update_player(player_id: int, body: UpdatePlayerBody):
        if player_id <= 0:
            raise HTTPException(400, "ID giocatore non valido.")

        existing = db.fetchone("SELECT * FROM players WHERE id = ?", (player_id,))
        if existing is None:
            raise HTTPException(404, "Giocatore non trovato.")

        name = body.name.strip() if body.name is not None else existing["name"]
        nickname = (
            body.nickname.strip()
            if body.nickname is not None
            else existing["nickname"]
        )
        if not name:
            raise HTTPException(400, "Il nome non può essere vuoto.")

        with db.transaction() as conn:
            conn.execute(
                "UPDATE players SET name = ?, nickname = ? WHERE id = ?",
                (name, nickname, player_id),
            )

        updated = db.fetchone("SELECT * FROM players WHERE id = ?", (player_id,))
        await broadcast_live()
        return updated

    @router.delete("/{player_id}")
    async def delete_player(player_id: int):
        if player_id <= 0:
            raise HTTPException(400, "ID giocatore non valido.")

        wh_ref = db.fetchone(
            "SELECT COUNT(*) AS cnt FROM wh_matches WHERE player1_id = ? OR player2_id = ?",
            (player_id, player_id),
        )
        mtg_ref = db.fetchone(
            "SELECT COUNT(*) AS cnt FROM mtg_event_players WHERE player_id = ?",
            (player_id,),
        )
        if (wh_ref and wh_ref["cnt"] > 0) or (mtg_ref and mtg_ref["cnt"] > 0):
            raise HTTPException(
                409,
                "Impossibile eliminare il giocatore: ha già partecipato a partite Warhammer o eventi Magic.",
            )

        with db.transaction() as conn:
            cur = conn.execute("DELETE FROM players WHERE id = ?", (player_id,))
            if cur.rowcount == 0:
                raise HTTPException(404, "Giocatore non trovato.")

        await broadcast_live()
        return {"ok": True}

    @router.post("/seed-demo", status_code=201)
    async def seed_demo_players(body: SeedDemoBody | None = None):
        game = _validate_game(body.game if body is not None else "warhammer")
        count_row = db.fetchone(
            "SELECT COUNT(*) AS cnt FROM players WHERE game = ?", (game,)
        )
        if count_row and count_row["cnt"] > 0:
            label = "Warhammer" if game == "warhammer" else "Magic"
            raise HTTPException(
                400, f"L'anagrafica {label} contiene già dei giocatori."
            )

        seed_list = DEMO_WH_PLAYERS if game == "warhammer" else DEMO_MTG_PLAYERS
        with db.transaction() as conn:
            for p in seed_list:
                conn.execute(
                    "INSERT INTO players (name, nickname, game) VALUES (?, ?, ?)",
                    (p["name"], p["nickname"], game),
                )

        players = query_players_with_last_delta(db, "name", game=game)  # type: ignore[arg-type]
        await broadcast_live()
        return players

    return router
